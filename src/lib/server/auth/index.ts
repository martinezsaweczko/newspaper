import type { CurrentUser } from '../../types.ts';
import { config, DEV_USER, sessionSecret } from '../config.ts';
import { getDbHandle, type Db } from '../db/index.ts';
import type { UserRow } from '../db/schema.ts';
import { findUserById } from './accounts.ts';
import { resolveUser } from './current.ts';
import { createOidcClient, type OidcClient } from './oidc.ts';
import { createRevocations, listRevoked, saveRevoked } from './revoked.ts';
import { sessionId, verifyAnySession } from './session.ts';
import { createLoginThrottle } from './throttle.ts';
import { createUserCache } from './user-cache.ts';
import { createUserDirectory } from './users.ts';

/** Process-wide auth state for the server routes. */
export const users = createUserDirectory(config.dataDir);
/** Per IP+username 5, per username 10, per IP 50 failures in 15 minutes (see throttle.ts). */
export const loginThrottle = createLoginThrottle({
	perPair: 5,
	perUser: 10,
	perIp: 50,
	windowMs: 15 * 60 * 1000
});

/** The app's database (pool created on first use; migrated by the init hook). */
export const db = (): Db => getDbHandle(config.databaseUrl).db;

/** Google users by id, 5 s; admin actions invalidate their entry. */
export const userCache = createUserCache<UserRow>({ load: (id) => findUserById(db(), id) });

/** Sessions ended by signing out (see revoked.ts). */
const revocations = createRevocations({
	load: () => listRevoked(db()),
	save: (session) => saveRevoked(db(), session)
});

/** Sign out: the session behind this cookie stops working everywhere, other devices keep theirs. */
export async function endSession(token: string | undefined): Promise<void> {
	const session = verifyAnySession(token, sessionSecret());
	if (!token || !session) return;
	await revocations.revoke({ id: sessionId(token), expiresAt: new Date(session.exp * 1000) });
}

const google: OidcClient | null = config.google ? createOidcClient(config.google) : null;
/** The Google OIDC client, or null when Google sign-in is not configured. */
export const googleClient = () => google;

/**
 * The signed-in user behind a session cookie (see `resolveUser`), or the dev bypass user when
 * AUTH_DISABLED is on. The hook calls it per request; long-lived streams call it again to notice
 * a block, a role change or a sign-out.
 */
export async function sessionUser(token: string | undefined): Promise<CurrentUser | null> {
	const user = await resolveUser(token, {
		secret: sessionSecret(),
		localUsers: users,
		loadUser: (id) => userCache.get(id),
		isRevoked: (id) => revocations.has(id)
	});
	return user ?? (config.authDisabled ? DEV_USER : null);
}
