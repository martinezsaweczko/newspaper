/**
 * The magazine rack: each title's newest issue, newest first. Pure over the editions of
 * MAGAZINE_DIR (already filtered by who may see what).
 */
import type { Edition } from '#lib/types.ts';
import { normalise } from '../library/text.ts';

/** An issue that reached the folder within this many days is marked new. */
export const NEW_FOR_DAYS = 7;
const DAY_MS = 86_400_000;

export interface RackItem {
	/** The newest issue of the title. */
	latest: Edition;
	/** How many issues of the title there are. */
	issues: number;
	/**
	 * The newest issue reached the folder within NEW_FOR_DAYS (file mtime). Never set when every
	 * title is that new: the mark would be on all of them.
	 */
	fresh: boolean;
}

export interface Rack {
	items: RackItem[];
	/** Titles before the search. */
	titles: number;
	q: string;
}

/** Newer issue first: the later date, then the file written last. */
const newer = (a: Edition, b: Edition) => b.date.localeCompare(a.date) || b.mtimeMs - a.mtimeMs;

/** The newest issue of every title, with its issue count. */
export function latestBySlug(
	editions: Edition[]
): Map<string, { latest: Edition; issues: number }> {
	const out = new Map<string, { latest: Edition; issues: number }>();
	for (const e of editions) {
		const prev = out.get(e.slug);
		if (!prev) out.set(e.slug, { latest: e, issues: 1 });
		else {
			prev.issues += 1;
			if (newer(e, prev.latest) < 0) prev.latest = e;
		}
	}
	return out;
}

export function buildRack(editions: Edition[], query: { q?: string | null; nowMs: number }): Rack {
	const all = [...latestBySlug(editions).values()];
	const q = (query.q ?? '').trim().slice(0, 80);
	const needle = normalise(q);
	const isFresh = (e: Edition) => query.nowMs - e.mtimeMs < NEW_FOR_DAYS * DAY_MS;
	// a mark on every title says nothing (a first fill of the folder): then none is marked
	const marks = !all.every(({ latest }) => isFresh(latest));
	const items = all
		.filter(({ latest }) => !needle || normalise(latest.masthead).includes(needle))
		.sort(
			(a, b) =>
				newer(a.latest, b.latest) || a.latest.masthead.localeCompare(b.latest.masthead, 'en')
		)
		.map(({ latest, issues }) => ({
			latest,
			issues,
			fresh: marks && isFresh(latest)
		}));
	return { items, titles: all.length, q };
}

/** Every issue of one title, newest first. */
export function titleIssues(editions: Edition[], slug: string): Edition[] {
	return editions.filter((e) => e.slug === slug).sort(newer);
}
