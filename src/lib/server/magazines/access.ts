/**
 * Who may see which magazine. Pure: the slugs flagged adult come from a loader (the database),
 * cached for a few seconds and invalidated when a flag changes in this process.
 *
 * Readers without the adult permission never get a flagged title: not on the rack, not in the
 * back issues or the search, and its cover, PDF and reader answer 404. Unclassified titles are
 * shown (the operator's choice). When the flags cannot be read at all (the database is down and
 * nothing is cached), those readers get no magazines rather than possibly the wrong ones.
 */
import type { CurrentUser } from '#lib/types.ts';

export interface AdultFlags {
	/** The adult slugs, or null when they could not be read and nothing is cached. */
	get(): Promise<Set<string> | null>;
	invalidate(): void;
}

export function createAdultFlags(
	load: () => Promise<Set<string>>,
	{
		ttlMs = 10_000,
		now = Date.now,
		log = (m: string) => console.warn(m)
	}: { ttlMs?: number; now?: () => number; log?: (message: string) => void } = {}
): AdultFlags {
	let value: Set<string> | null = null;
	let loadedAt = -Infinity;
	let inFlight: Promise<void> | null = null;
	let warned = false;

	return {
		async get() {
			if (now() - loadedAt >= ttlMs) {
				inFlight ??= load()
					.then(
						(slugs) => {
							value = slugs;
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

/** Can this user see a title? `flags` null = unknown: only users allowed adult content. */
export function canSeeTitle(
	user: Pick<CurrentUser, 'adult'> | null,
	slug: string,
	flags: Set<string> | null
): boolean {
	if (user?.adult) return true;
	return flags !== null && !flags.has(slug);
}
