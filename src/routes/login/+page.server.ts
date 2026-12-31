import { isoFromLocalDate } from '#lib/format/date.ts';
import { googleClient, loginThrottle, users } from '#lib/server/auth/index.ts';
import { throttleMessage } from '#lib/server/auth/throttle.ts';
import { sanitizeNext } from '#lib/server/auth/next.ts';
import { SESSION_COOKIE, SESSION_TTL_SECONDS, signSession } from '#lib/server/auth/session.ts';
import { authenticate } from '#lib/server/auth/users.ts';
import { config, sessionSecret } from '#lib/server/config.ts';
import { recordLogin } from '#lib/server/observability/metrics.ts';
import { dev } from '$app/env';
import { fail, redirect } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';

/** `?error=` codes set by /auth/google/callback. */
const GOOGLE_ERRORS: Record<string, string> = {
	google: 'No se pudo iniciar sesión con Google. Vuelve a intentarlo.',
	cancelado: 'Has cancelado el acceso con Google.',
	'sin-verificar': 'Tu cuenta de Google no tiene el correo verificado.',
	cuenta: 'Ese correo ya está asociado a otra cuenta de Google.'
};

/**
 * Google sign-in on this page: `on` shows the buttons; `dev-off` (dev server, not configured)
 * shows them disabled with a hint on how to configure it; `off` (production, not configured)
 * hides them. /auth/google answers 404 whenever it is not configured.
 */
type GoogleState = 'on' | 'dev-off' | 'off';

export const load: PageServerLoad = ({ locals, url }) => {
	const next = sanitizeNext(url.searchParams.get('next'));
	if (locals.user) redirect(303, next);
	const code = url.searchParams.get('error');
	return {
		next,
		today: isoFromLocalDate(new Date()),
		google: (googleClient() ? 'on' : dev ? 'dev-off' : 'off') as GoogleState,
		googleError: code ? (GOOGLE_ERRORS[code] ?? GOOGLE_ERRORS.google) : null
	};
};

export const actions: Actions = {
	default: async ({ request, cookies, getClientAddress, url }) => {
		const form = await request.formData();
		const username = String(form.get('username') ?? '').slice(0, 64);
		const password = String(form.get('password') ?? '').slice(0, 1024);
		const next = sanitizeNext(String(form.get('next') ?? url.searchParams.get('next') ?? '/'));
		const address = getClientAddress();

		if (!username || !password) {
			recordLogin('failure');
			return fail(400, { username, message: 'Escribe tu usuario y tu contraseña.' });
		}
		// counted before the password check: parallel attempts must not slip past the limit
		const wait = loginThrottle.attempt(address, username);
		if (wait > 0) {
			recordLogin('throttled');
			return fail(429, { username, message: throttleMessage(wait) });
		}

		const user = await authenticate(config.dataDir, username, password);
		if (!user) {
			recordLogin('failure');
			return fail(400, { username, message: 'El usuario y la contraseña no coinciden.' });
		}

		loginThrottle.succeed(address, user);
		recordLogin('success');
		const token = signSession(
			user,
			sessionSecret(),
			Date.now(),
			SESSION_TTL_SECONDS,
			users.version(user) ?? 1
		);
		cookies.set(SESSION_COOKIE, token, {
			path: '/',
			httpOnly: true,
			sameSite: 'lax',
			secure: config.cookieSecure,
			maxAge: SESSION_TTL_SECONDS
		});
		redirect(303, next);
	}
};
