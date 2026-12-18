import { editionFor } from '#lib/server/magazines/index.ts';
import { error } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';

/** The in-app reader: the edition's masthead and date; the PDF itself loads from `/pdf/[id]`. */
export const load: PageServerLoad = async ({ params, locals }) => {
	const found = await editionFor(locals.user, params.id);
	if (!found) error(404, 'No hay ninguna edición con esa dirección');
	const { facts } = found;
	return {
		id: params.id,
		collection: facts.collection,
		masthead: facts.masthead,
		slug: facts.mastheadSlug,
		region: facts.region,
		date: facts.date,
		period: facts.period
	};
};
