/**
 * The AI's adult verdicts: which issues to ask about, and what they make of their title. Pure
 * decisions over rows already read; the title sync asks the AI and stores the answers.
 */
import type { Edition } from '#lib/types.ts';
import type { MagazineFileRow, MagazineTitleRow } from '../db/schema.ts';
import { coveredByAdmin, currentRow, issueRef } from './access.ts';
import { AI_RETRY_MS, type Verdict } from './titles.ts';

type Files = Map<string, MagazineFileRow>;
type Titles = Map<string, MagazineTitleRow>;

const newestFirst = (a: Edition, b: Edition) =>
	b.date.localeCompare(a.date) || b.mtimeMs - a.mtimeMs;

function bySlug(issues: Edition[]): Map<string, Edition[]> {
	const out = new Map<string, Edition[]>();
	for (const e of [...issues].sort(newestFirst)) {
		const list = out.get(e.slug);
		if (list) list.push(e);
		else out.set(e.slug, [e]);
	}
	return out;
}

/**
 * The issues to ask the AI about, at most `limit`: named, without a verdict for this version of
 * the file, and not failed within AI_RETRY_MS. Every title's newest issue first, then every
 * second newest, so the rack fills before the back issues. Issues an admin's decision already
 * settles are left out.
 */
export function issuesForAi(
	issues: Edition[],
	files: Files,
	titles: Titles,
	limit: number,
	now: Date
): { issue: Edition; row: MagazineFileRow }[] {
	const due: { issue: Edition; row: MagazineFileRow; rank: number }[] = [];
	for (const list of bySlug(issues).values()) {
		list.forEach((issue, rank) => {
			const row = currentRow(files, issueRef(issue));
			if (!row || row.adult !== null) return;
			if (row.adultCheckedAt && row.adultCheckedAt.getTime() >= now.getTime() - AI_RETRY_MS) return;
			const title = titles.get(issue.slug);
			if (title?.source === 'admin' && (title.adult || coveredByAdmin(title, row))) return;
			due.push({ issue, row, rank });
		});
	}
	return due
		.sort((a, b) => a.rank - b.rank || newestFirst(a.issue, b.issue))
		.slice(0, limit)
		.map(({ issue, row }) => ({ issue, row }));
}

export type TitleOutcome =
	{ slug: string; verdict: Verdict; at: Date } | { slug: string; error: string; at: Date };

/**
 * What the issues' verdicts make of each title: adult when any issue is, for everyone when some
 * were checked and none is. Titles an admin decided, and those with nothing new, are left out. A
 * title already flagged adult stays so until all its issues have been checked.
 */
export function titleOutcomes(issues: Edition[], files: Files, titles: Titles): TitleOutcome[] {
	const out: TitleOutcome[] = [];
	for (const [slug, list] of bySlug(issues)) {
		const title = titles.get(slug);
		if (!title || title.source === 'admin') continue;
		const rows = list.map((e) => currentRow(files, issueRef(e)));
		const checked = rows.filter((r) => r !== undefined && r.adult !== null) as MagazineFileRow[];
		const adult = checked
			.filter((r) => r.adult)
			.sort((a, b) => (b.adultConfidence ?? 0) - (a.adultConfidence ?? 0));
		const decider = adult[0] ?? checked[0];
		if (!decider) {
			const failed = rows.find((r) => r?.adultError);
			if (failed && title.adult === null && title.aiError !== failed.adultError) {
				out.push({ slug, error: failed.adultError!, at: failed.adultCheckedAt! });
			}
			continue;
		}
		if (title.adult && !decider.adult && checked.length < rows.length) continue;
		const same =
			title.source === 'ai' &&
			title.adult === decider.adult &&
			title.aiConfidence === decider.adultConfidence &&
			title.aiReason === decider.adultReason;
		if (same) continue;
		out.push({
			slug,
			verdict: {
				adult: decider.adult!,
				confidence: decider.adultConfidence ?? 0,
				reason: decider.adultReason ?? ''
			},
			at: decider.adultCheckedAt!
		});
	}
	return out;
}
