import { describe, expect, it } from 'vitest';
import { createOncePer, CSP, parseCspReport, readLimited } from './csp.ts';

const report = (fields: Record<string, unknown>) =>
	JSON.stringify({
		'csp-report': {
			'document-uri': 'https://k.example/leer/c2VjcmV0?q=secret',
			'effective-directive': 'script-src-elem',
			'blocked-uri': 'inline',
			...fields
		}
	});

describe('CSP', () => {
	it('allows no inline script but the attribute Svelte writes', () => {
		expect(CSP['script-src']).toEqual(['self']);
		// sha256 of `this.__e=event`; a new Svelte that writes something else shows up as reports
		expect(CSP['script-src-attr']).toEqual([
			'unsafe-hashes',
			'sha256-7dQwUgLau1NFCCGjfn9FsYptB6ZtWxJin6VohGIu20I='
		]);
	});
});

describe('parseCspReport', () => {
	it('keeps the rule, the kind and the section, never a URL', () => {
		expect(parseCspReport(report({}))).toEqual({
			directive: 'script-src-elem',
			blocked: 'inline',
			page: 'leer'
		});
	});

	it.each([
		['https://k.example/thumb/x', 'same-origin'],
		['https://evil.example/x.js', 'other-origin'],
		['data', 'data'],
		['blob:https://k.example/1', 'blob'],
		['eval', 'eval'],
		['wasm-eval', 'eval'],
		['chrome-extension://abc/x.js', 'extension'],
		['whatever\nforged log line', 'other-origin']
	])('blocked %j is %s', (uri, kind) =>
		expect(parseCspReport(report({ 'blocked-uri': uri }))?.blocked).toBe(kind)
	);

	it('knows an extension by its script, and folds unknown values', () => {
		expect(parseCspReport(report({ 'source-file': 'moz-extension' }))?.blocked).toBe('extension');
		expect(
			parseCspReport(
				report({ 'effective-directive': 'made-up', 'document-uri': 'https://k.example/ana@x' })
			)
		).toMatchObject({ directive: 'other', page: 'other' });
		expect(
			parseCspReport(
				report({
					'effective-directive': undefined,
					'violated-directive': "img-src 'self'",
					'document-uri': 'https://k.example/'
				})
			)
		).toMatchObject({ directive: 'img-src', page: 'stand' });
	});

	it('refuses anything else', () => {
		for (const bad of ['', 'x', 'null', '[]', '{}', '{"csp-report":1}', '{"csp-report":{}}']) {
			expect(parseCspReport(bad), bad).toBeNull();
		}
	});
});

describe('readLimited', () => {
	const post = (body: string) => new Request('http://k/', { method: 'POST', body });
	it('stops at the limit', async () => {
		expect(await readLimited(post('ñ'.repeat(5)), 10)).toBe('ñ'.repeat(5));
		expect(await readLimited(post('x'.repeat(11)), 10)).toBeNull();
	});
});

describe('createOncePer', () => {
	it('lets a key through once per period', () => {
		let clock = 0;
		const once = createOncePer(1000, () => clock);
		expect([once('a'), once('a'), once('b')]).toEqual([true, false, true]);
		clock = 1000;
		expect(once('a')).toBe(true);
	});
});
