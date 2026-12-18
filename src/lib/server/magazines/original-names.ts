/**
 * The original file names of magazines, from their sidecars. telegram-download stores each file
 * by ID (`<channel_id>/<message_id>-<document_id>.pdf`) and writes next to it
 * `<file>.meta.json`, `{"version":1,"original_file_name":"…"}`: the name the file had on
 * Telegram. The AI reads that name instead of the IDs. The sidecar is written before its file
 * appears and deleted with it; its name is untrusted text.
 */
import { constants } from 'node:fs';
import { lstat, open } from 'node:fs/promises';

/** Ends the name of a file's sidecar. */
export const SIDECAR_SUFFIX = '.meta.json';
/** Longest original name kept (`magazine_files.original_name`). */
export const MAX_ORIGINAL_NAME = 300;
/** Larger sidecars are not read. */
const MAX_SIDECAR_BYTES = 16 * 1024;
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u001f\u007f]+/g;

/** An original name fit for the prompt and the parser: one line, trimmed, clipped. */
export function cleanOriginalName(name: unknown): string | null {
	if (typeof name !== 'string') return null;
	const flat = name.replace(CONTROL, ' ').replace(/\s+/g, ' ').trim();
	if (!/[\p{L}\p{N}]/u.test(flat)) return null;
	return flat.length > MAX_ORIGINAL_NAME ? flat.slice(0, MAX_ORIGINAL_NAME) : flat;
}

export type OriginalName = (file: string) => Promise<string | null>;

/**
 * The original name in the sidecar of a file (absolute path), or null: no sidecar, not a
 * regular file (a symlink is never followed), too large, unreadable or not the expected JSON.
 */
export async function readOriginalName(file: string): Promise<string | null> {
	const path = file + SIDECAR_SUFFIX;
	try {
		const stat = await lstat(path);
		if (!stat.isFile() || stat.size > MAX_SIDECAR_BYTES) return null;
		const handle = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW);
		let text: string;
		try {
			text = await handle.readFile({ encoding: 'utf8' });
		} finally {
			await handle.close();
		}
		if (text.length > MAX_SIDECAR_BYTES) return null; // grew since the lstat
		const data: unknown = JSON.parse(text);
		if (!data || typeof data !== 'object') return null;
		return cleanOriginalName((data as Record<string, unknown>).original_file_name);
	} catch {
		return null;
	}
}
