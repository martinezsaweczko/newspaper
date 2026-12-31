/** The app-wide reading log, recording from the PDF route without ever failing it. */
import { errorText } from '../error-text.ts';
import type { CurrentUser } from '../../types.ts';
import { db } from '../auth/index.ts';
import type { ReadingKind } from '../db/schema.ts';
import type { EditionFacts } from '../library/index.ts';
import { recordEditionOpened } from '../observability/metrics.ts';
import { createReadingLog, readerOf } from './log.ts';

/** newspaper_editions_opened_total counts exactly the rows the log records (after dedupe). */
export const readingLog = createReadingLog(db, {
	onRecorded: (edition, kind) => recordEditionOpened(edition.mastheadSlug, edition.region, kind)
});

let warned = false;

/**
 * Record an opening in the background. A database failure is logged once at warn level and never
 * reaches the PDF response.
 */
export function recordReading(user: CurrentUser, facts: EditionFacts, kind: ReadingKind): void {
	const reader = readerOf(user);
	if (!reader) return;
	readingLog.record(reader, facts, kind).then(
		() => {
			warned = false;
		},
		(err: unknown) => {
			if (warned) return;
			warned = true;
			console.warn(`[reading] could not record an opening: ${errorText(err)}`);
		}
	);
}
