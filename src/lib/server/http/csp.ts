/**
 * The Content-Security-Policy (vite.config.ts hands it to Kit, which adds the nonces of its own
 * scripts) and the reading of the reports browsers send when a page breaks it. Pure.
 *
 * Report-only for now: nothing is blocked. To enforce it, pass `CSP` as `directives` too.
 */
import { createHash } from 'node:crypto';

export const CSP_REPORT_PATH = '/csp-report';

/** What Svelte's SSR writes in `onerror`/`onload` attributes: it replays the event on hydration. */
const SVELTE_REPLAY = 'this.__e=event';
const sha256 = (text: string) =>
	`sha256-${createHash('sha256').update(text).digest('base64')}` as const;

export const CSP = {
	'default-src': ['self'],
	'script-src': ['self'],
	'script-src-attr': ['unsafe-hashes', sha256(SVELTE_REPLAY)],
	'style-src': ['self'],
	// `style="width: 40%"` on progress bars and charts; <style> elements stay forbidden
	'style-src-attr': ['unsafe-inline'],
	'img-src': ['self', 'data:'],
	'font-src': ['self', 'data:'],
	'connect-src': ['self'],
	'worker-src': ['self'],
	'object-src': ['none'],
	'frame-src': ['none'],
	'frame-ancestors': ['self'],
	'base-uri': ['self'],
	'form-action': ['self']
} as const;

/** What is kept of a report. Fixed values only: anybody can send one, and URLs say who reads what. */
export interface CspViolation {
	directive: string;
	/** What was refused. */
	blocked: 'inline' | 'eval' | 'data' | 'blob' | 'same-origin' | 'other-origin' | 'extension';
	/** The first segment of the page's path. */
	page: string;
}

const DIRECTIVES = new Set([...Object.keys(CSP), 'script-src-elem', 'style-src-elem', 'media-src']);
const PAGES = new Set([
	'admin',
	'bloqueado',
	'condiciones',
	'leer',
	'login',
	'paper',
	'pendiente',
	'privacidad',
	'revistas'
]);
const EXTENSION = /^(chrome|moz|safari|safari-web|ms-browser)-extension\b/;

const parseUrl = (value: unknown): URL | null =>
	typeof value === 'string' && URL.canParse(value) ? new URL(value) : null;

function blockedKind(blocked: string, page: URL): CspViolation['blocked'] {
	if (blocked === 'inline' || blocked === '') return 'inline';
	if (/^(wasm-)?eval$/.test(blocked)) return 'eval';
	if (/^data\b/.test(blocked)) return 'data';
	if (/^blob\b/.test(blocked)) return 'blob';
	if (blocked === 'self' || parseUrl(blocked)?.origin === page.origin) return 'same-origin';
	return 'other-origin';
}

/** Reads an `application/csp-report` body; null when it is not one. */
export function parseCspReport(body: string): CspViolation | null {
	let report: unknown;
	try {
		report = (JSON.parse(body) as Record<string, unknown> | null)?.['csp-report'];
	} catch {
		return null;
	}
	if (!report || typeof report !== 'object') return null;
	const fields = report as Record<string, unknown>;
	const page = parseUrl(fields['document-uri']);
	const text = (key: string) => (typeof fields[key] === 'string' ? fields[key] : '');
	// older browsers send the whole directive, "script-src 'self'"
	const directive = (text('effective-directive') || text('violated-directive')).split(' ')[0];
	if (!page || !directive) return null;
	const segment = page.pathname.split('/')[1];
	const [blocked, source] = [text('blocked-uri'), text('source-file')];
	return {
		directive: DIRECTIVES.has(directive) ? directive : 'other',
		blocked:
			EXTENSION.test(blocked) || EXTENSION.test(source) ? 'extension' : blockedKind(blocked, page),
		page: segment === '' ? 'stand' : PAGES.has(segment) ? segment : 'other'
	};
}

/** The body as text, or null as soon as it is longer than `maxBytes`. */
export async function readLimited(request: Request, maxBytes: number): Promise<string | null> {
	if (!request.body) return '';
	const chunks: Uint8Array[] = [];
	let size = 0;
	for await (const chunk of request.body as unknown as AsyncIterable<Uint8Array>) {
		size += chunk.byteLength;
		if (size > maxBytes) return null; // leaving the loop cancels the stream
		chunks.push(chunk);
	}
	return Buffer.concat(chunks).toString('utf8');
}

/** True the first time a key is seen in `everyMs`: one log line, not one per page view. */
export function createOncePer(everyMs: number, now: () => number = Date.now) {
	const last = new Map<string, number>();
	return (key: string): boolean => {
		const at = last.get(key);
		if (at !== undefined && now() - at < everyMs) return false;
		last.set(key, now());
		return true;
	};
}
