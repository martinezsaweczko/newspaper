import { describe, expect, it, vi } from 'vitest';
import {
	canSeeIssue,
	createGateCache,
	standingOf,
	type AdultGate,
	type FileFlag,
	type TitleFlag
} from './access.ts';

const T = (min: number) => new Date(Date.UTC(2026, 11, 31, 10, min));
const issue = { slug: 'hola', path: 'x/hola.pdf', size: 10, mtimeMs: 5.7 };
const gate = (title: TitleFlag | null, file: Partial<FileFlag> | null, perIssue = true) =>
	({
		titles: new Map(title ? [['hola', title]] : []),
		files: new Map(
			file
				? [
						[
							'x/hola.pdf',
							{ size: 10, mtimeMs: 5, adult: null, titledAt: T(0), checkedAt: T(0), ...file }
						]
					]
				: []
		),
		perIssue
	}) satisfies AdultGate;
const byAi = (adult: boolean | null): TitleFlag => ({ adult, source: 'ai', reviewedAt: null });
const byAdmin = (adult: boolean, at = T(5)): TitleFlag => ({
	adult,
	source: 'admin',
	reviewedAt: at
});

describe('standingOf', () => {
	it('opens an issue only when its title is open and the file was checked', () => {
		expect(standingOf(issue, gate(byAi(false), { adult: false }))).toBe('open');
		expect(standingOf(issue, gate(byAi(false), { adult: null }))).toBe('pending');
		expect(standingOf(issue, gate(byAi(false), null))).toBe('pending');
		expect(standingOf(issue, gate(byAi(null), { adult: false }))).toBe('pending');
		expect(standingOf(issue, gate(null, { adult: false }))).toBe('pending');
	});

	it('hides an adult issue filed under an open title, and every issue of an adult title', () => {
		expect(standingOf(issue, gate(byAi(false), { adult: true }))).toBe('adult');
		expect(standingOf(issue, gate(byAi(true), { adult: false }))).toBe('adult');
	});

	it('does not carry a verdict over to a changed file', () => {
		expect(standingOf({ ...issue, size: 11 }, gate(byAi(false), { adult: false }))).toBe('pending');
		expect(standingOf({ ...issue, mtimeMs: 6 }, gate(byAi(false), { adult: false }))).toBe(
			'pending'
		);
	});

	it("an admin's «Para todos» covers the files there then, not the later ones", () => {
		expect(standingOf(issue, gate(byAdmin(false), { adult: true }))).toBe('open');
		expect(standingOf(issue, gate(byAdmin(false), { adult: null }))).toBe('open');
		const later = { titledAt: T(6), checkedAt: T(6) };
		expect(standingOf(issue, gate(byAdmin(false), { adult: true, ...later }))).toBe('adult');
		expect(standingOf(issue, gate(byAdmin(false), { adult: null, ...later }))).toBe('pending');
		expect(standingOf(issue, gate(byAdmin(false), { adult: false, ...later }))).toBe('open');
		// rows older than the column: when the file was named
		expect(standingOf(issue, gate(byAdmin(false), { titledAt: null }))).toBe('open');
	});

	it('goes by the title alone without an AI', () => {
		expect(standingOf(issue, gate(byAdmin(false), null, false))).toBe('open');
		expect(standingOf(issue, gate(byAdmin(true), null, false))).toBe('adult');
		expect(standingOf(issue, gate(null, null, false))).toBe('pending');
	});
});

describe('canSeeIssue', () => {
	it('shows everything to readers with the permission, only open issues to the others', () => {
		const flagged = gate(byAi(false), { adult: true });
		expect(canSeeIssue({ adult: true }, issue, flagged)).toBe(true);
		expect(canSeeIssue({ adult: true }, issue, null)).toBe(true);
		expect(canSeeIssue({ adult: false }, issue, flagged)).toBe(false);
		expect(canSeeIssue(null, issue, flagged)).toBe(false);
		expect(canSeeIssue({ adult: false }, issue, gate(byAi(false), { adult: false }))).toBe(true);
	});

	it('shows no magazine to the others while the flags are unknown', () => {
		expect(canSeeIssue({ adult: false }, issue, null)).toBe(false);
	});
});

const A = gate(byAi(true), null);

describe('createGateCache', () => {
	it('caches the flags for the ttl and reloads after an invalidation', async () => {
		let t = 0;
		const load = vi.fn(async () => A);
		const flags = createGateCache(load, { ttlMs: 1000, now: () => t });
		expect(await flags.get()).toEqual(A);
		t = 500;
		await flags.get();
		expect(load).toHaveBeenCalledTimes(1);
		flags.invalidate();
		await flags.get();
		expect(load).toHaveBeenCalledTimes(2);
		t = 2000;
		await flags.get();
		expect(load).toHaveBeenCalledTimes(3);
	});

	it('shares one load between parallel requests', async () => {
		const load = vi.fn(async () => A);
		const flags = createGateCache(load);
		await Promise.all([flags.get(), flags.get(), flags.get()]);
		expect(load).toHaveBeenCalledTimes(1);
	});

	it('keeps the last good flags when a load fails, and warns once', async () => {
		let t = 0;
		const log = vi.fn();
		const load = vi
			.fn<() => Promise<AdultGate>>()
			.mockResolvedValueOnce(A)
			.mockRejectedValue(new Error('db down'));
		const flags = createGateCache(load, { ttlMs: 10, now: () => t, log });
		expect(await flags.get()).toEqual(A);
		t = 100;
		expect(await flags.get()).toEqual(A);
		expect(await flags.get()).toEqual(A);
		expect(log).toHaveBeenCalledTimes(1);
	});

	it('answers null when nothing could ever be read', async () => {
		const flags = createGateCache(async () => Promise.reject(new Error('down')), {
			log: () => {}
		});
		expect(await flags.get()).toBeNull();
	});
});
