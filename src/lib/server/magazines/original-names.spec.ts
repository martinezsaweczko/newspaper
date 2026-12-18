import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
	cleanOriginalName,
	MAX_ORIGINAL_NAME,
	readOriginalName,
	SIDECAR_SUFFIX
} from './original-names.ts';

describe('cleanOriginalName', () => {
	it('keeps one trimmed line, clipped', () => {
		expect(cleanOriginalName('  The Economist\n12, Dec\t2026.pdf ')).toBe(
			'The Economist 12, Dec 2026.pdf'
		);
		expect(cleanOriginalName('x'.repeat(400))).toHaveLength(MAX_ORIGINAL_NAME);
	});

	it('drops names without a letter or a digit', () => {
		for (const name of [null, undefined, 42, '', '   ', '—.—']) {
			expect(cleanOriginalName(name)).toBeNull();
		}
	});
});

describe('readOriginalName', () => {
	let dir: string;
	let file: string;
	beforeEach(async () => {
		dir = await mkdtemp(join(tmpdir(), 'np-sidecar-'));
		await mkdir(join(dir, '1234567890'));
		file = join(dir, '1234567890', '1500-987654321.pdf');
		await writeFile(file, '%PDF');
	});
	afterEach(async () => {
		await rm(dir, { recursive: true, force: true });
	});
	const sidecar = (content: string) => writeFile(file + SIDECAR_SUFFIX, content);

	it("reads telegram-download's sidecar", async () => {
		await sidecar('{"version":1,"original_file_name":"The Economist 12, Dec 2026.pdf"}\n');
		expect(await readOriginalName(file)).toBe('The Economist 12, Dec 2026.pdf');
	});

	it('ignores fields it does not know and cleans the name', async () => {
		await sidecar('{"version":2,"original_file_name":"Barron\'s\\nDec 2026.pdf","channel":"x"}');
		expect(await readOriginalName(file)).toBe("Barron's Dec 2026.pdf");
	});

	it('is null without a usable sidecar', async () => {
		expect(await readOriginalName(file)).toBeNull();
		for (const content of [
			'',
			'not json',
			'null',
			'"a name"',
			'{"original_file_name":42}',
			'{"original_file_name":"  "}',
			`{"original_file_name":"${'x'.repeat(20_000)}"}`
		]) {
			await sidecar(content);
			expect(await readOriginalName(file)).toBeNull();
		}
	});

	it('never follows a symlink or reads a directory', async () => {
		const outside = join(dir, 'outside.json');
		await writeFile(outside, '{"original_file_name":"Secret.pdf"}');
		await symlink(outside, file + SIDECAR_SUFFIX);
		expect(await readOriginalName(file)).toBeNull();
		await rm(file + SIDECAR_SUFFIX);
		await mkdir(file + SIDECAR_SUFFIX);
		expect(await readOriginalName(file)).toBeNull();
	});
});
