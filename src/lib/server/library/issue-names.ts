/**
 * Magazine names and issue dates told by the AI, per file, applied over the filename parser.
 * Pure (an in-memory map filled from `magazine_files` by magazines/index.ts), so it is testable.
 *
 * The order for each magazine file:
 * - the AI has answered for this version of the file: its title (else the parsed masthead) and
 *   its date (else the month of the file's mtime, never the parser: the AI saw the same name);
 * - no answer (AI off, not asked yet, or failed): the parsed masthead and the date in the name
 *   (its original name when the source keeps one), else the month of the file's mtime.
 */
import { isoFromLocalDate } from '#lib/format/date.ts';
import type { EditionPeriod } from '#lib/types.ts';
import { parseEditionName } from './parse.ts';
import type { ScannedEdition } from './scan.ts';
import { slugify } from './text.ts';

export interface IssueName {
	size: number;
	/** Whole milliseconds (`fileVersion`): the column is a BIGINT, file mtimes have fractions. */
	mtimeMs: number;
	/** False: the last attempt failed (the parser stands in until it is asked again). */
	answered: boolean;
	/** The file's name at its source, parsed instead of its own name when the AI has no answer. */
	originalName?: string | null;
	title: string | null;
	/** ISO `YYYY-MM-DD` (the 1st for a monthly). */
	date: string | null;
	period: EditionPeriod | null;
}

export interface IssueNames {
	/** Replace every entry (a fresh read of `magazine_files`). */
	replace(entries: Iterable<[string, IssueName]>): void;
	/** The entry for this version of the file (same size and mtime), if any. */
	get(file: string, size: number, mtimeMs: number): IssueName | undefined;
}

/** The version of a file the AI is asked about: its size and its mtime in whole milliseconds. */
export const fileVersion = (size: number, mtimeMs: number) => ({
	size,
	mtimeMs: Math.floor(mtimeMs)
});

export function createIssueNames(): IssueNames {
	let map = new Map<string, IssueName>();
	return {
		replace(entries) {
			map = new Map(entries);
		},
		get(file, size, mtimeMs) {
			const hit = map.get(file);
			return hit && hit.size === size && hit.mtimeMs === Math.floor(mtimeMs) ? hit : undefined;
		}
	};
}

/** The magazine as the AI named it, or as the parser did; dated as described above. */
export function nameMagazine(file: ScannedEdition, named: IssueName | undefined): ScannedEdition {
	// a file named by IDs (telegram-download): the parser reads its original name instead
	const e = named?.originalName
		? { ...file, ...parseEditionName(named.originalName, new Date(file.mtimeMs)), copy: file.copy }
		: file;
	const answer = named?.answered ? named : undefined;
	const masthead = answer?.title ?? e.masthead;
	const slug = answer?.title ? slugify(answer.title) || e.slug : e.slug;
	if (answer?.date && answer.period) {
		return {
			...e,
			masthead,
			slug,
			date: answer.date,
			period: answer.period,
			dateSource: 'filename'
		};
	}
	if (!answer && e.dateSource === 'filename') return e;
	// no real date: the month the file arrived (its mtime)
	const month = `${isoFromLocalDate(new Date(e.mtimeMs)).slice(0, 7)}-01`;
	return { ...e, masthead, slug, date: month, period: 'month', dateSource: 'mtime' };
}
