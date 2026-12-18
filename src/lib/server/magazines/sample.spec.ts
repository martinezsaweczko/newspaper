import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { makeSampleMagazine } from '../../../../scripts/make-samples.mjs';
import { extractSample } from './sample.ts';

const hasPdftotext = (() => {
	try {
		execFileSync('pdftotext', ['-v'], { stdio: 'ignore' });
		return true;
	} catch {
		return false;
	}
})();

const dir = mkdtempSync(path.join(tmpdir(), 'np-sample-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe.skipIf(!hasPdftotext)('extractSample', () => {
	it('reads the text of a cover', async () => {
		const file = path.join(dir, 'ciencia.pdf');
		writeFileSync(
			file,
			makeSampleMagazine(['x.pdf', 'Ciencia Hoy', ['El cerebro dormido', 'Robots'], 0.3])
		);
		const text = await extractSample(file);
		expect(text).toContain('Ciencia Hoy');
		expect(text).toContain('El cerebro dormido');
	});

	it('fails on a file that is not a PDF', async () => {
		const file = path.join(dir, 'broken.pdf');
		writeFileSync(file, 'not a pdf');
		await expect(extractSample(file)).rejects.toThrow('pdftotext failed');
	});
});
