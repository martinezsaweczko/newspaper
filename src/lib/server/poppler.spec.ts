import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { extractSample } from './magazines/sample.ts';
import { popplerEnv } from './poppler.ts';
import { createThumbnailer } from './thumbs.ts';

describe('popplerEnv', () => {
	it('keeps only what poppler needs', () => {
		expect(
			popplerEnv({
				PATH: '/bin',
				LANG: 'C',
				SESSION_SECRET: 's',
				DATABASE_URL: 'd',
				AI_API_KEY: 'k'
			})
		).toEqual({ PATH: '/bin', LANG: 'C' });
	});
});

describe('the child processes', () => {
	const dir = mkdtempSync(path.join(tmpdir(), 'np-poppler-'));
	afterAll(() => rmSync(dir, { recursive: true, force: true }));
	beforeEach(() => vi.stubEnv('SESSION_SECRET', 'top-secret'));
	afterEach(() => vi.unstubAllEnvs());

	/** A stand-in for poppler that prints its environment. */
	const fake = (name: string, script: string) => {
		const bin = path.join(dir, name);
		writeFileSync(bin, `#!/bin/sh\n${script}\n`);
		chmodSync(bin, 0o755);
		return bin;
	};

	it('pdftotext does not see the secrets', async () => {
		const out = await extractSample('/x.pdf', { bin: fake('text', 'env') });
		expect(out).toContain('PATH=');
		expect(out).not.toContain('top-secret');
	});

	it('pdftoppm does not see the secrets', async () => {
		const bin = fake('ppm', 'echo "secret=[$SESSION_SECRET]" >&2; exit 1');
		const thumbs = createThumbnailer({ cacheDir: path.join(dir, 'thumbs'), bin });
		await expect(thumbs.get({ abs: '/x.pdf', rel: 'x.pdf', mtimeMs: 1, size: 1 })).rejects.toThrow(
			'secret=[]'
		);
	});
});
