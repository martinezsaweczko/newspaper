import type { Collection, Edition } from '#lib/types.ts';
import { config } from '../config.ts';
import { createThumbnailer } from '../thumbs.ts';
import { createRegionStore, MAGAZINES } from './regions.ts';
import { dedupeEditions } from './dedupe.ts';
import { resolveId, splitEditionId, type ResolvedEdition } from './ids.ts';
import { parseEditionName } from './parse.ts';
import { createIgnoreStore } from './ignore.ts';
import { createIssueNames, nameMagazine } from './issue-names.ts';
import { setEditionCount } from '../observability/metrics.ts';
import { withSpan } from '../observability/trace.ts';
import { createScanner, scanTree, type ScannedEdition } from './scan.ts';
import path from 'node:path';

function folderScanner(root: string, collection: Collection) {
	return createScanner(root, 5000, (dir, previous) =>
		withSpan('newspaper.library.scan', { 'newspaper.collection': collection }, (span) => {
			const result = scanTree(dir, previous, collection);
			span.setAttribute('newspaper.editions', result.editions.length);
			span.setAttribute('newspaper.folders', result.dirs.length);
			setEditionCount(result.editions.length, collection);
			return result;
		})
	);
}

const scanNewspapers = folderScanner(config.newspaperDir, 'newspaper');
const scanMagazines = config.magazineDir
	? folderScanner(config.magazineDir, 'magazine')
	: (): ScannedEdition[] => [];
const regions = createRegionStore(config.dataDir);
const ignored = createIgnoreStore(config.dataDir);

/** Is there a magazine folder (MAGAZINE_DIR)? Without one there is no Revistas tab. */
export const magazinesEnabled = config.magazineDir !== null;

export const thumbnailer = createThumbnailer({ cacheDir: path.join(config.dataDir, 'thumbs') });

/** What the AI said each magazine file is (filled from `magazine_files` by magazines/index.ts). */
export const issueNames = createIssueNames();

/** A magazine file as the AI named it, or as the parser did (see issue-names.ts). */
const named = (e: ScannedEdition): ScannedEdition =>
	nameMagazine(e, issueNames.get(e.file, e.size, e.mtimeMs));

const ROOTS: Record<Collection, string | null> = {
	newspaper: config.newspaperDir,
	magazine: config.magazineDir
};

/** The scanned files of one folder minus the ignore list, one per masthead and date. */
function editionsOf(
	scanned: ScannedEdition[],
	collection: Collection,
	regionOf: (masthead: string) => string
): Edition[] {
	const ignore = ignored.get();
	const kept = scanned.filter((e) => !ignore(e.name));
	const named_ = collection === 'magazine' ? kept.map(named) : kept;
	return dedupeEditions(named_).map((e) => ({
		id: e.id,
		collection,
		masthead: e.masthead,
		slug: e.slug,
		date: e.date,
		dateSource: e.dateSource,
		period: e.period,
		size: e.size,
		mtimeMs: e.mtimeMs,
		region: regionOf(e.masthead)
	}));
}

/**
 * Every newspaper in the shared folder (subfolders included) with its region, plus the region
 * order of regions.json. Files on the ignore list (matched on the file name) are left out, and
 * download copies of one edition, or the same edition in two subfolders, count once.
 */
export function library(): { editions: Edition[]; regionOrder: string[] } {
	const map = regions.get();
	return {
		editions: editionsOf(scanNewspapers(), 'newspaper', (m) => map.regionOf(m)),
		regionOrder: map.order
	};
}

/**
 * Every magazine in MAGAZINE_DIR (empty without one), the ignore list and copies handled as for
 * newspapers. All of them: who may see the adult ones is decided by magazines/access.ts.
 */
export function magazines(): Edition[] {
	return editionsOf(scanMagazines(), 'magazine', () => MAGAZINES);
}

/** Every magazine file (ignore list applied, copies not merged): what the AI is asked to name. */
export function magazineFiles(): ScannedEdition[] {
	const ignore = ignored.get();
	return scanMagazines().filter((e) => !ignore(e.name));
}

export interface LibraryFile extends ResolvedEdition {
	collection: Collection;
}

/**
 * `resolveId` in the folder the id points into (a magazine id without MAGAZINE_DIR is missing),
 * with ignored files treated as missing (404). Not the adult check: see magazines/access.ts.
 */
export function resolveEdition(id: string): LibraryFile | null {
	const { collection, fileId } = splitEditionId(id);
	const root = ROOTS[collection];
	if (!root) return null;
	const file = resolveId(root, fileId, { ignore: ignored.get() });
	return file && { ...file, collection };
}

/** What the reading log, metrics and spans say about one edition file. */
export interface EditionFacts {
	collection: Collection;
	path: string;
	masthead: string;
	mastheadSlug: string;
	region: string;
	/** ISO `YYYY-MM-DD`. */
	date: string;
	period: Edition['period'];
}

export function editionFacts(edition: LibraryFile): EditionFacts {
	const raw = parseEditionName(edition.name, edition.stat.mtime);
	const parsed =
		edition.collection === 'magazine'
			? named({
					...raw,
					id: '',
					file: edition.rel,
					name: edition.name,
					size: edition.stat.size,
					mtimeMs: edition.stat.mtimeMs
				})
			: raw;
	return {
		collection: edition.collection,
		path: edition.rel,
		masthead: parsed.masthead,
		mastheadSlug: parsed.slug,
		region: edition.collection === 'magazine' ? MAGAZINES : regions.get().regionOf(parsed.masthead),
		date: parsed.date,
		period: parsed.period
	};
}

/** Display name of each masthead slug in both shared folders (newspapers win a clash). */
export function mastheadNames(): Map<string, string> {
	return new Map(
		[...scanMagazines().map(named), ...scanNewspapers()].map((e) => [e.slug, e.masthead])
	);
}

/** The span attributes of an edition (never the file name). */
export const editionAttributes = (facts: EditionFacts) => ({
	'newspaper.collection': facts.collection,
	'newspaper.masthead': facts.mastheadSlug,
	'newspaper.region': facts.region,
	'newspaper.edition_date': facts.date
});
