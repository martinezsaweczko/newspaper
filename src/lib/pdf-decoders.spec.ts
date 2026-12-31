import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DecoderFactory } from './pdf-decoders.ts';

afterEach(() => vi.unstubAllGlobals());

describe('DecoderFactory', () => {
	// a new pdf.js that renames its decoders must fail here, not show blank pictures
	it('serves every image decoder the installed pdf.js asks for', async () => {
		const worker = readFileSync(
			createRequire(import.meta.url).resolve('pdfjs-dist/build/pdf.worker.mjs'),
			'utf8'
		);
		const names = [...worker.matchAll(/_filename = "([^"]+)"/g)].map((m) => m[1]);
		expect(names.length).toBeGreaterThan(0);
		const fetched = vi.fn(async (url: string) => new Response(url));
		vi.stubGlobal('fetch', fetched);
		for (const filename of names) {
			await new DecoderFactory().fetch({ kind: 'wasmUrl', filename });
			expect(fetched.mock.lastCall?.[0]).toContain(filename.replace('.wasm', ''));
		}
	});

	it('refuses other files and failed downloads', async () => {
		vi.stubGlobal('fetch', async () => new Response(null, { status: 404 }));
		const factory = new DecoderFactory();
		await expect(factory.fetch({ kind: 'cMapUrl', filename: 'x' })).rejects.toThrow('not shipped');
		await expect(factory.fetch({ kind: 'wasmUrl', filename: 'jbig2.wasm' })).rejects.toThrow('404');
	});
});
