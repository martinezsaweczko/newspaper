import { editionAttributes, thumbnailer } from '#lib/server/library/index.ts';
import { editionFor } from '#lib/server/magazines/index.ts';
import { recordFrontPageViewed, recordThumbnail } from '#lib/server/observability/metrics.ts';
import { withSpan } from '#lib/server/observability/trace.ts';
import { ThumbnailerBusy } from '#lib/server/thumbs.ts';
import { cacheControl } from '#lib/server/http/cache.ts';
import { readFile } from 'node:fs/promises';
import type { RequestHandler } from './$types';

/** The edition's front page as JPEG (page 1, rendered once and cached on disk). */
export const GET: RequestHandler = async ({ params, request, locals, tracing }) => {
	const found = await editionFor(locals.user, params.id);
	if (!found) return new Response('No encontrado', { status: 404 });
	const { file: edition, facts } = found;
	tracing.current.setAttributes(editionAttributes(facts));
	const started = performance.now();
	const seconds = () => (performance.now() - started) / 1000;
	let thumb;
	try {
		thumb = await withSpan('newspaper.thumbnail.render', editionAttributes(facts), async (span) => {
			const result = await thumbnailer.get({
				abs: edition.abs,
				// the cache key: the two folders may hold the same relative path
				rel: edition.collection === 'magazine' ? `magazine:${edition.rel}` : edition.rel,
				mtimeMs: edition.stat.mtimeMs,
				size: edition.stat.size
			});
			span.setAttribute('newspaper.thumbnail.cache_hit', result.cached);
			return result;
		});
		recordThumbnail(thumb.cached ? 'hit' : 'miss', seconds());
	} catch (err) {
		recordThumbnail('error', seconds());
		if (err instanceof ThumbnailerBusy) {
			// the page asks again by itself (FrontPage.svelte)
			return new Response('Hay muchas portadas en cola. Inténtalo en unos segundos.', {
				status: 503,
				headers: { 'cache-control': 'no-store', 'retry-after': '5' }
			});
		}
		console.warn(`[thumb] ${edition.rel}: ${(err as Error).message}`);
		return new Response('Portada no disponible', {
			status: 502,
			headers: { 'cache-control': 'no-store' }
		});
	}

	const etag = `"${thumb.key.slice(0, 32)}"`;
	const headers = {
		'cache-control': cacheControl(edition.collection, 'cover'),
		etag
	};
	if (request.headers.get('if-none-match') === etag) {
		return new Response(null, { status: 304, headers });
	}
	const body = await readFile(thumb.file);
	recordFrontPageViewed(facts.mastheadSlug, facts.region);
	return new Response(body, {
		headers: { ...headers, 'content-type': 'image/jpeg', 'content-length': String(body.length) }
	});
};
