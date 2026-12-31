/**
 * Keeps the magazine tables in step with MAGAZINE_DIR and asks the AI about what is new. One run:
 * 1. with an AI, name up to `nameBatch` files it has not named yet (title and issue date, from the
 *    file's original name in its sidecar, else its own name, and its first page; magazine_files),
 *    and again a file named without a sidecar once one appears; then refresh the library's names;
 * 2. record every title seen (new ones unclassified, so hidden), skipping files still waiting for a
 *    name so their file-name title never reaches the table, and drop stale undecided titles;
 * 3. check up to `batch` issues for adult content, one at a time, each from its own text, and sum
 *    their verdicts up in the titles (any adult issue makes the title adult).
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
	recordFileVerdict,
	recordFileVerdictFailure,
	recordIssueAnswer,
	recordNamingFailure
} from './files.ts';
import type { Namer } from './naming.ts';
import type { OriginalName } from './original-names.ts';
import { latestBySlug } from './rack.ts';
import {
	listTitles,
	pruneTitles,
	recordAiFailure,
	recordSeenTitles,
	recordVerdict
} from './titles.ts';
import { issuesForAi, titleOutcomes } from './verdicts.ts';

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
	/** The original name in a file's sidecar (absolute path), written by telegram-download. */
	originalName?: OriginalName | null;
	/** Text of a file's first `pages` pages. */
	sample: (file: string, pages: number) => Promise<string>;
	/** A flag changed (invalidate the access cache). */
	onChange?: () => void;
	log?: (message: string) => void;
	now?: () => Date;
	/** Issues checked for adult content per run at most. */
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
			const todo: { f: ScannedEdition; abs: string; original: string | null }[] = [];
			for (const f of files) {
				if (todo.length >= nameBatch) break;
				const row = byPath.get(f.file);
				const due = needsNaming({ path: f.file, ...fileVersion(f.size, f.mtimeMs) }, row, now());
				// named without a sidecar: asked again once one appears (files stored before them)
				const late = !due && !!row && !row.originalName && !!deps.originalName;
				if (!due && !late) continue;
				const abs = deps.fileOf(f.id);
				if (!abs) continue; // gone since the scan
				const original = (await deps.originalName?.(abs)) ?? null;
				if (due || original) todo.push({ f, abs, original });
			}
			for (const { f, abs, original } of todo) {
				const version = {
					path: f.file,
					...fileVersion(f.size, f.mtimeMs),
					originalName: original
				};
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
		const issues = deps.issues().filter((e) => !waiting.has(e.id));
		const latest = latestBySlug(issues);
		const added = await recordSeenTitles(
			db,
			[...latest.values()].map(({ latest: e }) => ({ slug: e.slug, name: e.masthead })),
			now()
		);
		report.added = added.length;
		if (waiting.size === 0) await pruneTitles(db, [...latest.keys()]);
		if (report.named > 0) deps.onChange?.();
		if (!deps.classify) return report;

		const filesByPath = async () =>
			new Map((await listMagazineFiles(db)).map((r) => [r.path, r] as const));
		const titles = new Map((await listTitles(db)).map((r) => [r.slug, r] as const));
		for (const { issue, row } of issuesForAi(issues, await filesByPath(), titles, batch, now())) {
			const file = deps.fileOf(issue.id);
			if (!file) continue; // no longer in the folder
			const fileName = row.originalName ?? row.path.split('/').pop()!;
			const sample = await textOf(file, 4, fileName);
			try {
				const verdict = await deps.classify({ name: issue.masthead, fileName, sample });
				await recordFileVerdict(db, row, verdict, now());
				report.classified += 1;
				deps.onChange?.();
			} catch (err) {
				await recordFileVerdictFailure(db, row, reason(err), now());
				report.failed += 1;
				log(`[magazines] could not check ${fileName}: ${reason(err)}`);
			}
		}
		const outcomes = titleOutcomes(issues, await filesByPath(), titles);
		for (const outcome of outcomes) {
			if ('verdict' in outcome) await recordVerdict(db, outcome.slug, outcome.verdict, outcome.at);
			else await recordAiFailure(db, outcome.slug, outcome.error, outcome.at);
		}
		if (outcomes.length > 0) deps.onChange?.();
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
