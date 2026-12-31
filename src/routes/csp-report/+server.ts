import { createOncePer, parseCspReport, readLimited } from '#lib/server/http/csp.ts';
import { recordCspReport } from '#lib/server/observability/metrics.ts';
import type { RequestHandler } from './$types';

const MAX_BYTES = 16 * 1024;
/** The keys come from fixed lists (`parseCspReport`), so this map cannot grow without end. */
const firstThisHour = createOncePer(60 * 60 * 1000);

/**
 * Where browsers report what the Content-Security-Policy refuses (or would, in report-only mode).
 * Public, as /login has the policy too: whatever arrives is untrusted, and no URL is kept.
 */
export const POST: RequestHandler = async ({ request }) => {
	const type = request.headers.get('content-type')?.split(';')[0].trim().toLowerCase();
	if (type !== 'application/csp-report') return new Response(null, { status: 415 });
	// the declared length first: that answer gets out, while cutting a stream drops the connection
	const tooLong = Number(request.headers.get('content-length')) > MAX_BYTES;
	const body = tooLong ? null : await readLimited(request, MAX_BYTES);
	if (body === null) return new Response(null, { status: 413 });
	const violation = parseCspReport(body);
	if (!violation) return new Response(null, { status: 400 });
	const { directive, blocked, page } = violation;
	recordCspReport(directive, blocked);
	// extensions inject what they like into pages: counted, but nothing to fix here
	if (blocked !== 'extension' && firstThisHour(`${directive} ${blocked} ${page}`)) {
		console.warn(`[csp] ${directive} refuses ${blocked} on page "${page}"`);
	}
	return new Response(null, { status: 204 });
};
