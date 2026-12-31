import { isoFromLocalDateTime } from '#lib/format/date.ts';
import { db } from '#lib/server/auth/index.ts';
import type { MagazineTitleRow } from '#lib/server/db/schema.ts';
import { magazines, magazinesEnabled } from '#lib/server/library/index.ts';
import { currentRow, issueRef, standingOf } from '#lib/server/magazines/access.ts';
import { listMagazineFiles } from '#lib/server/magazines/files.ts';
import { adultGate, aiEnabled, titleSync } from '#lib/server/magazines/index.ts';
import { latestBySlug } from '#lib/server/magazines/rack.ts';
import { listTitles, reviewTitle } from '#lib/server/magazines/titles.ts';
import { error, fail, redirect } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';

/** The tab in the URL (`?vista=`), in Spanish. */
const VIEWS = ['adultos', 'todos', 'sin-clasificar'] as const;
type View = (typeof VIEWS)[number];
const isView = (v: string | null): v is View => VIEWS.includes(v as View);

/** Which tab a title is listed under: where it stands now, whoever classified it (AI or admin). */
const viewOf = (row: MagazineTitleRow): View =>
	row.adult === null ? 'sin-clasificar' : row.adult ? 'adultos' : 'todos';

export const load: PageServerLoad = async ({ url }) => {
	if (!magazinesEnabled) error(404, 'Este quiosco no tiene revistas');
	const all = magazines();
	const issues = latestBySlug(all);
	// titles that arrived since the last sync are named, listed and classified by the next one
	titleSync.request();

	const [rows, fileRows] = await Promise.all([listTitles(db()), listMagazineFiles(db())]);
	const files = new Map(fileRows.map((r) => [r.path, r]));
	const gate = { titles: new Map(rows.map((r) => [r.slug, r])), files, perIssue: aiEnabled };
	/** The issues of a title the readers without +18 do not get, and which of them the AI flagged. */
	const heldOf = (slug: string) => {
		const held = all
			.filter((e) => e.slug === slug)
			.map((e) => ({ e, standing: standingOf(issueRef(e), gate) }));
		return {
			pending: held.filter((h) => h.standing === 'pending').length,
			flagged: held
				.filter((h) => h.standing === 'adult' && currentRow(files, issueRef(h.e))?.adult)
				.map(({ e }) => ({ id: e.id, date: e.date, period: e.period }))
				.sort((a, b) => b.date.localeCompare(a.date))
		};
	};
	const counts: Record<View, number> = { adultos: 0, todos: 0, 'sin-clasificar': 0 };
	for (const row of rows) counts[viewOf(row)] += 1;
	const asked = url.searchParams.get('vista');
	const current: View = isView(asked)
		? asked
		: counts['sin-clasificar'] > 0
			? 'sin-clasificar'
			: 'adultos';

	const listed = rows
		.filter((row) => viewOf(row) === current)
		.map((row) => {
			const found = issues.get(row.slug);
			return {
				slug: row.slug,
				name: found?.latest.masthead ?? row.name,
				/** The newest issue, for its cover; null when the title has left the folder. */
				latest: found
					? { id: found.latest.id, date: found.latest.date, period: found.latest.period }
					: null,
				issues: found?.issues ?? 0,
				held: heldOf(row.slug),
				adult: row.adult,
				source: row.source,
				ai:
					row.aiCheckedAt === null
						? null
						: {
								adult: row.aiAdult,
								confidence: row.aiConfidence,
								reason: row.aiReason,
								error: row.aiError,
								at: isoFromLocalDateTime(row.aiCheckedAt)
							},
				reviewedAt: row.reviewedAt ? isoFromLocalDateTime(row.reviewedAt) : null
			};
		})
		// titles with issues held back first, then the newest arrivals, the ones gone last
		.sort(
			(a, b) =>
				(current === 'todos'
					? Number(b.held.flagged.length > 0) - Number(a.held.flagged.length > 0)
					: 0) ||
				(b.latest?.date ?? '').localeCompare(a.latest?.date ?? '') ||
				a.name.localeCompare(b.name)
		);

	const done = url.searchParams.get('hecho');
	const decided = done ? rows.find((r) => r.slug === done) : undefined;
	const notice = decided
		? decided.adult
			? `${decided.name} queda solo para adultos: los lectores sin permiso +18 no la ven.`
			: `${decided.name} queda para todos los lectores.`
		: null;

	return { view: current, counts, rows: listed, notice, aiEnabled };
};

export const actions: Actions = {
	default: async ({ request, locals, url }) => {
		const actor = locals.user;
		if (!actor) error(401, 'Inicia sesión primero.');
		const form = await request.formData();
		const slug = String(form.get('slug') ?? '');
		const choice = String(form.get('adulto') ?? '');
		const back = String(form.get('vista') ?? url.searchParams.get('vista') ?? '');
		if (!/^[\p{L}\p{N}-]{1,160}$/u.test(slug) || (choice !== 'si' && choice !== 'no')) {
			return fail(400, { message: 'Acción no válida.' });
		}
		const result = await reviewTitle(db(), actor, slug, choice === 'si');
		adultGate.invalidate();
		if (!result.ok) {
			return fail(result.error === 'not-found' ? 404 : 403, {
				message:
					result.error === 'not-found'
						? 'Esa revista ya no está en la lista. Recarga la página.'
						: 'Solo un administrador puede decidirlo.'
			});
		}
		const vista = isView(back) ? back : 'adultos';
		redirect(303, `/admin/revistas?vista=${vista}&hecho=${encodeURIComponent(slug)}`);
	}
};
