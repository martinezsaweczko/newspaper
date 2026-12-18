/**
 * The original file names of the magazines, from telegram-download's database (read-only).
 * telegram-download stores each file as `<channel_id>/<message_id>-<document_id>.<ext>`, built
 * from IDs, and keeps the name the file had on Telegram only in `documents.original_file_name`.
 * The AI reads that name instead of the IDs.
 *
 * Needs a MySQL user with SELECT on five columns of `documents` only (see README). Lookups go by
 * the table's unique key (channel_id, message_id, document_id) and are checked against
 * `stored_path`, so a row can only ever name the file it stored.
 */
import { createPool, type Pool, type RowDataPacket } from 'mysql2/promise';

/** Longest original name kept (`magazine_files.original_name`). */
export const MAX_ORIGINAL_NAME = 300;
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u001f\u007f]+/g;
/** Files per query. */
const CHUNK = 200;

export interface StoredKey {
	channelId: string;
	messageId: string;
	documentId: string;
}

/**
 * The IDs in a telegram-download path, or null for any other path. Kept as strings: they are
 * BIGINTs, past what a JS number holds exactly.
 */
export function parseStoredPath(path: string): StoredKey | null {
	const m = /^(-?\d{1,20})\/(\d{1,20})-(-?\d{1,20})\.[A-Za-z0-9]{1,10}$/.exec(path);
	return m ? { channelId: m[1], messageId: m[2], documentId: m[3] } : null;
}

/** An original name fit for the prompt and the parser: one line, trimmed, clipped. */
export function cleanOriginalName(name: unknown): string | null {
	if (typeof name !== 'string') return null;
	const flat = name.replace(CONTROL, ' ').replace(/\s+/g, ' ').trim();
	if (!/[\p{L}\p{N}]/u.test(flat)) return null;
	return flat.length > MAX_ORIGINAL_NAME ? flat.slice(0, MAX_ORIGINAL_NAME) : flat;
}

export type OriginalNames = (paths: string[]) => Promise<Map<string, string>>;

/** A lookup over a pool (the tests pass their own). Failures reject: the caller retries later. */
export function originalNamesFrom(pool: Pick<Pool, 'query'>): OriginalNames {
	return async (paths) => {
		const found = new Map<string, string>();
		const keyed = paths.flatMap((path) => {
			const key = parseStoredPath(path);
			return key ? [{ path, key }] : [];
		});
		for (let i = 0; i < keyed.length; i += CHUNK) {
			const chunk = keyed.slice(i, i + CHUNK);
			const [rows] = await pool.query<RowDataPacket[]>(
				`SELECT stored_path, original_file_name FROM documents
				 WHERE (channel_id, message_id, document_id) IN (${chunk.map(() => '(?, ?, ?)').join(', ')})`,
				chunk.flatMap(({ key }) => [key.channelId, key.messageId, key.documentId])
			);
			const wanted = new Set(chunk.map((c) => c.path));
			for (const row of rows) {
				const path = typeof row.stored_path === 'string' ? row.stored_path : null;
				const name = cleanOriginalName(row.original_file_name);
				if (path && name && wanted.has(path)) found.set(path, name);
			}
		}
		return found;
	};
}

/** The lookup over its own small pool to MAGAZINE_NAMES_DATABASE_URL. */
export function createOriginalNames(url: string): OriginalNames {
	let pool: Pool | null = null;
	return (paths) => {
		pool ??= createPool({ uri: url, connectionLimit: 2, connectTimeout: 5000 });
		return originalNamesFrom(pool)(paths);
	};
}
