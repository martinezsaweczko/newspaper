import { errorText } from '#lib/server/error-text.ts';
import { endSession } from '#lib/server/auth/index.ts';
import { SESSION_COOKIE } from '#lib/server/auth/session.ts';
import { config } from '#lib/server/config.ts';
import { redirect } from '@sveltejs/kit';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ cookies }) => {
	try {
		await endSession(cookies.get(SESSION_COOKIE));
	} catch (err) {
		// This process refuses the session already; only a restart would forget it. Sign out anyway.
		console.warn(`[auth] could not store a sign-out: ${errorText(err)}`);
	}
	// `secure` must match how the cookie was set, or plain-http browsers ignore the deletion
	cookies.delete(SESSION_COOKIE, {
		path: '/',
		httpOnly: true,
		sameSite: 'lax',
		secure: config.cookieSecure
	});
	redirect(303, '/login');
};
