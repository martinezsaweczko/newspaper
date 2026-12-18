import { magazinesEnabled } from '#lib/server/library/index.ts';
import { magazinesFor } from '#lib/server/magazines/index.ts';
import { titleIssues } from '#lib/server/magazines/rack.ts';
import { error } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';

/** Every issue of one magazine, newest first (404 for a title this reader may not see). */
export const load: PageServerLoad = async ({ params, locals }) => {
	if (!magazinesEnabled) error(404, 'Este quiosco no tiene revistas');
	const issues = titleIssues(await magazinesFor(locals.user), params.slug);
	if (issues.length === 0) error(404, 'No hay números de esta revista');
	return { issues, masthead: issues[0].masthead };
};
