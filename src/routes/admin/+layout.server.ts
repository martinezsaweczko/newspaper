import { db } from '#lib/server/auth/index.ts';
import { magazinesEnabled } from '#lib/server/library/index.ts';
import { titlesUnclassified } from '#lib/server/magazines/titles.ts';
import { pendingUsers } from '#lib/server/reading/views.ts';
import { error } from '@sveltejs/kit';
import type { LayoutServerLoad } from './$types';

/** The hook already turns non-admins away from /admin/**; this is the second lock. */
export const load: LayoutServerLoad = async ({ locals }) => {
	if (locals.user?.role !== 'admin' || locals.user.status !== 'approved') {
		error(403, 'Esta sección es solo para administradores.');
	}
	const [pending, unclassified] = await Promise.all([
		pendingUsers(db()),
		magazinesEnabled ? titlesUnclassified(db()) : 0
	]);
	return { pending, unclassified, magazines: magazinesEnabled };
};
