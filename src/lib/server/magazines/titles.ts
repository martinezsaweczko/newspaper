/**
 * Magazine titles and their adult flag (`magazine_titles`). Pure over a Drizzle handle: the sync
 * job records the titles it sees and the AI's answers, the admin page records decisions.
 *
 * The flag sums up the title's issues (verdicts.ts). A title nobody has classified yet has `adult`
 * null and is hidden from readers without the adult permission. The AI writes only while no admin
 * has decided (`source` null or 'ai'); an admin's decision (`source` = 'admin') is final.
 */
import { and, asc, count, eq, inArray, isNull, ne, notInArray, or, sql } from 'drizzle-orm';
import type { CurrentUser } from '../../types.ts';
import type { Db } from '../db/index.ts';
import { magazineTitles, type MagazineTitleRow } from '../db/schema.ts';

export interface SeenTitle {
	slug: string;
	name: string;
}

/** The AI's answer about one title. */
export interface Verdict {
	adult: boolean;
	/** 0-100. */
	confidence: number;
	reason: string;
}

/** After a failed AI attempt, wait this long before asking again. */
export const AI_RETRY_MS = 6 * 60 * 60 * 1000;

const clip = (text: string, max: number) =>
	text.length > max ? text.slice(0, max - 1) + '…' : text;

/**
 * Add the titles not in the table yet (unclassified) and refresh the display names of the others.
 * Returns the slugs that were new.
 */
export async function recordSeenTitles(
	db: Db,
	seen: SeenTitle[],
	now = new Date()
): Promise<string[]> {
	if (seen.length === 0) return [];
	const known = new Map(
		(
			await db
				.select({ slug: magazineTitles.slug, name: magazineTitles.name })
				.from(magazineTitles)
				.where(
					inArray(
						magazineTitles.slug,
						seen.map((t) => t.slug)
					)
				)
		).map((r) => [r.slug, r.name])
	);
	const fresh = seen.filter((t) => !known.has(t.slug));
	if (fresh.length > 0) {
		// two processes (or two runs) may race: the second insert of a slug changes nothing
		await db
			.insert(magazineTitles)
			.values(fresh.map((t) => ({ slug: t.slug, name: clip(t.name, 200), createdAt: now })))
			.onDuplicateKeyUpdate({ set: { slug: sql`${magazineTitles.slug}` } });
	}
	for (const t of seen) {
		const name = clip(t.name, 200);
		if (known.has(t.slug) && known.get(t.slug) !== name) {
			await db.update(magazineTitles).set({ name }).where(eq(magazineTitles.slug, t.slug));
		}
	}
	return fresh.map((t) => t.slug);
}

/** Every title, oldest first (the admin page sorts them for display). */
export async function listTitles(db: Db): Promise<MagazineTitleRow[]> {
	return db
		.select()
		.from(magazineTitles)
		.orderBy(asc(magazineTitles.createdAt), asc(magazineTitles.slug));
}

/** No admin has decided: the AI may still write. */
const notDecided = (slug: string) =>
	and(
		eq(magazineTitles.slug, slug),
		or(isNull(magazineTitles.source), ne(magazineTitles.source, 'admin'))
	);

/** The AI answered: the title takes its answer until an admin decides. */
export async function recordVerdict(
	db: Db,
	slug: string,
	verdict: Verdict,
	now = new Date()
): Promise<void> {
	await db
		.update(magazineTitles)
		.set({
			adult: verdict.adult,
			source: 'ai',
			aiAdult: verdict.adult,
			aiConfidence: Math.round(Math.min(100, Math.max(0, verdict.confidence))),
			aiReason: clip(verdict.reason, 500),
			aiError: null,
			aiCheckedAt: now
		})
		.where(notDecided(slug));
}

/** The AI could not answer: the title stays as it was (unclassified = hidden), retried later. */
export async function recordAiFailure(
	db: Db,
	slug: string,
	error: string,
	now = new Date()
): Promise<void> {
	await db
		.update(magazineTitles)
		.set({ aiError: clip(error, 300), aiCheckedAt: now })
		.where(notDecided(slug));
}

export type ReviewResult = { ok: true } | { ok: false; error: 'not-found' | 'not-admin' };

/** An admin decides: final, the AI never changes it again. */
export async function reviewTitle(
	db: Db,
	actor: CurrentUser,
	slug: string,
	adult: boolean,
	now = new Date()
): Promise<ReviewResult> {
	if (actor.role !== 'admin' || actor.status !== 'approved') {
		return { ok: false, error: 'not-admin' };
	}
	const [result] = await db
		.update(magazineTitles)
		.set({
			adult,
			source: 'admin',
			reviewedBy: actor.kind === 'google' ? actor.id : null,
			reviewedByLocal: actor.kind === 'local' ? actor.name : null,
			reviewedAt: now
		})
		.where(eq(magazineTitles.slug, slug));
	return result.affectedRows > 0 ? { ok: true } : { ok: false, error: 'not-found' };
}

/**
 * Titles nobody has classified yet (no AI answer, no admin decision): hidden until then from
 * readers without the adult permission.
 * The AI's answer applies as soon as it arrives, so only these wait for someone.
 */
export async function titlesUnclassified(db: Db): Promise<number> {
	const [row] = await db
		.select({ n: count() })
		.from(magazineTitles)
		.where(isNull(magazineTitles.adult));
	return Number(row?.n ?? 0);
}

/**
 * Drop the titles no longer in the folder that no admin has decided (an AI answer is cheap to get
 * again): typically the names a file had before the AI named it. Admin decisions stay, for when
 * the title comes back. Nothing is dropped when no title is present (a lost mount).
 */
export async function pruneTitles(db: Db, present: string[]): Promise<number> {
	if (present.length === 0) return 0;
	const [result] = await db
		.delete(magazineTitles)
		.where(
			and(
				notInArray(magazineTitles.slug, present),
				or(isNull(magazineTitles.source), ne(magazineTitles.source, 'admin'))
			)
		);
	return result.affectedRows;
}
