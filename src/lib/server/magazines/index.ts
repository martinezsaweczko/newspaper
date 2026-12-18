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
import { canSeeTitle, createAdultFlags } from './access.ts';
import { createClassifier } from './classify.ts';
import { toIssueName } from './files.ts';
import { createNamer } from './naming.ts';
import { createOriginalNames } from './original-names.ts';
import { extractSample } from './sample.ts';
import { createTitleSync } from './sync.ts';
import { adultSlugs } from './titles.ts';

export const adultFlags = createAdultFlags(() => adultSlugs(db()));

/** Is the AI classifier configured (AI_BASE_URL)? */
export const aiEnabled = config.ai !== null;

export const titleSync = createTitleSync({
	db,
	issues: magazines,
	files: magazineFiles,
	fileOf: (id) => resolveEdition(id)?.abs ?? null,
	classify: config.ai ? createClassifier(config.ai) : null,
	name: config.ai ? createNamer(config.ai) : null,
	originalNames: config.magazineNamesDatabaseUrl
		? createOriginalNames(config.magazineNamesDatabaseUrl)
		: null,
	setNames: (rows) => issueNames.replace(rows.map((r) => [r.path, toIssueName(r)])),
	sample: (file, pages) => extractSample(file, { pages }),
	onChange: () => adultFlags.invalidate(),
	log: (m) => console.warn(m)
});

/** The magazines this user may see. */
export async function magazinesFor(user: CurrentUser | null): Promise<Edition[]> {
	const all = magazines();
	if (user?.adult) return all;
	const flags = await adultFlags.get();
	return all.filter((e) => canSeeTitle(user, e.slug, flags));
}

/**
 * An edition file this user may open, with its facts, or null (missing, ignored, or an adult
 * magazine for a reader without the permission: answered as missing, 404).
 */
export async function editionFor(
	user: CurrentUser | null,
	id: string
): Promise<{ file: LibraryFile; facts: EditionFacts } | null> {
	const file = resolveEdition(id);
	if (!file) return null;
	const facts = editionFacts(file);
	if (file.collection === 'magazine' && !user?.adult) {
		if (!canSeeTitle(user, facts.mastheadSlug, await adultFlags.get())) return null;
	}
	return { file, facts };
}
