/**
 * The text of a magazine's first pages, for the classifier: `pdftotext` (poppler-utils, next to
 * the `pdftoppm` that renders front pages). A scanned PDF has no text layer and gives ''.
 */
import { execFile } from 'node:child_process';
import { popplerEnv } from '../poppler.ts';

export interface SampleOptions {
	/** Pages read from the start (cover, contents, first pages). */
	pages?: number;
	timeoutMs?: number;
	bin?: string;
}

/** `file` is an absolute path (from resolveId), so it can never be read as an option. */
export function extractSample(
	file: string,
	{ pages = 4, timeoutMs = 20_000, bin = 'pdftotext' }: SampleOptions = {}
): Promise<string> {
	return new Promise((resolve, reject) => {
		execFile(
			bin,
			['-q', '-f', '1', '-l', String(pages), '-enc', 'UTF-8', file, '-'],
			{
				timeout: timeoutMs,
				killSignal: 'SIGKILL',
				maxBuffer: 4 * 1024 * 1024,
				windowsHide: true,
				encoding: 'utf8',
				env: popplerEnv()
			},
			(err, stdout) => {
				if (err) reject(new Error(`${bin} failed: ${err.message.slice(0, 200)}`));
				else resolve(stdout);
			}
		);
	});
}
