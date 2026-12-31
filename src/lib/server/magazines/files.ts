/**
 * What the AI made of each magazine file (`magazine_files`): its title and issue date, for the
 * version of the file it was asked about. Pure over a Drizzle handle; the title sync writes it and
 * the library reads it through `issueNames` (library/issue-names.ts).
 */
import { and, eq, notInArray } from 'drizzle-orm';
import type { Db } from '../db/index.ts';
import { magazineFiles, type MagazineFileRow } from '../db/schema.ts';
import type { IssueName } from '../library/issue-names.ts';
import type { IssueAnswer } from './naming.ts';
import { AI_RETRY_MS, type Verdict } from './titles.ts';

/** Longest path the table keeps (its primary key); deeper files keep the parser's name. */
export const MAX_PATH_LENGTH = 512;

/** One file as it is now: its path in MAGAZINE_DIR and its version. */
export interface FileVersion {
	path: string;
	size: number;
	/** Whole milliseconds. */
	mtimeMs: number;
	/** The name the file had at its source (telegram-download), when known. */
	originalName?: string | null;
}

const clip = (text: string, max: number) =>
	text.length > max ? text.slice(0, max - 1) + '…' : text;

export async function listMagazineFiles(db: Db): Promise<MagazineFileRow[]> {
	return db.select().from(magazineFiles);
}

/** A row as the library's in-memory entry. */
export function toIssueName(row: MagazineFileRow): IssueName {
	return {
		size: row.size,
		mtimeMs: row.mtimeMs,
		answered: row.aiError === null,
		originalName: row.originalName,
		title: row.title,
		date: row.issueDate,
		period: row.period
	};
}

/**
 * Should the AI be asked about this file? Never asked, asked about another version of it, or the
 * last attempt failed more than AI_RETRY_MS ago.
 */
export function needsNaming(
	file: FileVersion,
	row: MagazineFileRow | undefined,
	now: Date
): boolean {
	if (file.path.length > MAX_PATH_LENGTH) return false;
	if (!row || row.size !== file.size || row.mtimeMs !== file.mtimeMs) return true;
	return row.aiError !== null && row.checkedAt.getTime() < now.getTime() - AI_RETRY_MS;
}

/**
 * Write what the naming said. The adult verdict and `titledAt` belong to this version of the file
 * under this title: they stay while both do, and start over when either changes.
 */
async function upsert(
	db: Db,
	naming: typeof magazineFiles.$inferInsert & { title: string | null }
): Promise<void> {
	const [prev] = await db.select().from(magazineFiles).where(eq(magazineFiles.path, naming.path));
	const same =
		prev !== undefined &&
		prev.size === naming.size &&
		prev.mtimeMs === naming.mtimeMs &&
		prev.title === naming.title;
	const values: typeof magazineFiles.$inferInsert = {
		...naming,
		titledAt: same ? (prev.titledAt ?? prev.checkedAt) : naming.checkedAt,
		adult: same ? prev.adult : null,
		adultConfidence: same ? prev.adultConfidence : null,
		adultReason: same ? prev.adultReason : null,
		adultError: same ? prev.adultError : null,
		adultCheckedAt: same ? prev.adultCheckedAt : null
	};
	const set = { ...values };
	delete (set as Partial<typeof set>).path; // the key stays
	await db.insert(magazineFiles).values(values).onDuplicateKeyUpdate({ set });
}

export async function recordIssueAnswer(
	db: Db,
	file: FileVersion,
	answer: IssueAnswer,
	now = new Date()
): Promise<void> {
	await upsert(db, {
		...file,
		originalName: file.originalName ?? null,
		title: clip(answer.title, 160),
		issueDate: answer.date,
		period: answer.period,
		aiError: null,
		checkedAt: now
	});
}

/** The AI could not answer: the parser names the file meanwhile; asked again after a while. */
export async function recordNamingFailure(
	db: Db,
	file: FileVersion,
	message: string,
	now = new Date()
): Promise<void> {
	await upsert(db, {
		...file,
		originalName: file.originalName ?? null,
		title: null,
		issueDate: null,
		period: null,
		aiError: clip(message, 300),
		checkedAt: now
	});
}

const sameVersion = (file: FileVersion) =>
	and(
		eq(magazineFiles.path, file.path),
		eq(magazineFiles.size, file.size),
		eq(magazineFiles.mtimeMs, file.mtimeMs)
	);

/** The AI's verdict on one file (a file that changed meanwhile keeps waiting for its own). */
export async function recordFileVerdict(
	db: Db,
	file: FileVersion,
	verdict: Verdict,
	now = new Date()
): Promise<void> {
	await db
		.update(magazineFiles)
		.set({
			adult: verdict.adult,
			adultConfidence: Math.round(Math.min(100, Math.max(0, verdict.confidence))),
			adultReason: clip(verdict.reason, 500),
			adultError: null,
			adultCheckedAt: now
		})
		.where(sameVersion(file));
}

/** The AI could not say: the file stays unchecked (hidden), asked again after a while. */
export async function recordFileVerdictFailure(
	db: Db,
	file: FileVersion,
	message: string,
	now = new Date()
): Promise<void> {
	await db
		.update(magazineFiles)
		.set({ adultError: clip(message, 300), adultCheckedAt: now })
		.where(sameVersion(file));
}

/** Forget the files no longer in the folder (none when the folder looks empty: a lost mount). */
export async function forgetMissingFiles(db: Db, present: string[]): Promise<number> {
	if (present.length === 0) return 0;
	const [result] = await db.delete(magazineFiles).where(notInArray(magazineFiles.path, present));
	return result.affectedRows;
}
