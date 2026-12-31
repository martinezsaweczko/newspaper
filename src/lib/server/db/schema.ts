/**
 * Database schema (MySQL 8.4, Drizzle). Change it here, then `npm run db:generate` writes the
 * migration into /drizzle; the server applies pending migrations at start (hooks.server.ts init).
 * Times are DATETIME in UTC: the pool runs with `timezone: 'Z'` and the app always sets them.
 */
import {
	bigint,
	boolean,
	date,
	datetime,
	index,
	int,
	mysqlEnum,
	mysqlTable,
	varchar,
	type AnyMySqlColumn
} from 'drizzle-orm/mysql-core';

export const USER_STATUSES = ['pending', 'approved', 'blocked'] as const;
export const USER_ROLES = ['user', 'admin'] as const;
export type UserStatus = (typeof USER_STATUSES)[number];
export type UserRole = (typeof USER_ROLES)[number];

/** People who sign in with Google. Local admins (users.json) are not in this table. */
export const users = mysqlTable('users', {
	id: int('id').autoincrement().primaryKey(),
	/** Lowercase. */
	email: varchar('email', { length: 254 }).notNull().unique('users_email_uq'),
	/** Google's stable account id (`sub`); null for a row an admin created before the first sign-in. */
	googleSub: varchar('google_sub', { length: 255 }).unique('users_google_sub_uq'),
	name: varchar('name', { length: 200 }).notNull().default(''),
	pictureUrl: varchar('picture_url', { length: 2048 }),
	status: mysqlEnum('status', USER_STATUSES).notNull().default('pending'),
	role: mysqlEnum('role', USER_ROLES).notNull().default('user'),
	/**
	 * May read the magazines flagged as adult (magazine_titles.adult). Set by an admin only; off
	 * for every new account. Admins see every magazine whatever its value.
	 */
	adultAllowed: boolean('adult_allowed').notNull().default(false),
	/** Signed into every session token; bumping it signs the user out everywhere. */
	sessionVersion: int('session_version').notNull().default(1),
	createdAt: datetime('created_at').notNull(),
	approvedAt: datetime('approved_at'),
	/** The approving admin; null when a local (users.json) admin approved or ADMIN_EMAILS did. */
	approvedBy: int('approved_by').references((): AnyMySqlColumn => users.id, {
		onDelete: 'set null'
	}),
	lastLoginAt: datetime('last_login_at')
});

export const COLLECTIONS = ['newspaper', 'magazine'] as const;

export const READING_KINDS = ['open', 'download'] as const;
export type ReadingKind = (typeof READING_KINDS)[number];

/**
 * Who opened which edition, and when. Kept forever (see the privacy notice). The reader is either
 * a Google account (`user_id`) or a local users.json admin (`local_username`): exactly one is set.
 * Enforced by reading/log.ts, not by a CHECK: MySQL forbids CHECKs on a column with ON DELETE
 * CASCADE.
 */
export const readingEvents = mysqlTable(
	'reading_events',
	{
		id: bigint('id', { mode: 'number' }).autoincrement().primaryKey(),
		userId: int('user_id').references(() => users.id, { onDelete: 'cascade' }),
		/** The users.json name of a local admin (they have no users row). */
		localUsername: varchar('local_username', { length: 64 }),
		/** Which shared folder `edition_path` is in: NEWSPAPER_DIR or MAGAZINE_DIR. */
		collection: mysqlEnum('collection', COLLECTIONS).notNull().default('newspaper'),
		/** Relative path of the PDF inside its shared folder (see `collection`). */
		editionPath: varchar('edition_path', { length: 1024 }).notNull(),
		mastheadSlug: varchar('masthead_slug', { length: 160 }).notNull(),
		region: varchar('region', { length: 120 }).notNull(),
		editionDate: date('edition_date', { mode: 'string' }).notNull(),
		kind: mysqlEnum('kind', READING_KINDS).notNull(),
		createdAt: datetime('created_at').notNull()
	},
	(t) => [
		index('reading_events_user_created_idx').on(t.userId, t.createdAt),
		index('reading_events_masthead_created_idx').on(t.mastheadSlug, t.createdAt),
		index('reading_events_created_idx').on(t.createdAt),
		index('reading_events_local_created_idx').on(t.localUsername, t.createdAt)
	]
);

export const MESSAGE_DIRECTIONS = ['in', 'out'] as const;
/** `in`: the reader wrote to the administration; `out`: an admin wrote to the reader. */
export type MessageDirection = (typeof MESSAGE_DIRECTIONS)[number];

/**
 * The chat between a reader and the administration (a shared inbox: every admin sees every
 * conversation). A conversation is identified by its reader, always a Google account; deleting
 * the account deletes it. The admin who wrote an `out` message is `sender_user_id` (a Google
 * admin; null once that account is deleted) or `sender_local_username` (a users.json admin).
 * Deleted after 6 months (chat/retention.ts).
 */
