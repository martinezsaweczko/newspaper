/**
 * The image decoders pdf.js keeps out of its bundle. Without them the reader shows blank boxes for
 * JPEG 2000 (openjpeg) and for JBIG2 and CCITT fax images (jbig2), common in scanned pages.
 *
 * pdf.js would load them by name from a folder (`wasmUrl`); Vite serves them under hashed names, so
 * this factory maps one to the other. pdf.js asks only when a PDF needs one.
 */
import jbig2 from 'pdfjs-dist/wasm/jbig2.wasm?url&no-inline';
import openjpeg from 'pdfjs-dist/wasm/openjpeg.wasm?url&no-inline';

const URLS: Record<string, string> = { 'jbig2.wasm': jbig2, 'openjpeg.wasm': openjpeg };

/** Passed to `getDocument` as `BinaryDataFactory`. */
export class DecoderFactory {
	async fetch({ kind, filename }: { kind: string; filename: string }): Promise<Uint8Array> {
		const url = kind === 'wasmUrl' ? URLS[filename] : undefined;
		if (!url) throw new Error(`${filename} is not shipped with the reader`);
		const response = await fetch(url);
		if (!response.ok) throw new Error(`could not load ${filename}: ${response.status}`);
		return new Uint8Array(await response.arrayBuffer());
	}
}
