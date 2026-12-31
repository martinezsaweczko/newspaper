import { building, dev } from '$app/env';
import { canonicalLegalPath, decideAccess, userLabel } from '#lib/server/auth/current.ts';
import { db, sessionUser } from '#lib/server/auth/index.ts';
import { purgeRevoked } from '#lib/server/auth/revoked.ts';
import { isCrossSiteForm } from '#lib/server/auth/origin.ts';
import { SESSION_COOKIE } from '#lib/server/auth/session.ts';
import { presence } from '#lib/server/chat/index.ts';
import { purgeMessages, retentionCutoff } from '#lib/server/chat/messages.ts';
import { config, sessionSecret } from '#lib/server/config.ts';
import { closeDbHandle } from '#lib/server/db/index.ts';
import { redactUrl, runMigrations, waitForDb } from '#lib/server/db/migrate.ts';
import { seedIgnoreFile } from '#lib/server/library/ignore.ts';
import { errorDetails, errorText } from '#lib/server/error-text.ts';
import { protectStaticFiles, setSecurityHeaders } from '#lib/server/http/security-headers.ts';
import { magazinesEnabled } from '#lib/server/library/index.ts';
import { aiEnabled, titleSync } from '#lib/server/magazines/index.ts';
import { isStopping, markStopping } from '#lib/server/lifecycle.ts';
import { seedRegionsFile } from '#lib/server/library/regions.ts';
import {
	cachedLoader,
	initMetrics,
	recordHttpRequest,
	recordPageView,
	setDbGauges,
	setPresenceGauges
} from '#lib/server/observability/metrics.ts';
import { gaugeValues } from '#lib/server/reading/views.ts';
import type { Handle, HandleServerError, ServerInit } from '@sveltejs/kit/hooks';
import { mkdirSync } from 'node:fs';

export const init: ServerInit = async () => {
	if (building) return; // never touch the database during `vite build`
	sessionSecret(); // fail fast in production without a secret
	mkdirSync(config.dataDir, { recursive: true });
	seedRegionsFile(config.dataDir);
	seedIgnoreFile(config.dataDir);
	if (!dev) protectStaticFiles(config.cookieSecure);
	initMetrics();
	// newspaper_users / newspaper_readers_active: one cached query per minute at most
	setDbGauges(cachedLoader(() => gaugeValues(db())));
	setPresenceGauges(() => presence.counts());
	// adapter-node's graceful shutdown waits for open responses: end the live streams at once and
	// close every connection after its response (lifecycle.ts), so the browsers reconnect to the
	// next process. Not on the dev server: there a SIGINT listener would get in Vite's way.
	if (!dev) {
		for (const signal of ['SIGTERM', 'SIGINT'] as const) {
			process.once(signal, () => {
				markStopping();
				presence.closeAll();
			});
		}
	}
	// wait for MySQL (container start order), then apply pending migrations from /drizzle
	await waitForDb(config.databaseUrl);
	await runMigrations(db());
	console.log(`[db] migrations applied on ${redactUrl(config.databaseUrl)}`);
	// chat messages are kept 6 months and sign-outs until their session expires: purge at start,
	// then once a day
	const purge = () => {
		purgeRevoked(db()).catch((err: unknown) =>
			console.warn(`[auth] could not delete expired sign-outs: ${errorText(err)}`)
		);
		purgeMessages(db(), retentionCutoff(new Date())).then(
			(n) => n > 0 && console.log(`[chat] deleted ${n} messages older than 6 months`),
			(err: unknown) => console.warn(`[chat] could not delete old messages: ${errorText(err)}`)
		);
	};
	purge();
	setInterval(purge, 24 * 60 * 60 * 1000).unref();
	// magazine titles: record new ones and ask the AI about them, at start and every minute
	if (magazinesEnabled) {
		titleSync.request(0);
		setInterval(() => titleSync.request(0), 60 * 1000).unref();
		console.log(
			aiEnabled
				? '[magazines] new titles are classified by the AI (AI_BASE_URL).'
				: '[magazines] AI_BASE_URL is not set: an admin classifies new titles.'
		);
	}
	// adapter-node emits this after the HTTP server has closed; the pool's sockets would otherwise
	// keep the process alive until the container runtime kills it
	process.once('sveltekit:shutdown' as 'beforeExit', () => void closeDbHandle());
	if (!config.google) console.log('[auth] Google sign-in is not configured: local admins only.');
};

export const handle: Handle = async (input) => {
	const started = performance.now();
	let status = 500;
	let contentType: string | null = null;
	try {
		const response = await guarded(input);
		setSecurityHeaders(response.headers, config.cookieSecure);
		status = response.status;
		contentType = response.headers.get('content-type');
		return response;
	} finally {
		// route id (e.g. /thumb/[id]), never the raw path: keeps the label set small
		const { route, request, isDataRequest } = input.event;
		recordHttpRequest(route.id, request.method, status, (performance.now() - started) / 1000);
		recordPageView({ route: route.id, method: request.method, status, contentType, isDataRequest });
	}
};

/** Like Kit's own logging, without the values that database errors quote. */
export const handleError: HandleServerError = ({ kind, error }) => {
	if (kind === 'unknown') console.error(errorDetails(error));
};

const guarded: Handle = async ({ event, resolve }) => {
	if (isCrossSiteForm(event.request)) {
		return new Response('No se permiten envíos de formularios desde otros sitios.', {
			status: 403
		});
	}

	// `/privacidad/` → `/privacidad`: the legal pages are public under one URL only
	const legal = canonicalLegalPath(event.url.pathname);
	if (legal) {
		return new Response(null, { status: 308, headers: { location: legal + event.url.search } });
	}

	// Rejects removed users and tokens older than the account's session version (password change,
	// `npm run user:logout-all`, block, role change). users.json is re-read only when it changes;
	// Google accounts come from a 5-second cache, so a page of thumbnails is one query.
	event.locals.user = await sessionUser(event.cookies.get(SESSION_COOKIE));
	if (event.locals.user) {
		// the account id or `local:<name>`, never the email
		event.tracing.root.setAttributes({
			'newspaper.user.id': userLabel(event.locals.user),
			'newspaper.user.role': event.locals.user.role
		});
	}

	const { pathname, search } = event.url;
	const access = decideAccess(event.locals.user, event.request.method, pathname, search);
	if (access.kind === 'redirect') {
		return new Response(null, { status: 303, headers: { location: access.location } });
	}
	if (access.kind === 'deny') {
		return new Response(access.message, {
			status: access.status,
			headers: { 'content-type': 'text/plain; charset=utf-8' }
		});
	}

	const response = await resolve(event);
	if (isStopping()) response.headers.set('connection', 'close');
	return response;
};
