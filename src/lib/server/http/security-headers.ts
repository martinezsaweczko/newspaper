/** One day while HSTS is new: browsers refuse plain http until it expires. Raise it to a year. */
export const HSTS_MAX_AGE = 24 * 60 * 60;

/** On every response of the app, refusals and redirects included. `https`: served over https. */
export function setSecurityHeaders(headers: Headers, https: boolean): void {
	headers.set('x-content-type-options', 'nosniff');
	headers.set('referrer-policy', 'same-origin');
	headers.set('x-frame-options', 'SAMEORIGIN');
	if (https) headers.set('strict-transport-security', `max-age=${HSTS_MAX_AGE}`);
}