export const messages = mysqlTable(
	'messages',
	{
		id: bigint('id', { mode: 'number' }).autoincrement().primaryKey(),
		readerId: int('reader_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		direction: mysqlEnum('direction', MESSAGE_DIRECTIONS).notNull(),
		senderUserId: int('sender_user_id').references(() => users.id, { onDelete: 'set null' }),
		senderLocalUsername: varchar('sender_local_username', { length: 64 }),
		body: varchar('body', { length: 2000 }).notNull(),
		createdAt: datetime('created_at').notNull(),
		/** When the other side read it: any admin for `in`, the reader for `out`. */
		readAt: datetime('read_at')
	},
	(t) => [
		index('messages_reader_idx').on(t.readerId, t.id),
		index('messages_unread_idx').on(t.direction, t.readAt),
		index('messages_created_idx').on(t.createdAt)
	]
);

export const TITLE_SOURCES = ['ai', 'admin'] as const;
/** Who set `magazine_titles.adult`: the AI classifier, or an admin (final). */
export type TitleSource = (typeof TITLE_SOURCES)[number];

/**
 * One row per magazine title (masthead slug) seen in MAGAZINE_DIR: is it adult content? The flag
 * sums up its issues' verdicts (`magazine_files.adult`: any adult issue makes the title adult).
 * `adult` null = not classified yet, hidden from readers without the adult permission. The AI's
 * answer is kept next to the decision for the admin to review; `source` = 'admin' is final and the
 * AI never overwrites it.
 */
export const magazineTitles = mysqlTable(
	'magazine_titles',
	{
		slug: varchar('slug', { length: 160 }).primaryKey(),
		/** Display name as last seen in the folder. */
		name: varchar('name', { length: 200 }).notNull(),
		adult: boolean('adult'),
		source: mysqlEnum('source', TITLE_SOURCES),
		aiAdult: boolean('ai_adult'),
		/** 0-100. */
		aiConfidence: int('ai_confidence'),
		aiReason: varchar('ai_reason', { length: 500 }),
		/** Why the last AI attempt failed (timeout, HTTP status, unreadable answer); null on success. */
		aiError: varchar('ai_error', { length: 300 }),
		aiCheckedAt: datetime('ai_checked_at'),
		/** The admin who decided: a Google admin (null once deleted) or a users.json admin. */
		reviewedBy: int('reviewed_by').references(() => users.id, { onDelete: 'set null' }),
		reviewedByLocal: varchar('reviewed_by_local', { length: 64 }),
		reviewedAt: datetime('reviewed_at'),
		createdAt: datetime('created_at').notNull()
	},
	(t) => [index('magazine_titles_adult_idx').on(t.adult)]
);

export const ISSUE_PERIODS = ['day', 'month'] as const;

/**
 * What the AI made of one magazine file: the magazine's name and the issue's date, read from the
 * file name and its first page. One row per file (its path in MAGAZINE_DIR), for the version of
 * the file it was asked about (`size`, `mtime_ms`): a changed file is asked again. `title` and
 * `issue_date` null = the AI had no answer (the name parser and the file's month stand in).
 */
export const magazineFiles = mysqlTable('magazine_files', {
	/** `/`-separated path relative to MAGAZINE_DIR. */
	path: varchar('path', { length: 512 }).primaryKey(),
	/** The file's original name, when its source keeps one (telegram-download names files by ID). */
	originalName: varchar('original_name', { length: 300 }),
	size: bigint('size', { mode: 'number' }).notNull(),
	mtimeMs: bigint('mtime_ms', { mode: 'number' }).notNull(),
	title: varchar('title', { length: 160 }),
	/** ISO `YYYY-MM-DD`; the 1st for a monthly (`period` = 'month'). */
	issueDate: varchar('issue_date', { length: 10 }),
	period: mysqlEnum('period', ISSUE_PERIODS),
	/** Why the last attempt failed; null once answered. Retried after AI_RETRY_MS. */
	aiError: varchar('ai_error', { length: 300 }),
	checkedAt: datetime('checked_at').notNull(),
	/** When this version of the file got its current title; null in rows older than the column. */
	titledAt: datetime('titled_at'),
	/** The AI's verdict on this version of the file under this title; null = not checked yet. */
	adult: boolean('adult'),
	/** 0-100. */
	adultConfidence: int('adult_confidence'),
	adultReason: varchar('adult_reason', { length: 500 }),
	/** Why the last check failed; null once answered. Retried after AI_RETRY_MS. */
	adultError: varchar('adult_error', { length: 300 }),
	adultCheckedAt: datetime('adult_checked_at')
});

/**
 * Sessions ended by signing out, until their token expires (auth/revoked.ts). Only a hash and a
 * date: neither whose session it was nor anything that could sign in.
 */
export const revokedSessions = mysqlTable(
	'revoked_sessions',
	{
		/** `sessionId`: SHA-256 (hex) of the token's payload. */
		id: varchar('id', { length: 64 }).primaryKey(),
		expiresAt: datetime('expires_at').notNull()
	},
	(t) => [index('revoked_sessions_expires_idx').on(t.expiresAt)]
);

export type UserRow = typeof users.$inferSelect;
export type MagazineFileRow = typeof magazineFiles.$inferSelect;
export type MagazineTitleRow = typeof magazineTitles.$inferSelect;
export type MessageRow = typeof messages.$inferSelect;
export type ReadingEventRow = typeof readingEvents.$inferSelect;
