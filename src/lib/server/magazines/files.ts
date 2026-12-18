/**
 * What the AI made of each magazine file (`magazine_files`): its title and issue date, for the
 * version of the file it was asked about. Pure over a Drizzle handle; the title sync writes it and
 * the library reads it through `issueNames` (library/issue-names.ts).
 */
import { notInArray } from 'drizzle-orm';
import type { Db } from '../db/index.ts';
import { magazineFiles, type MagazineFileRow } from '../db/schema.ts';
import type { IssueName } from '../library/issue-names.ts';
import type { IssueAnswer } from './naming.ts';
import { AI_RETRY_MS } from './titles.ts';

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

async function upsert(db: Db, values: typeof magazineFiles.$inferInsert): Promise<void> {
	const set = { ...values } as Partial<typeof values>;
	delete set.path; // the key stays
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

/** Forget the files no longer in the folder (none when the folder looks empty: a lost mount). */
export async function forgetMissingFiles(db: Db, present: string[]): Promise<number> {
	if (present.length === 0) return 0;
	const [result] = await db.delete(magazineFiles).where(notInArray(magazineFiles.path, present));
	return result.affectedRows;
}
