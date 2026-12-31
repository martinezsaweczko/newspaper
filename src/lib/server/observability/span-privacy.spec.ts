import { HttpInstrumentation } from '@opentelemetry/instrumentation-http';
import {
	InMemorySpanExporter,
	SimpleSpanProcessor,
	TracerProvider,
	type ReadableSpan
} from '@opentelemetry/sdk-trace';
import { SpanKind } from '@opentelemetry/api';
import type * as Http from 'node:http';
import { createRequire } from 'node:module';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cleanUrl, isClientAddressKey, privateExporter } from './span-privacy.ts';
import { httpInstrumentationConfig } from './tracing.ts';

/** Every attribute name the HTTP instrumentation (old and stable semconv) uses for the peer. */
const IP_KEYS = [
	'client.address',
	'client.port',
	'network.peer.address',
	'network.peer.port',
	'net.peer.ip',
	'net.peer.port',
	'net.sock.peer.addr',
	'net.sock.peer.port',
	'http.client_ip'
];
const IP_LIKE = /\b\d{1,3}(\.\d{1,3}){3}\b|::1|::ffff:/;

describe('isClientAddressKey', () => {
	it.each([...IP_KEYS, 'http.request.header.x_forwarded_for', 'http.request.header.x-real-ip'])(
		'strips %s',
		(key) => expect(isClientAddressKey(key)).toBe(true)
	);
	it.each(['newspaper.user.id', 'http.route', 'server.address', 'url.path', 'http.method'])(
		'keeps %s',
		(key) => expect(isClientAddressKey(key)).toBe(false)
	);
});

describe('cleanUrl', () => {
	it.each([
		[
			'https://k.example/auth/google/callback?code=SECRET&state=S',
			'https://k.example/auth/google/callback'
		],
		['http://u:pw@ai.local:8080/v1/chat?key=K', 'http://ai.local:8080/v1/chat'],
		['/leer/bmFjaW9uYWwvYWJj?x=1', '/leer/[id]'],
		['https://k.example/pdf/m.YWJj?download=1', 'https://k.example/pdf/[id]'],
		['/admin/lecturas#top', '/admin/lecturas'],
		['/revistas/hola', '/revistas/hola']
	])('%s', (url, clean) => expect(cleanUrl(url)).toBe(clean));
});

describe('spans from a real incoming request', () => {
	const memory = new InMemorySpanExporter();
	const provider = new TracerProvider({
		spanProcessors: [new SimpleSpanProcessor({ exporter: privateExporter([memory]) })]
	});
	const instrumentation = new HttpInstrumentation({
		...httpInstrumentationConfig(undefined),
		// what the app adds (the hook sets these on the Kit root span)
		requestHook: (span) => span.setAttributes({ 'newspaper.user.id': '7' }),
		// even if someone captured forwarding headers later, they must not leave
		headersToSpanAttributes: { server: { requestHeaders: ['x-forwarded-for', 'forwarded'] } }
	});
	let server: Http.Server;
	let port = 0;

	beforeAll(async () => {
		instrumentation.setTracerProvider(provider);
		instrumentation.enable();
		// require-in-the-middle patches `require`, so load http through it after enable()
		const http = createRequire(import.meta.url)('node:http') as typeof Http;
		server = http.createServer((_req, res) => res.end('ok'));
		await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
		port = (server.address() as AddressInfo).port;
	});
	afterAll(async () => {
		instrumentation.disable();
		await new Promise((done) => server.close(done));
		await provider.shutdown();
	});

	it('carries no query string, edition id or database value', async () => {
		memory.reset();
		await (await fetch(`http://127.0.0.1:${port}/pdf/c2VjcmV0?code=SECRET`)).text();
		const span = provider.getTracer('test').startSpan('db', {
			attributes: { 'http.url': 'http://k/leer/c2VjcmV0?next=SECRET' }
		});
		const err = new Error('Failed query: insert\nparams: SECRET');
		span.recordException(err);
		span.setStatus({ code: 2, message: err.message });
		span.end();
		await provider.forceFlush();
		const spans = memory.getFinishedSpans();
		expect(spans.length).toBeGreaterThanOrEqual(2);
		for (const s of spans) {
			const text = JSON.stringify([s.name, s.attributes, s.events, s.status]);
			expect(text).not.toMatch(/SECRET|c2VjcmV0/);
		}
		expect(JSON.stringify(spans.map((s) => s.events))).toContain('params: [removed]');
	});

	it('has no client address attribute, and keeps the newspaper.* ones', async () => {
		const res = await fetch(`http://127.0.0.1:${port}/privacidad?x=1`, {
			headers: { 'x-forwarded-for': '203.0.113.9', forwarded: 'for=203.0.113.9' }
		});
		expect(await res.text()).toBe('ok');
		await provider.forceFlush();

		const incoming = memory.getFinishedSpans().find((s) => s.kind === SpanKind.SERVER);
		expect(incoming).toBeDefined();
		const attrs = (incoming as ReadableSpan).attributes;
		expect(attrs['newspaper.user.id']).toBe('7');
		expect(Object.keys(attrs).length).toBeGreaterThan(3); // the span still says what happened
		for (const key of Object.keys(attrs)) expect(isClientAddressKey(key), key).toBe(false);
		for (const [key, value] of Object.entries(attrs)) {
			if (key === 'server.address' || key === 'net.host.ip' || key === 'url.full') continue;
			if (key === 'http.url' || key === 'http.host' || key === 'net.host.name') continue;
			expect(String(value), key).not.toMatch(IP_LIKE);
		}
		expect(JSON.stringify(attrs)).not.toContain('203.0.113.9');
	});
});
