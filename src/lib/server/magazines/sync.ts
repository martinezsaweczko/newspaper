/**
 * Keeps the magazine tables in step with MAGAZINE_DIR and asks the AI about what is new. One run:
 * 1. with an AI, name up to `nameBatch` files it has not named yet (title and issue date, from the
 *    file name and its first page; magazine_files), then refresh the library's names;
 * 2. record every title seen (new ones unclassified, so shown), skipping files still waiting for a
 *    name so their file-name title never reaches the table, and drop stale undecided titles;
 * 3. classify up to `batch` unclassified titles, one at a time, from their newest issue.
 * Runs never overlap; `request()` asks for a run soon (debounced), the init hook runs it every
 * minute.
 */
import type { Edition } from '#lib/types.ts';
import type { Db } from '../db/index.ts';
import type { MagazineFileRow } from '../db/schema.ts';
import { fileVersion } from '../library/issue-names.ts';
import type { ScannedEdition } from '../library/scan.ts';
import type { Classifier } from './classify.ts';
import {
	forgetMissingFiles,
	listMagazineFiles,
	MAX_PATH_LENGTH,
	needsNaming,
	recordIssueAnswer,
	recordNamingFailure
} from './files.ts';
import type { Namer } from './naming.ts';
import type { OriginalNames } from './original-names.ts';
import { latestBySlug } from './rack.ts';
import {
	pruneTitles,
	recordAiFailure,
	recordSeenTitles,
	recordVerdict,
	titlesForAi
} from './titles.ts';

export interface TitleSyncDeps {
	db: () => Db;
	/** Every magazine issue as the library names it now (library `magazines()`). */
	issues: () => Edition[];
	/** Every magazine file, copies included (library `magazineFiles()`). */
	files?: () => ScannedEdition[];
	/** Absolute path of an issue, or null when it is gone. */
	fileOf: (id: string) => string | null;
	/** Null: no AI configured, admins classify by hand. */
	classify: Classifier | null;
	/** Null: no AI, the file names are parsed. */
	name?: Namer | null;
	/** Hand the stored names to the library (library `issueNames.replace`). */
	setNames?: (rows: MagazineFileRow[]) => void;
	/** Original names of files their source names by ID (telegram-download), by path. */
	originalNames?: OriginalNames | null;
	/** Text of a file's first `pages` pages. */
	sample: (file: string, pages: number) => Promise<string>;
	/** A flag changed (invalidate the access cache). */
	onChange?: () => void;
	log?: (message: string) => void;
	now?: () => Date;
	/** Titles classified per run at most. */
	batch?: number;
	/** Files named per run at most. */
	nameBatch?: number;
}

export interface SyncReport {
	named: number;
	added: number;
	classified: number;
	failed: number;
}

const reason = (err: unknown) => (err as Error)?.message ?? String(err);

