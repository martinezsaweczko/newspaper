/**
 * Sessions ended by signing out. A session token is valid by its signature alone, so a copy of the
 * cookie would outlive the logout: its id (`sessionId`) is kept here until the token expires.
 *
 * The whole list is small (logouts of the last 7 days), so it is read in one query, at most every
 * `ttlMs`, and never per request. This process sees its own logouts at once.
 */
import { errorText } from '../error-text.ts';
import { gt, lte, sql } from 'drizzle-orm';
import type { Db } from '../db/index.ts';
import { revokedSessions } from '../db/schema.ts';

export interface RevokedSession {
	id: string;
	expiresAt: Date;
}

export async function saveRevoked(db: Db, session: RevokedSession): Promise<void> {
	await db
		.insert(revokedSessions)
		.values(session)
		.onDuplicateKeyUpdate({ set: { id: sql`id` } }); // signing out twice is fine
}

export async function listRevoked(db: Db, now = new Date()): Promise<RevokedSession[]> {
	return db.select().from(revokedSessions).where(gt(revokedSessions.expiresAt, now));
}

/** Expired tokens are refused anyway: their rows can go. */
export async function purgeRevoked(db: Db, now = new Date()): Promise<number> {
	const [result] = await db.delete(revokedSessions).where(lte(revokedSessions.expiresAt, now));
	return result.affectedRows;
}

export interface Revocations {
	has(id: string): Promise<boolean>;
	/** Ends the session in this process at once, then stores it. Rejects when it was not stored. */
	revoke(session: RevokedSession): Promise<void>;
}

export function createRevocations(deps: {
	load: () => Promise<RevokedSession[]>;
	save: (session: RevokedSession) => Promise<void>;
	warn?: (message: string) => void;
	ttlMs?: number;
	now?: () => number;
}): Revocations {
	const { load, save, warn = console.warn, ttlMs = 5000, now = Date.now } = deps;
	/** This process's own logouts: a list read just before one of them must not bring it back. */
	const own = new Map<string, number>();
	let stored: Set<string> | null = null;
	let loadedAt = -Infinity;
	let loading: Promise<void> | null = null;

	const refresh = () =>
		(loading ??= load()
			.then(
				(rows) => {
					stored = new Set(rows.map((r) => r.id));
				},
				(err: unknown) => {
					// Without any list nobody can be let in; with one, the database being away for a
					// moment must not sign everybody out.
					if (!stored) throw err;
					warn(`[auth] could not read the ended sessions: ${errorText(err)}`);
				}
			)
			.then(() => {
				loadedAt = now();
				for (const [id, expires] of own) if (expires <= now()) own.delete(id);
			})
			.finally(() => {
				loading = null;
			}));

	return {
		async has(id) {
			if (own.has(id)) return true;
			if (!stored || now() - loadedAt >= ttlMs) await refresh();
			return own.has(id) || stored!.has(id);
		},
		async revoke(session) {
			own.set(session.id, session.expiresAt.getTime());
			await save(session);
		}
	};
}
