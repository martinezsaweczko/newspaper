import { subscribe } from 'node:diagnostics_channel';
import type { ServerResponse } from 'node:http';

/** One day while HSTS is new: browsers refuse plain http until it expires. Raise it to a year. */
export const HSTS_MAX_AGE = 24 * 60 * 60;

/** `https`: served over https (COOKIE_SECURE). */
export function securityHeaders(https: boolean): [name: string, value: string][] {
	const headers: [string, string][] = [
		['x-content-type-options', 'nosniff'],
		['referrer-policy', 'same-origin'],
		['x-frame-options', 'SAMEORIGIN'],
		// other sites cannot load covers, PDFs or scripts from here
		['cross-origin-resource-policy', 'same-origin'],
		// nothing in the app asks for these
		['permissions-policy', 'camera=(), microphone=(), geolocation=(), payment=(), usb=()']
	];
	if (https) {
		// another site's window keeps no handle on ours; over plain http browsers ignore it and warn
		headers.push(['cross-origin-opener-policy', 'same-origin']);
		headers.push(['strict-transport-security', `max-age=${HSTS_MAX_AGE}`]);
	}
	return headers;
}

/** On every response of the app, refusals and redirects included. */
export function setSecurityHeaders(headers: Headers, https: boolean): void {
	for (const [name, value] of securityHeaders(https)) headers.set(name, value);
}

/**
 * The same headers on the files adapter-node serves by itself (`/_app/**`, robots.txt), which never
 * reach the hook. Node publishes every incoming request here before anybody answers it; a response
 * that sets one of these headers itself replaces ours.
 */
export function protectStaticFiles(https: boolean): void {
	const headers = securityHeaders(https);
	subscribe('http.server.request.start', (message) => {
		const { response } = message as { response: ServerResponse };
		for (const [name, value] of headers) response.setHeader(name, value);
	});
}
