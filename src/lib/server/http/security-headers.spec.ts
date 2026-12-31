import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { describe, expect, it } from 'vitest';
import { protectStaticFiles, setSecurityHeaders } from './security-headers.ts';

describe('setSecurityHeaders', () => {
	it('sends HSTS and the opener policy only when served over https', () => {
		const lan = new Headers();
		setSecurityHeaders(lan, false);
		expect(lan.get('x-content-type-options')).toBe('nosniff');
		expect(lan.get('x-frame-options')).toBe('SAMEORIGIN');
		expect(lan.get('cross-origin-resource-policy')).toBe('same-origin');
		expect(lan.has('strict-transport-security')).toBe(false);
		expect(lan.has('cross-origin-opener-policy')).toBe(false);

		const https = new Headers();
		setSecurityHeaders(https, true);
		expect(https.get('strict-transport-security')).toBe('max-age=86400');
		expect(https.get('cross-origin-opener-policy')).toBe('same-origin');
	});
});

describe('protectStaticFiles', () => {
	it('adds the headers to answers the app never sees, once each', async () => {
		protectStaticFiles(true);
		const server = createServer((_req, res) => {
			res.setHeader('x-frame-options', 'DENY'); // a handler's own value wins
			res.writeHead(200, { 'content-type': 'text/javascript' }).end('1');
		});
		await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
		const { port } = server.address() as AddressInfo;
		const { headers } = await fetch(`http://127.0.0.1:${port}/_app/x.js`);
		server.close();
		expect(headers.get('x-content-type-options')).toBe('nosniff');
		expect(headers.get('strict-transport-security')).toBe('max-age=86400');
		expect(headers.get('x-frame-options')).toBe('DENY');
	});
});
