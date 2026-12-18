import { magazinesEnabled } from '#lib/server/library/index.ts';
import { magazinesFor, titleSync } from '#lib/server/magazines/index.ts';
import { buildRack, type RackItem } from '#lib/server/magazines/rack.ts';
import { error } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';

/** The rack: each title's newest cover, grouped under the month of that issue, newest first. */
export const load: PageServerLoad = async ({ url, locals }) => {
	if (!magazinesEnabled) error(404, 'Este quiosco no tiene revistas');
	// a title that just arrived gets recorded (and classified) within seconds
	titleSync.request();
	const rack = buildRack(await magazinesFor(locals.user), {
		q: url.searchParams.get('q'),
		nowMs: Date.now()
	});
	const months: { month: string; items: RackItem[] }[] = [];
	for (const item of rack.items) {
		const month = `${item.latest.date.slice(0, 7)}-01`;
		const last = months.at(-1);
		if (last?.month === month) last.items.push(item);
		else months.push({ month, items: [item] });
	}
	return {
		q: rack.q,
		titles: rack.titles,
		shown: rack.items.length,
		fresh: rack.items.filter((i) => i.fresh).length,
		months
	};
};
