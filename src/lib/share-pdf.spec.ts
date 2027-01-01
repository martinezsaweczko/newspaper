import { describe, expect, it, vi } from 'vitest';
import { fetchPdf, isAppleMobile, pdfFileName, TooLargeError } from './share-pdf.ts';

const MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Safari/605.1.15';
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) Safari/604.1';

describe('isAppleMobile', () => {
	it('knows iPhones, and iPads that say they are Macs', () => {
		expect(isAppleMobile({ userAgent: IPHONE, maxTouchPoints: 5 })).toBe(true);
		expect(isAppleMobile({ userAgent: MAC, maxTouchPoints: 5 })).toBe(true);
	});
	it('leaves out Macs and Android', () => {
		expect(isAppleMobile({ userAgent: MAC, maxTouchPoints: 0 })).toBe(false);
		expect(isAppleMobile({ userAgent: 'Mozilla/5.0 (Linux; Android 10)', maxTouchPoints: 5 })).toBe(
			false
		);
	});
});

describe('pdfFileName', () => {
	it('is the masthead and date, without path separators', () => {
		expect(pdfFileName('El País', '17/11/2026')).toBe('El País 17-11-2026.pdf');
		expect(pdfFileName('AC/DC:  Especial', '12/2026')).toBe('AC-DC- Especial 12-2026.pdf');
	});
});

describe('fetchPdf', () => {
	const answer = (body: BodyInit, headers: Record<string, string> = {}, status = 200) =>
		vi.fn(
			async () =>
				new Response(body, { status, headers: { 'content-type': 'application/pdf', ...headers } })
		) as unknown as typeof fetch;

	it('returns the file and reports progress', async () => {
		const seen: (number | null)[] = [];
		const file = await fetchPdf('/pdf/x', 'a.pdf', {
			fetcher: answer('%PDF-1.7', { 'content-length': '8' }),
			onProgress: (f) => seen.push(f)
		});
		expect(file.name).toBe('a.pdf');
		expect(file.type).toBe('application/pdf');
		expect(await file.text()).toBe('%PDF-1.7');
		expect(seen.at(-1)).toBe(1);
	});

	it('refuses a file over the limit, declared or not', async () => {
		const declared = answer('12345678', { 'content-length': '8' });
		await expect(
			fetchPdf('/pdf/x', 'a.pdf', { fetcher: declared, maxBytes: 4 })
		).rejects.toBeInstanceOf(TooLargeError);
		await expect(
			fetchPdf('/pdf/x', 'a.pdf', { fetcher: answer('12345678'), maxBytes: 4 })
		).rejects.toBeInstanceOf(TooLargeError);
	});

	it('refuses an error, a login page and a cut-off file', async () => {
		await expect(fetchPdf('/pdf/x', 'a.pdf', { fetcher: answer('no', {}, 404) })).rejects.toThrow(
			'404'
		);
		await expect(
			fetchPdf('/pdf/x', 'a.pdf', { fetcher: answer('<html>', { 'content-type': 'text/html' }) })
		).rejects.toThrow('text/html');
		await expect(
			fetchPdf('/pdf/x', 'a.pdf', { fetcher: answer('%PDF', { 'content-length': '8' }) })
		).rejects.toThrow('got 4 of 8');
	});

	const hang = ((_url: string, { signal }: RequestInit) =>
		new Promise((_resolve, reject) => {
			signal!.addEventListener('abort', () => reject(signal!.reason));
		})) as unknown as typeof fetch;

	it('gives up when nothing arrives', async () => {
		await expect(fetchPdf('/pdf/x', 'a.pdf', { fetcher: hang, stallMs: 5 })).rejects.toThrow(
			'stalled'
		);
	});

	it('stops when cancelled', async () => {
		const abort = new AbortController();
		const pending = fetchPdf('/pdf/x', 'a.pdf', { fetcher: hang, signal: abort.signal });
		abort.abort();
		await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
	});
});
