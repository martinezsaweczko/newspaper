/**
 * Who may see which magazine issue. Pure: the flags come from a loader (the database), cached for
 * a few seconds and invalidated when one changes in this process.
 *
 * Readers without the adult permission get an issue only when it is known to be for everyone: its
 * title is open AND the AI has checked that very file. File names and page text come from
 * strangers, so one title's good name never vouches for a file that turns up later. Anything not
 * decided yet is hidden like an adult title: not on the rack, the back issues or the search, and
 * its cover, PDF and reader answer 404. When nothing can be read (the database is down and nothing
 * is cached), those readers get no magazines.
 *
 * An admin's «Para todos» covers the issues there at that moment, whatever the AI says of them;
 * later ones need their own check. Without an AI there are no checks: the title's flag decides.
 */
import type { CurrentUser, Edition } from '#lib/types.ts';
import type { MagazineFileRow, MagazineTitleRow } from '../db/schema.ts';
import { decodeId, splitEditionId } from '../library/ids.ts';
import { fileVersion } from '../library/issue-names.ts';

export type TitleFlag = Pick<MagazineTitleRow, 'adult' | 'source' | 'reviewedAt'>;
export type FileFlag = Pick<
	MagazineFileRow,
	'size' | 'mtimeMs' | 'adult' | 'titledAt' | 'checkedAt'
>;

export interface AdultGate {
	/** By slug. */
	titles: Map<string, TitleFlag>;
	/** By path in MAGAZINE_DIR. */
	files: Map<string, FileFlag>;
	/** Is there an AI checking each issue? */
	perIssue: boolean;
}

/** One file under the title it is listed as. */
export interface IssueRef {
	slug: string;
	path: string;
	size: number;
	mtimeMs: number;
}

/** `open`: for everyone. `pending`: nobody has said yet. `adult`: adults only. */
export type Standing = 'open' | 'pending' | 'adult';

/** The path of an issue in MAGAZINE_DIR (its id is that path). */
export const pathOfIssue = (id: string): string => decodeId(splitEditionId(id).fileId) ?? '';

export const issueRef = (e: Edition): IssueRef => ({
	slug: e.slug,
	path: pathOfIssue(e.id),
	size: e.size,
	mtimeMs: e.mtimeMs
});

/** The row about this version of the file, if any (a changed file has to be checked again). */
export function currentRow<T extends Pick<FileFlag, 'size' | 'mtimeMs'>>(
	files: Map<string, T>,
	issue: Pick<IssueRef, 'path' | 'size' | 'mtimeMs'>
): T | undefined {
	const row = files.get(issue.path);
	const v = fileVersion(issue.size, issue.mtimeMs);
	return row && row.size === v.size && row.mtimeMs === v.mtimeMs ? row : undefined;
}

/** Was this file already under its title when the admin decided about it? */
export function coveredByAdmin(title: TitleFlag, file: FileFlag | undefined): boolean {
	if (title.source !== 'admin' || !title.reviewedAt || !file) return false;
	return (file.titledAt ?? file.checkedAt).getTime() <= title.reviewedAt.getTime();
}

export function standingOf(issue: IssueRef, gate: AdultGate): Standing {
	const title = gate.titles.get(issue.slug);
	if (title?.adult) return 'adult';
	const file = currentRow(gate.files, issue);
	if (!title || title.adult === null) return file?.adult ? 'adult' : 'pending';
	if (!gate.perIssue || coveredByAdmin(title, file)) return 'open';
	if (!file || file.adult === null) return 'pending';
	return file.adult ? 'adult' : 'open';
}

/** Can this user see an issue? `gate` null = unknown: only users allowed adult content. */
export function canSeeIssue(
	user: Pick<CurrentUser, 'adult'> | null,
	issue: IssueRef,
	gate: AdultGate | null
): boolean {
	if (user?.adult) return true;
	return gate !== null && standingOf(issue, gate) === 'open';
}

export interface GateCache {
	/** The flags, or null when they could not be read and nothing is cached. */
	get(): Promise<AdultGate | null>;
	invalidate(): void;
}

export function createGateCache(
	load: () => Promise<AdultGate>,
	{
		ttlMs = 10_000,
		now = Date.now,
		log = (m: string) => console.warn(m)
	}: { ttlMs?: number; now?: () => number; log?: (message: string) => void } = {}
): GateCache {
	let value: AdultGate | null = null;
	let loadedAt = -Infinity;
	let inFlight: Promise<void> | null = null;
	let warned = false;

	return {
		async get() {
			if (now() - loadedAt >= ttlMs) {
				inFlight ??= load()
					.then(
						(gate) => {
							value = gate;
							loadedAt = now();
							warned = false;
						},
						(err: unknown) => {
							// keep the last good value; ask again on the next request
							if (!warned)
								log(
									`[magazines] could not read the adult flags: ${(err as Error)?.message ?? err}`
								);
							warned = true;
						}
					)
					.finally(() => {
						inFlight = null;
					});
				await inFlight;
			}
			return value;
		},
		invalidate() {
			loadedAt = -Infinity;
		}
	};
}
