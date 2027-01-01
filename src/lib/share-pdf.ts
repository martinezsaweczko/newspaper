/**
 * Getting an edition into Apple Books. A website cannot add to Books; the iOS Share menu can, and
 * `navigator.share` opens it with a file that is already in memory.
 */

/** Larger PDFs are left to the plain download: the whole file is held in the phone's memory. */
export const MAX_SHARE_BYTES = 150 * 1024 * 1024;
/** Nothing received for this long: give up, so the reader can try again. */
export const STALL_MS = 30_000;

export class TooLargeError extends Error {}

/** iPhone or iPad. iPadOS Safari says it is a Mac; no Mac has a touch screen. */
export function isAppleMobile(nav: Pick<Navigator, 'userAgent' | 'maxTouchPoints'>): boolean {
	return (
		/iPhone|iPad|iPod/.test(nav.userAgent) ||
		(/Macintosh/.test(nav.userAgent) && nav.maxTouchPoints > 1)
	);
}

/** `El País 17-11-2026.pdf`: Books shows the file name as the title. */
export function pdfFileName(masthead: string, date: string): string {
	const clean = `${masthead} ${date}`
		.replace(/[/\\:]/g, '-')
		.replace(/\s+/g, ' ')
		.trim();
	return `${clean}.pdf`;
}

/** Download a PDF into a File, reporting the fraction received (null while the size is unknown). */
export async function fetchPdf(
	url: string,
	name: string,
	{
		signal,
		onProgress = () => {},
		maxBytes = MAX_SHARE_BYTES,
		stallMs = STALL_MS,
		fetcher = fetch
	}: {
		signal?: AbortSignal;
		onProgress?: (fraction: number | null) => void;
		maxBytes?: number;
		stallMs?: number;
		fetcher?: typeof fetch;
	} = {}
): Promise<File> {
	const abort = new AbortController();
	const cancel = () => abort.abort(signal?.reason);
	if (signal?.aborted) cancel();
	signal?.addEventListener('abort', cancel);
	let timer: ReturnType<typeof setTimeout> | undefined;
	const alive = () => {
		clearTimeout(timer);
		timer = setTimeout(() => abort.abort(new Error('the download stalled')), stallMs);
	};
	try {
		alive();
		const response = await fetcher(url, { signal: abort.signal });
		// A session that ended redirects to the login page, which is a 200 too
		const type = response.headers.get('content-type') ?? '';
		if (!response.ok || !response.body || !type.startsWith('application/pdf')) {
			throw new Error(`could not download the PDF: ${response.status} ${type}`);
		}
		const total = Number(response.headers.get('content-length')) || 0;
		if (total > maxBytes) throw new TooLargeError(`${total} bytes`);

		const reader = response.body.getReader();
		const chunks: Uint8Array<ArrayBuffer>[] = [];
		let received = 0;
		for (;;) {
			const { done, value } = await reader.read();
			if (done) break;
			alive();
			received += value.byteLength;
			if (received > maxBytes) throw new TooLargeError(`over ${maxBytes} bytes`);
			chunks.push(value as Uint8Array<ArrayBuffer>);
			onProgress(total ? Math.min(1, received / total) : null);
		}
		if (total && received !== total) throw new Error(`got ${received} of ${total} bytes`);
		return new File(chunks, name, { type: 'application/pdf' });
	} catch (err) {
		abort.abort(); // stop what is left of the download
		throw err;
	} finally {
		clearTimeout(timer);
		signal?.removeEventListener('abort', cancel);
	}
}
