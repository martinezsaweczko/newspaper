import { magazinesEnabled } from '#lib/server/library/index.ts';
import type { LayoutServerLoad } from './$types';

export const load: LayoutServerLoad = ({ locals }) => ({
	user: locals.user,
	/** There is a magazine folder: the reader pages show the Periódicos · Revistas switch. */
	magazines: magazinesEnabled
});
