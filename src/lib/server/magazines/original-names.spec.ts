import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createTestDb, type TestDb } from '../db/test-db.ts';
import {
	cleanOriginalName,
	MAX_ORIGINAL_NAME,
	originalNamesFrom,
	parseStoredPath
} from './original-names.ts';

describe('parseStoredPath', () => {
	it("reads telegram-download's IDs as strings", () => {
		expect(parseStoredPath('1234567890/1500-987654321.pdf')).toEqual({
			channelId: '1234567890',
			messageId: '1500',
			documentId: '987654321'
		});
		// BIGINTs past 2^53 stay exact
		expect(parseStoredPath('-1001234567890/7-5764607523034234881.pdf')?.documentId).toBe(
			'5764607523034234881'
		);
	});

	it('refuses any other path', () => {
		for (const path of [
			'Barron.pdf',
			'revistas/Barron - 2026.pdf',
			'123/1500.pdf',
			'123/1500-98.pdf/x',
			'a/123/1500-98.pdf',
			'123/1500-98',
			'../123/1500-98.pdf'
		]) {
			expect(parseStoredPath(path)).toBeNull();
		}
	});
});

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

describe('originalNamesFrom', () => {
	it('asks only for telegram-download paths, in chunks', async () => {
		const query = vi.fn(async () => [[]] as never);
		const lookup = originalNamesFrom({ query } as never);
		expect(await lookup(['Barron.pdf'])).toEqual(new Map());
		expect(query).not.toHaveBeenCalled();
		const paths = Array.from({ length: 450 }, (_, i) => `1/${i + 1}-9.pdf`);
		await lookup(paths);
		expect(query).toHaveBeenCalledTimes(3);
	});
});

let t: TestDb | null = null;
beforeAll(async () => {
	t = await createTestDb();
	// the columns of telegram-download's `documents` this app may read
	await t?.pool.query(`CREATE TABLE documents (
		id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
		channel_id BIGINT NOT NULL,
		message_id BIGINT NOT NULL,
		document_id BIGINT NOT NULL,
		original_file_name TEXT NULL,
		stored_path VARCHAR(1024) NULL,
		UNIQUE KEY uq (channel_id, message_id, document_id)
	)`);
}, 60_000);
afterAll(async () => {
	await t?.drop();
});

describe("original names from telegram-download's database (needs local MySQL)", () => {
	it('finds each file by its IDs and checks the stored path', async (ctx) => {
		if (!t) return ctx.skip();
		await t.pool.query(
			`INSERT INTO documents (channel_id, message_id, document_id, original_file_name, stored_path)
			 VALUES (?, ?, ?, ?, ?), (?, ?, ?, ?, ?), (?, ?, ?, ?, ?), (?, ?, ?, ?, ?)`,
			[
				...['1234567890', '1500', '5764607523034234881', 'The Economist 12, Dec 2026.pdf'],
				'1234567890/1500-5764607523034234881.pdf',
				...['1234567890', '1501', '7', 'Barron’s - December 14, 2026.pdf', '1234567890/1501-7.pdf'],
				// evicted: the file is gone, its path cleared
				...['1234567890', '1502', '8', 'Old.pdf', null],
				// a row whose path does not match the file asked about
				...['42', '1', '9', 'Wrong.pdf', 'elsewhere/1-9.pdf']
			]
		);
		const lookup = originalNamesFrom(t.pool);
		expect(
			await lookup([
				'1234567890/1500-5764607523034234881.pdf',
				'1234567890/1501-7.pdf',
				'1234567890/1502-8.pdf',
				'42/1-9.pdf',
				'99/1-1.pdf'
			])
		).toEqual(
			new Map([
				['1234567890/1500-5764607523034234881.pdf', 'The Economist 12, Dec 2026.pdf'],
				['1234567890/1501-7.pdf', 'Barron’s - December 14, 2026.pdf']
			])
		);
	});
});
