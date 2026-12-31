/**
 * Client addresses, query strings, edition ids and database values never leave the process in a
 * trace.
 *
 * Client addresses: The HTTP auto-instrumentation records the
 * peer of every incoming request (`client.address`, `network.peer.address`, `net.peer.ip`, and
 * `http.client_ip` from X-Forwarded-For), which the privacy policy does not cover.
 *
 * The scrub happens in an exporter decorator (tracing.ts wraps every exporter in it), the last
 * step before anything is printed or sent, so it covers every span from every instrumentation,
 * whatever semconv version it follows, with no attribute list per instrumentation to maintain.
 * A span processor would do the same, but NodeSDK only accepts processors instead of its own
 * BatchSpanProcessor, which would mean importing `@opentelemetry/sdk-trace` at runtime; it is not
 * a direct dependency, so adapter-node would bundle a second copy of it.
 */
import type { ReadableSpan, SpanExporter } from '@opentelemetry/sdk-trace';
import { inspect } from 'node:util';
import { cleanError } from '../error-text.ts';

type ExportResult = Parameters<Parameters<SpanExporter['export']>[1]>[0];

/** Peer attributes, old and stable semantic conventions. */
const CLIENT_ADDRESS_KEYS = new Set([
	'client.address',
	'client.port',
	'network.peer.address',
	'network.peer.port',
	'net.peer.ip',
	'net.peer.port',
	'net.sock.peer.addr',
	'net.sock.peer.port',
	'net.sock.peer.name',
	'http.client_ip'
]);

/** Captured request headers (`headersToSpanAttributes`) could carry X-Forwarded-For & co. */
const REQUEST_HEADER_PREFIX = 'http.request.header.';

export function isClientAddressKey(key: string): boolean {
	return CLIENT_ADDRESS_KEYS.has(key) || key.startsWith(REQUEST_HEADER_PREFIX);
}

/** URL attributes, old and stable semantic conventions, plus SvelteKit's `http.url`. */
const URL_KEYS = new Set(['http.url', 'http.target', 'url.full', 'url.path']);

/**
 * A URL without its query string (the OAuth `code` and `state`, searches, account ids in the admin
 * filters), credentials or edition ids (the file's path in base64url).
 */
export function cleanUrl(url: string): string {
	return url
		.replace(/[?#].*$/s, '')
		.replace(/^([a-z][a-z0-9+.-]*:\/\/)[^/@]*@/i, '$1')
		.replace(/\/(pdf|thumb|leer)\/[^/]+/, '/$1/[id]');
}

const cleanErrors = (attributes: Record<string, unknown>) => {
	for (const key of ['exception.message', 'exception.stacktrace', 'error.message']) {
		const value = attributes[key];
		if (typeof value === 'string') attributes[key] = cleanError(value);
	}
};

/** Cleans a span in place (it has ended; only exporters read it). */
export function scrubSpan(span: ReadableSpan): ReadableSpan {
	const attributes = span.attributes as Record<string, unknown>;
	for (const key of Object.keys(attributes)) {
		const value = attributes[key];
		if (isClientAddressKey(key) || key === 'url.query') delete attributes[key];
		else if (URL_KEYS.has(key) && typeof value === 'string') attributes[key] = cleanUrl(value);
	}
	cleanErrors(attributes);
	for (const event of span.events) {
		if (event.attributes) cleanErrors(event.attributes as Record<string, unknown>);
	}
	if (span.status.message) span.status.message = cleanError(span.status.message);
	return span;
}

const SUCCESS: ExportResult = { code: 0 }; // ExportResultCode.SUCCESS
const FAILED: ExportResult = { code: 1 }; // ExportResultCode.FAILED

/** Scrubs every batch, then hands it to each target exporter. */
export function privateExporter(targets: SpanExporter[]): SpanExporter {
	return {
		export(spans, done) {
			for (const span of spans) scrubSpan(span);
			if (targets.length === 0) return done(SUCCESS);
			let left = targets.length;
			let result = SUCCESS;
			for (const target of targets) {
				target.export(spans, (r) => {
					if (r.code !== 0) result = r.error ? { code: 1, error: r.error } : FAILED;
					if (--left === 0) done(result);
				});
			}
		},
		async shutdown() {
			await Promise.all(targets.map((t) => t.shutdown()));
		},
		async forceFlush() {
			await Promise.all(targets.map((t) => t.forceFlush?.()));
		}
	};
}

/**
 * `OTEL_TRACES_EXPORTER=console`: prints each span like the SDK's ConsoleSpanExporter, for
 * looking at traces without a collector.
 */
export function consoleSpanExporter(): SpanExporter {
	return {
		export(spans, done) {
			for (const span of spans) {
				const ctx = span.spanContext();
				console.log(
					inspect(
						{
							resource: { attributes: span.resource.attributes },
							instrumentationScope: span.instrumentationScope,
							traceId: ctx.traceId,
							parentSpanId: span.parentSpanContext?.spanId,
							name: span.name,
							id: ctx.spanId,
							kind: span.kind,
							timestamp: span.startTime[0] * 1e6 + Math.round(span.startTime[1] / 1e3),
							duration: span.duration[0] * 1e6 + Math.round(span.duration[1] / 1e3),
							attributes: span.attributes,
							status: span.status,
							events: span.events
						},
						{ depth: 3, breakLength: 100 }
					)
				);
			}
			done(SUCCESS);
		},
		async shutdown() {}
	};
}
