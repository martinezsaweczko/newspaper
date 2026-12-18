import { describe, expect, it, vi } from 'vitest';
import { canSeeTitle, createAdultFlags } from './access.ts';

describe('canSeeTitle', () => {
	const flags = new Set(['playboy']);

	it('hides flagged titles from readers without the permission', () => {
		expect(canSeeTitle({ adult: false }, 'playboy', flags)).toBe(false);
		expect(canSeeTitle({ adult: false }, 'muy-historia', flags)).toBe(true);
		expect(canSeeTitle(null, 'playboy', flags)).toBe(false);
	});

	it('shows everything to readers with the permission', () => {
		expect(canSeeTitle({ adult: true }, 'playboy', flags)).toBe(true);
		expect(canSeeTitle({ adult: true }, 'playboy', null)).toBe(true);
	});

	it('shows no magazine to the others while the flags are unknown', () => {
		expect(canSeeTitle({ adult: false }, 'muy-historia', null)).toBe(false);
	});
});

describe('createAdultFlags', () => {
	it('caches the flags for the ttl and reloads after an invalidation', async () => {
		let t = 0;
		const load = vi.fn(async () => new Set(['a']));
		const flags = createAdultFlags(load, { ttlMs: 1000, now: () => t });
		expect(await flags.get()).toEqual(new Set(['a']));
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
		const load = vi.fn(async () => new Set<string>());
		const flags = createAdultFlags(load);
		await Promise.all([flags.get(), flags.get(), flags.get()]);
		expect(load).toHaveBeenCalledTimes(1);
	});

	it('keeps the last good flags when a load fails, and warns once', async () => {
		let t = 0;
		const log = vi.fn();
		const load = vi
			.fn<() => Promise<Set<string>>>()
			.mockResolvedValueOnce(new Set(['a']))
			.mockRejectedValue(new Error('db down'));
		const flags = createAdultFlags(load, { ttlMs: 10, now: () => t, log });
		expect(await flags.get()).toEqual(new Set(['a']));
		t = 100;
		expect(await flags.get()).toEqual(new Set(['a']));
		expect(await flags.get()).toEqual(new Set(['a']));
		expect(log).toHaveBeenCalledTimes(1);
	});

	it('answers null when nothing could ever be read', async () => {
		const flags = createAdultFlags(async () => Promise.reject(new Error('down')), {
			log: () => {}
		});
		expect(await flags.get()).toBeNull();
	});
});
