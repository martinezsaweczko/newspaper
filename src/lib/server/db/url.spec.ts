import { randomBytes } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDb } from './index.ts';
import { createTestDb, type TestDb } from './test-db.ts';
import { connectionUrl } from './url.ts';

describe('connectionUrl', () => {
	it('allows the key exchange unless the URL decides', () => {
		expect(connectionUrl('mysql://a:p%40ss@db:3306/n')).toBe(
			'mysql://a:p%40ss@db:3306/n?allowPublicKeyRetrieval=true'
		);
		const off = 'mysql://a:b@db:3306/n?allowPublicKeyRetrieval=false';
		expect(connectionUrl(off)).toBe(off);
	});
});

describe('the first login of an account (needs local MySQL)', () => {
	let t: TestDb | null = null;
	const made: string[] = [];
	beforeAll(async () => {
		t = await createTestDb();
	}, 60_000);
	afterAll(async () => {
		for (const name of made) await t?.pool.query(`DROP USER IF EXISTS '${name}'@'%'`);
		await t?.drop();
	});

	/** A new account: the server has nothing cached for it, as after a restart. */
	async function newAccount(): Promise<URL> {
		const name = `np_test_${randomBytes(6).toString('hex')}`;
		await t!.pool.query(
			`CREATE USER '${name}'@'%' IDENTIFIED WITH caching_sha2_password BY 'first-login'`
		);
		made.push(name);
		const url = new URL(t!.url);
		url.username = name;
		url.password = 'first-login';
		url.pathname = '/';
		return url;
	}

	it('works without TLS', async (ctx) => {
		if (!t) return ctx.skip();
		const { pool } = createDb((await newAccount()).toString(), 1);
		try {
			await expect(pool.query('SELECT 1')).resolves.toBeDefined();
		} finally {
			await pool.end();
		}
	});

	it('is refused when DATABASE_URL turns the key exchange off', async (ctx) => {
		if (!t) return ctx.skip();
		const url = await newAccount();
		url.searchParams.set('allowPublicKeyRetrieval', 'false');
		const { pool } = createDb(url.toString(), 1);
		try {
			await expect(pool.query('SELECT 1')).rejects.toThrow('RSA public key');
		} finally {
			await pool.end();
		}
	});
});
