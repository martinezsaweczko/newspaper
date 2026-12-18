/** Shapes shared between server loaders and the UI. */

/** Which shared folder an edition comes from: NEWSPAPER_DIR or MAGAZINE_DIR. */
export type Collection = 'newspaper' | 'magazine';

/** What an edition's date names: a day, or a whole month (a monthly, dated the 1st). */
export type EditionPeriod = 'day' | 'month';

export interface Edition {
	/** base64url of the file's path inside its folder; magazines prefixed `m.` (library/ids.ts). */
	id: string;
	collection: Collection;
	masthead: string;
	slug: string;
	/** ISO `YYYY-MM-DD`. */
	date: string;
	dateSource: 'filename' | 'mtime';
	period: EditionPeriod;
	/** The region of a newspaper (regions.json); `Revistas` for every magazine. */
	region: string;
	size: number;
	mtimeMs: number;
}

export interface RegionGroup {
	region: string;
	editions: Edition[];
}

/** The signed-in person, as the hook puts it in `locals.user` and the layout hands to the UI. */
export interface CurrentUser {
	/** `users.id` for Google accounts; null for a local (users.json) admin. */
	id: number | null;
	kind: 'google' | 'local';
	email: string | null;
	name: string;
	role: 'user' | 'admin';
	status: 'pending' | 'approved' | 'blocked';
	/** May see magazines flagged as adult: admins always, readers when an admin allowed it. */
	adult: boolean;
}
