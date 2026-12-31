/** The app-wide magazine state: adult flags, the title sync, and per-user filtering. */
import type { CurrentUser, Edition } from '#lib/types.ts';
import { db } from '../auth/index.ts';
import { config } from '../config.ts';
import {
	editionFacts,
	issueNames,
	magazineFiles,
	magazines,
	resolveEdition,
	type EditionFacts,
	type LibraryFile
} from '../library/index.ts';
import { canSeeIssue, createGateCache, issueRef, type AdultGate } from './access.ts';
import { createClassifier } from './classify.ts';
import { listMagazineFiles, toIssueName } from './files.ts';
import { createNamer } from './naming.ts';
import { readOriginalName } from './original-names.ts';
import { extractSample } from './sample.ts';
import { createTitleSync } from './sync.ts';
import { listTitles } from './titles.ts';

/** Is the AI classifier configured (AI_BASE_URL)? */
export const aiEnabled = config.ai !== null;

/** The adult flags of every title and file, straight from the database. */
export async function readAdultGate(): Promise<AdultGate> {
	const [titles, files] = await Promise.all([listTitles(db()), listMagazineFiles(db())]);
	return {
		titles: new Map(titles.map((r) => [r.slug, r])),
		files: new Map(files.map((r) => [r.path, r])),
		perIssue: aiEnabled
	};
}

export const adultGate = createGateCache(readAdultGate);

export const titleSync = createTitleSync({
	db,
	issues: magazines,
	files: magazineFiles,
	fileOf: (id) => resolveEdition(id)?.abs ?? null,
	classify: config.ai ? createClassifier(config.ai) : null,
	name: config.ai ? createNamer(config.ai) : null,
	originalName: readOriginalName,
	setNames: (rows) => issueNames.replace(rows.map((r) => [r.path, toIssueName(r)])),
	sample: (file, pages) => extractSample(file, { pages }),
	onChange: () => adultGate.invalidate(),
	log: (m) => console.warn(m)
});

/** The magazines this user may see. */
export async function magazinesFor(user: CurrentUser | null): Promise<Edition[]> {
	const all = magazines();
	if (user?.adult) return all;
	const gate = await adultGate.get();
	return all.filter((e) => canSeeIssue(user, issueRef(e), gate));
}

/**
 * An edition file this user may open, with its facts, or null (missing, ignored, or a magazine
 * issue that is adult or not checked yet for a reader without the permission: answered as missing,
 * 404).
 */
export async function editionFor(
	user: CurrentUser | null,
	id: string
): Promise<{ file: LibraryFile; facts: EditionFacts } | null> {
	const file = resolveEdition(id);
	if (!file) return null;
	const facts = editionFacts(file);
	if (file.collection === 'magazine' && !user?.adult) {
		const { size, mtimeMs } = file.stat;
		const issue = { slug: facts.mastheadSlug, path: file.rel, size, mtimeMs };
		if (!canSeeIssue(user, issue, await adultGate.get())) return null;
	}
	return { file, facts };
}