export function createTitleSync(deps: TitleSyncDeps) {
	const log = deps.log ?? ((m: string) => console.warn(m));
	const now = deps.now ?? (() => new Date());
	const batch = deps.batch ?? 5;
	const nameBatch = deps.nameBatch ?? 10;
	let running: Promise<SyncReport> | null = null;
	let namesDown = false;
	let timer: ReturnType<typeof setTimeout> | null = null;

	async function textOf(file: string, pages: number, what: string): Promise<string> {
		try {
			return await deps.sample(file, pages);
		} catch (err) {
			// a damaged or scanned PDF: the AI judges the name alone
			log(`[magazines] no text from ${what}: ${reason(err)}`);
			return '';
		}
	}

	/** Step 1. Returns the ids of the files still waiting for their first name. */
	async function nameFiles(db: Db, report: SyncReport): Promise<Set<string>> {
		const files = deps.files?.() ?? [];
		let rows = await listMagazineFiles(db);
		if (deps.name && files.length > 0) {
			await forgetMissingFiles(
				db,
				files.map((f) => f.file)
			);
			const byPath = new Map(rows.map((r) => [r.path, r]));
			const known = new Set(rows.flatMap((r) => (r.title ? [r.title] : [])));
			const todo = files
				.filter((f) =>
					needsNaming(
						{ path: f.file, ...fileVersion(f.size, f.mtimeMs) },
						byPath.get(f.file),
						now()
					)
				)
				.slice(0, nameBatch);
			// the names the files had at their source; without them this run names nothing, so no
			// file is named from its IDs while that database is unreachable
			let originals = new Map<string, string>();
			if (deps.originalNames && todo.length > 0) {
				try {
					originals = await deps.originalNames(todo.map((f) => f.file));
					if (namesDown) log('[magazines] original names reachable again');
					namesDown = false;
				} catch (err) {
					if (!namesDown) log(`[magazines] original names unavailable: ${reason(err)}`);
					namesDown = true;
					todo.length = 0;
				}
			}
			for (const f of todo) {
				const original = originals.get(f.file) ?? null;
				const version = {
					path: f.file,
					...fileVersion(f.size, f.mtimeMs),
					originalName: original
				};
				const abs = deps.fileOf(f.id);
				if (!abs) continue; // gone since the scan
				const sample = await textOf(abs, 1, f.name);
				try {
					const answer = await deps.name({
						fileName: original ?? f.name,
						sample,
						known: [...known]
					});
					await recordIssueAnswer(db, version, answer, now());
					known.add(answer.title);
					report.named += 1;
				} catch (err) {
					await recordNamingFailure(db, version, reason(err), now());
					log(`[magazines] could not name ${f.name}: ${reason(err)}`);
				}
			}
			if (todo.length > 0) rows = await listMagazineFiles(db);
		}
		deps.setNames?.(rows);
		if (!deps.name) return new Set();
		// never asked about this version yet: its title is only the file name's, keep it out
		const byPath = new Map(rows.map((r) => [r.path, r]));
		return new Set(
			files
				.filter((f) => {
					const row = byPath.get(f.file);
					const v = fileVersion(f.size, f.mtimeMs);
					return !row || row.size !== v.size || row.mtimeMs !== v.mtimeMs;
				})
				.filter((f) => f.file.length <= MAX_PATH_LENGTH)
				.map((f) => f.id)
		);
	}

	async function once(): Promise<SyncReport> {
		const db = deps.db();
		const report: SyncReport = { named: 0, added: 0, classified: 0, failed: 0 };
		const waiting = await nameFiles(db, report);
		const latest = latestBySlug(deps.issues().filter((e) => !waiting.has(e.id)));
		const added = await recordSeenTitles(
			db,
			[...latest.values()].map(({ latest: e }) => ({ slug: e.slug, name: e.masthead })),
			now()
		);
		report.added = added.length;
		if (waiting.size === 0) await pruneTitles(db, [...latest.keys()]);
		if (report.named > 0) deps.onChange?.();
		if (!deps.classify) return report;

		for (const title of await titlesForAi(db, batch, now())) {
			const issue = latest.get(title.slug)?.latest;
			const file = issue ? deps.fileOf(issue.id) : null;
			if (!file) continue; // no longer in the folder
			const sample = await textOf(file, 4, title.slug);
			try {
				const verdict = await deps.classify({ name: title.name, sample });
				await recordVerdict(db, title.slug, verdict, now());
				report.classified += 1;
				deps.onChange?.();
			} catch (err) {
				await recordAiFailure(db, title.slug, reason(err), now());
				report.failed += 1;
				log(`[magazines] could not classify ${title.slug}: ${reason(err)}`);
			}
		}
		return report;
	}

	/** One run; joins the run in progress if there is one. */
	function run(): Promise<SyncReport> {
		running ??= once().finally(() => {
			running = null;
		});
		return running;
	}

	/** Run soon, in the background (several requests within `delayMs` make one run). */
	function request(delayMs = 2000): void {
		if (timer) return;
		timer = setTimeout(() => {
			timer = null;
			run().catch((err: unknown) =>
				log(`[magazines] title sync failed: ${(err as Error)?.message ?? err}`)
			);
		}, delayMs);
		timer.unref?.();
	}

	return { run, request };
}

export type TitleSync = ReturnType<typeof createTitleSync>;
