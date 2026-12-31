import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createTestDb, type TestDb } from '../db/test-db.ts';
import { resolveUser } from './current.ts';
import {
	createRevocations,
	listRevoked,
	purgeRevoked,
	saveRevoked,
	type RevokedSession
} from './revoked.ts';
import { sessionId, signSession, signToken } from './session.ts';

const secret = 'test-secret-that-is-long-enough-123456';
const later = new Date(Date.now() + 60_000);

describe('sessionId', () => {
	it('differs between two sign-ins in the same second', () => {
		const at = Date.now();
		expect(sessionId(signSession('ana', secret, at))).not.toBe(
			sessionId(signSession('ana', secret, at))
		);
	});

	it('does not depend on the signature part', () => {
		const token = signSession('ana', secret);
		expect(sessionId(`${token.split('.')[0]}.other`)).toBe(sessionId(token));
	});
});

describe('signing out', () => {
	const setup = () => {
		const rows: RevokedSession[] = [];
		const revocations = createRevocations({
			load: async () => [...rows],
			save: async (s) => void rows.push(s)
		});
		const deps = {
			secret,
			localUsers: { version: () => 1 },
			loadUser: async () => null,
			isRevoked: revocations.has
		};
		return { revocations, deps };
	};

	it('ends that session and leaves the other devices alone', async () => {
		const { revocations, deps } = setup();
		const [phone, laptop] = [signSession('ana', secret), signSession('ana', secret)];
		expect(await resolveUser(phone, deps)).not.toBeNull();
		await revocations.revoke({ id: sessionId(phone), expiresAt: later });
		expect(await resolveUser(phone, deps)).toBeNull();
		expect(await resolveUser(laptop, deps)).not.toBeNull();
	});

	it('works for a cookie from before sessions had a nonce', async () => {
		const { revocations, deps } = setup();
		const old = signToken({ u: 'ana', exp: Math.floor(Date.now() / 1000) + 60, v: 1 }, secret);
		expect(await resolveUser(old, deps)).not.toBeNull();
		await revocations.revoke({ id: sessionId(old), expiresAt: later });
		expect(await resolveUser(old, deps)).toBeNull();
	});
});

describe('createRevocations', () => {
	it('reads the list once per TTL, however many requests ask', async () => {
		let clock = 0;
		const load = vi.fn(async () => [{ id: 'x', expiresAt: later }]);
		const r = createRevocations({ load, save: async () => {}, ttlMs: 5000, now: () => clock });
		expect(await Promise.all([r.has('x'), r.has('y'), r.has('x')])).toEqual([true, false, true]);
		clock = 4999;
		await r.has('y');
		expect(load).toHaveBeenCalledTimes(1);
		clock = 5000;
		await r.has('y');
		expect(load).toHaveBeenCalledTimes(2);
	});

	it('is not undone by a list read that started before the sign-out', async () => {
		let finish!: (rows: RevokedSession[]) => void;
		const r = createRevocations({
			load: () => new Promise((resolve) => (finish = resolve)),
			save: async () => {}
		});
		const asked = r.has('x');
		await r.revoke({ id: 'x', expiresAt: later });
		finish([]);
		expect(await asked).toBe(true);
		expect(await r.has('x')).toBe(true);
	});

	it('refuses the session here even when it could not be stored', async () => {
		const r = createRevocations({
			load: async () => [],
			save: () => Promise.reject(new Error('db down'))
		});
		await expect(r.revoke({ id: 'x', expiresAt: later })).rejects.toThrow('db down');
		expect(await r.has('x')).toBe(true);
	});

	it('keeps the last list while the database is away, and lets nobody in without one', async () => {
		let clock = 0;
		const load = vi.fn<() => Promise<RevokedSession[]>>();
		const warn = vi.fn();
		const r = createRevocations({ load, save: async () => {}, warn, now: () => clock });
		load.mockRejectedValueOnce(new Error('db down'));
		await expect(r.has('x')).rejects.toThrow('db down');
		load.mockResolvedValueOnce([{ id: 'x', expiresAt: later }]);
		expect(await r.has('x')).toBe(true);
		clock = 10_000;
		load.mockRejectedValueOnce(new Error('db down'));
		expect(await r.has('x')).toBe(true);
		expect(warn).toHaveBeenCalledOnce();
	});
});

describe('revoked_sessions (needs local MySQL)', () => {
	let t: TestDb | null = null;
	beforeAll(async () => {
		t = await createTestDb();
	}, 60_000);
	afterAll(async () => {
		await t?.drop();
	});

	it('stores a sign-out once, lists the live ones and purges the expired', async (ctx) => {
		if (!t) return ctx.skip();
		const now = new Date('2026-12-31T12:00:00Z');
		const live = { id: 'a'.repeat(64), expiresAt: new Date('2027-01-01T12:00:00Z') };
		await saveRevoked(t.db, live);
		await saveRevoked(t.db, live);
		await saveRevoked(t.db, { id: 'b'.repeat(64), expiresAt: now });
		expect(await listRevoked(t.db, now)).toEqual([live]);
		expect(await purgeRevoked(t.db, now)).toBe(1);
		expect(await purgeRevoked(t.db, now)).toBe(0);
	});
});
