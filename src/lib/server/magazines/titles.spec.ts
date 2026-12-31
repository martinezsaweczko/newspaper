import type { Edition } from '#lib/types.ts';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { localAdmin } from '../auth/current.ts';
import { createTestDb, type TestDb } from '../db/test-db.ts';
import { magazineFiles, magazineTitles, users } from '../db/schema.ts';
import { createIssueNames, nameMagazine } from '../library/issue-names.ts';
import { parseEditionName } from '../library/parse.ts';
import type { ScannedEdition } from '../library/scan.ts';
import { editionId } from '../library/ids.ts';
import {
	listMagazineFiles,
	recordFileVerdict,
	recordIssueAnswer,
	recordNamingFailure,
	toIssueName
} from './files.ts';
import type { ClassifyInput } from './classify.ts';
import type { NamingInput } from './naming.ts';
import { createTitleSync } from './sync.ts';
import {
	AI_RETRY_MS,
	listTitles,
	recordAiFailure,
	recordSeenTitles,
	recordVerdict,
	reviewTitle,
	titlesUnclassified
} from './titles.ts';

let t: TestDb | null = null;
beforeAll(async () => {
	t = await createTestDb();
}, 60_000);
afterAll(async () => {
	await t?.drop();
});

const at = new Date('2026-12-17T10:00:00Z');
const later = (ms: number) => new Date(at.getTime() + ms);
const adultSlugs = async () =>
	new Set((await listTitles(t!.db)).filter((r) => r.adult).map((r) => r.slug));
const row = async (slug: string) => (await listTitles(t!.db)).find((r) => r.slug === slug)!;

beforeEach(async (ctx) => {
	if (!t) return ctx.skip();
	await t.db.delete(magazineTitles);
	await t.db.delete(magazineFiles);
});

describe('magazine titles (needs local MySQL)', () => {
	it('records new titles unclassified and refreshes names', async () => {
		expect(
			await recordSeenTitles(
				t!.db,
				[
					{ slug: 'hola', name: 'Hola' },
					{ slug: 'muy-historia', name: 'Muy Historia' }
				],
				at
			)
		).toEqual(['hola', 'muy-historia']);
		expect(await recordSeenTitles(t!.db, [{ slug: 'hola', name: '¡Hola!' }], at)).toEqual([]);
		expect(await row('hola')).toMatchObject({ name: '¡Hola!', adult: null, source: null });
		expect(await adultSlugs()).toEqual(new Set());
		expect(await recordSeenTitles(t!.db, [])).toEqual([]);
	});

	it('takes the AI answer until an admin decides, and never after', async () => {
		await recordSeenTitles(t!.db, [{ slug: 'playboy', name: 'Playboy' }], at);
		await recordVerdict(t!.db, 'playboy', { adult: true, confidence: 97, reason: 'Erótica.' }, at);
		expect(await row('playboy')).toMatchObject({
			adult: true,
			source: 'ai',
			aiAdult: true,
			aiConfidence: 97,
			aiReason: 'Erótica.',
			aiError: null
		});
		expect(await adultSlugs()).toEqual(new Set(['playboy']));

		expect(await reviewTitle(t!.db, localAdmin('root'), 'playboy', false, at)).toEqual({
			ok: true
		});
		expect(await row('playboy')).toMatchObject({
			adult: false,
			source: 'admin',
			reviewedByLocal: 'root',
			reviewedBy: null
		});
		// a late AI answer or failure leaves the admin's decision alone
		await recordVerdict(t!.db, 'playboy', { adult: true, confidence: 99, reason: 'x' }, at);
		await recordAiFailure(t!.db, 'playboy', 'HTTP 500', at);
		expect(await row('playboy')).toMatchObject({ adult: false, source: 'admin', aiError: null });
		expect(await adultSlugs()).toEqual(new Set());
	});

	it('records the reviewing Google admin', async () => {
		const [{ id }] = await t!.db
			.insert(users)
			.values({
				email: `admin${Date.now()}@example.com`,
				name: 'Ana',
				role: 'admin',
				status: 'approved',
				createdAt: at
			})
			.$returningId();
		await recordSeenTitles(t!.db, [{ slug: 'hola', name: 'Hola' }], at);
		const actor = { ...localAdmin('x'), kind: 'google' as const, id };
		expect(await reviewTitle(t!.db, actor, 'hola', true, at)).toEqual({ ok: true });
		expect(await row('hola')).toMatchObject({ reviewedBy: id, reviewedByLocal: null, adult: true });
		await t!.db.delete(users);
	});

	it('counts only the titles nobody has classified', async () => {
		await recordSeenTitles(
			t!.db,
			[
				{ slug: 'a', name: 'A' },
				{ slug: 'b', name: 'B' },
				{ slug: 'c', name: 'C' },
				{ slug: 'd', name: 'D' }
			],
			at
		);
		expect(await titlesUnclassified(t!.db)).toBe(4);
		await recordVerdict(t!.db, 'a', { adult: true, confidence: 90, reason: 'x' }, at);
		await recordVerdict(t!.db, 'b', { adult: false, confidence: 90, reason: 'x' }, at);
		await recordAiFailure(t!.db, 'c', 'HTTP 500', at);
		await reviewTitle(t!.db, localAdmin('root'), 'd', true, at);
		// the AI's answer counts as classified at once; a failed call leaves the title waiting
		expect(await titlesUnclassified(t!.db)).toBe(1);
		expect(await adultSlugs()).toEqual(new Set(['a', 'd']));
	});

	it('refuses unknown titles and non-admins', async () => {
		expect(await reviewTitle(t!.db, localAdmin('root'), 'nope', true)).toEqual({
			ok: false,
			error: 'not-found'
		});
		const reader = { ...localAdmin('x'), role: 'user' as const };
		expect(await reviewTitle(t!.db, reader, 'nope', true)).toEqual({
			ok: false,
			error: 'not-admin'
		});
	});
});

function issue(masthead: string, slug: string, date: string): Edition {
	return {
		id: editionId('magazine', `${slug}-${date}.pdf`),
		collection: 'magazine',
		masthead,
		slug,
		date,
		dateSource: 'filename',
		period: 'month',
		region: 'Revistas',
		size: 1,
		mtimeMs: 1
	};
}

describe('the title sync (needs local MySQL)', () => {
	const issues = [
		issue('Playboy', 'playboy', '2026-11-01'),
		issue('Playboy', 'playboy', '2026-12-01'),
		issue('Muy Historia', 'muy-historia', '2026-12-01'),
		issue('Scan', 'scan', '2026-12-01')
	];
	const file = (slug: string, date: string) => ({
		path: `${slug}-${date}.pdf`,
		size: 1,
		mtimeMs: 1
	});
	const answer = (title: string) => ({ title, date: null, period: null });
	/** The files as the naming step leaves them. */
	const nameAll = async (list: Edition[], when = at) => {
		for (const e of list)
			await recordIssueAnswer(t!.db, file(e.slug, e.date), answer(e.masthead), when);
	};
	const fileRow = async (path: string) =>
		(await listMagazineFiles(t!.db)).find((r) => r.path === path)!;
	const harmless = { adult: false, confidence: 90, reason: 'ok' };
	const make = (list: () => Edition[], more: Partial<Parameters<typeof createTitleSync>[0]> = {}) =>
		createTitleSync({
			db: () => t!.db,
			issues: list,
			fileOf: (id) => `/magazines/${id}`,
			classify: async () => harmless,
			sample: async () => 'text',
			log: () => {},
			now: () => at,
			...more
		});

	it('checks every issue from its own text, newest of each title first, and reports failures', async () => {
		await nameAll(issues);
		const asked: string[] = [];
		const classify = vi.fn(async ({ name, fileName }: ClassifyInput) => {
			asked.push(fileName!);
			if (name === 'Muy Historia') throw new Error('HTTP 429 rate_limit_exceeded');
			return { adult: name === 'Playboy', confidence: 90, reason: 'ok' };
		});
		const onChange = vi.fn();
		const log = vi.fn();
		const sync = make(() => issues, {
			classify,
			onChange,
			log,
			sample: async (f) => {
				if (f === `/magazines/${issues[3].id}`) throw new Error('pdftotext failed');
				return `text of ${f}`;
			}
		});
		expect(await sync.run()).toEqual({ named: 0, added: 3, classified: 3, failed: 1 });
		expect(asked.at(-1)).toBe('playboy-2026-11-01.pdf');
		expect(classify).toHaveBeenCalledWith({
			name: 'Playboy',
			fileName: 'playboy-2026-12-01.pdf',
			sample: `text of /magazines/${issues[1].id}`
		});
		// no text: the names alone
		expect(classify).toHaveBeenCalledWith({
			name: 'Scan',
			fileName: 'scan-2026-12-01.pdf',
			sample: ''
		});
		expect(await adultSlugs()).toEqual(new Set(['playboy']));
		expect(await row('scan')).toMatchObject({ adult: false, source: 'ai' });
		expect(await row('muy-historia')).toMatchObject({
			adult: null,
			aiError: 'HTTP 429 rate_limit_exceeded'
		});
		expect(onChange).toHaveBeenCalled();
		expect(log).toHaveBeenCalledTimes(2);

		// the next run asks nobody again; the failure is retried after AI_RETRY_MS
		classify.mockClear();
		expect(await sync.run()).toEqual({ named: 0, added: 0, classified: 0, failed: 0 });
		expect(classify).not.toHaveBeenCalled();
		await make(() => issues, { classify, now: () => later(AI_RETRY_MS + 1000) }).run();
		expect(classify).toHaveBeenCalledTimes(1);
	});

	it('an adult issue that joins a harmless title turns the title adult', async () => {
		const list = [issue('Hola', 'hola', '2026-11-01')];
		await nameAll(list);
		const classify = async ({ fileName }: ClassifyInput) => ({
			adult: fileName === 'hola-2026-10-01.pdf',
			confidence: 90,
			reason: 'x'
		});
		const sync = make(() => list, { classify });
		await sync.run();
		expect(await row('hola')).toMatchObject({ adult: false, source: 'ai' });
		// not even its newest issue
		list.push(issue('Hola', 'hola', '2026-10-01'));
		await nameAll([list[1]]);
		await sync.run();
		expect(await row('hola')).toMatchObject({ adult: true, source: 'ai' });
	});

	it("checks only what arrived after an admin's «Para todos», and leaves the decision", async () => {
		const list = [issue('Hola', 'hola', '2026-11-01')];
		await nameAll(list);
		await recordSeenTitles(t!.db, [{ slug: 'hola', name: 'Hola' }], at);
		await reviewTitle(t!.db, localAdmin('root'), 'hola', false, later(60_000));
		const classify = vi.fn(async () => ({ adult: true, confidence: 90, reason: 'x' }));
		const sync = make(() => list, { classify });
		await sync.run();
		expect(classify).not.toHaveBeenCalled();
		list.push(issue('Hola', 'hola', '2026-12-01'));
		await nameAll([list[1]], later(120_000));
		await sync.run();
		expect(classify).toHaveBeenCalledTimes(1);
		expect(await fileRow('hola-2026-12-01.pdf')).toMatchObject({ adult: true });
		expect(await row('hola')).toMatchObject({ adult: false, source: 'admin' });
	});

	it('keeps a verdict while the file and its title stay, and drops it when either changes', async () => {
		const f = file('hola', '2026-12-01');
		await recordIssueAnswer(t!.db, f, answer('Hola'), at);
		await recordFileVerdict(t!.db, f, harmless, at);
		await recordIssueAnswer(t!.db, f, answer('Hola'), later(60_000)); // asked again, same answer
		expect(await fileRow(f.path)).toMatchObject({ adult: false, titledAt: at });
		await recordIssueAnswer(t!.db, f, answer('Playboy'), later(120_000));
		expect(await fileRow(f.path)).toMatchObject({ adult: null, titledAt: later(120_000) });
		await recordFileVerdict(t!.db, f, harmless, at);
		await recordNamingFailure(t!.db, { ...f, size: 2 }, 'HTTP 500', later(180_000));
		expect(await fileRow(f.path)).toMatchObject({ adult: null, adultReason: null });
		// a late verdict about the old version changes nothing
		await recordFileVerdict(t!.db, f, harmless, at);
		expect(await fileRow(f.path)).toMatchObject({ adult: null });
	});

	it('only records titles without an AI, and skips issues whose files are gone', async () => {
		await nameAll(issues);
		expect(await make(() => issues, { classify: null }).run()).toEqual({
			named: 0,
			added: 3,
			classified: 0,
			failed: 0
		});
		expect(await make(() => issues, { fileOf: () => null }).run()).toEqual({
			named: 0,
			added: 0,
			classified: 0,
			failed: 0
		});
		expect(await titlesUnclassified(t!.db)).toBe(3);
	});

	it('joins a run in progress', async () => {
		const sync = createTitleSync({
			db: () => t!.db,
			issues: () => issues,
			fileOf: () => null,
			classify: null,
			sample: async () => '',
			now: () => at
		});
		const [a, b] = [sync.run(), sync.run()];
		expect(a).toBe(b);
		await a;
	});
});

describe('naming files with the AI (needs local MySQL)', () => {
	const mtime = new Date(2026, 11, 18, 9, 0);
	const scan = (name: string, size = 100): ScannedEdition => ({
		...parseEditionName(name, mtime),
		id: `m.${name}`,
		file: `revistas/${name}`,
		name,
		size,
		mtimeMs: mtime.getTime() + 0.5
	});

	it('names new files first, keeps unnamed ones off the titles, retries, and follows changes', async () => {
		const names = createIssueNames();
		let files = [
			scan("Barron's - December 14, 2026.pdf"),
			scan('BBC Science Focus - December 2026.pdf'),
			scan('Broken.pdf')
		];
		const issues = (): Edition[] =>
			files
				.map((f) => nameMagazine(f, names.get(f.file, f.size, f.mtimeMs)))
				.map((e) => ({ ...e, collection: 'magazine' as const, region: 'Revistas' }));
		const name = vi.fn(async ({ fileName }: NamingInput) => {
			if (fileName === 'Broken.pdf') throw new Error('HTTP 500');
			return fileName.startsWith('Barron')
				? { title: "Barron's", date: '2026-12-14', period: 'day' as const }
				: { title: 'BBC Science Focus', date: null, period: null };
		});
		let clock = at;
		const sync = createTitleSync({
			db: () => t!.db,
			issues,
			files: () => files,
			fileOf: (id) => `/magazines/${id}`,
			classify: null,
			name,
			setNames: (rows) => names.replace(rows.map((r) => [r.path, toIssueName(r)])),
			sample: async (_file, pages) => `cover text, ${pages} page`,
			now: () => clock,
			nameBatch: 2
		});

		// two named; the third waits, so its file-name title never reaches the table
		expect(await sync.run()).toMatchObject({ named: 2, added: 2 });
		expect(name).toHaveBeenCalledWith({
			fileName: "Barron's - December 14, 2026.pdf",
			sample: 'cover text, 1 page',
			known: []
		});
		expect((await listTitles(t!.db)).map((r) => r.name).sort()).toEqual([
			'BBC Science Focus',
			"Barron's"
		]);
		// no date from the AI: the month the file arrived
		expect(issues().find((e) => e.masthead === 'BBC Science Focus')).toMatchObject({
			date: '2026-12-01',
			period: 'month'
		});

		// the failure is stored; the parser names that file meanwhile
		expect(await sync.run()).toMatchObject({ named: 0, added: 1 });
		expect(name).toHaveBeenLastCalledWith(
			expect.objectContaining({ known: expect.arrayContaining(["Barron's", 'BBC Science Focus']) })
		);
		expect(
			(await listMagazineFiles(t!.db)).find((r) => r.path === 'revistas/Broken.pdf')
		).toMatchObject({ title: null, aiError: 'HTTP 500' });
		name.mockClear();
		await sync.run();
		expect(name).not.toHaveBeenCalled();
		clock = later(AI_RETRY_MS + 1);
		await sync.run();
		expect(name).toHaveBeenCalledTimes(1);

		// a changed file is asked again; a removed one is forgotten, with its undecided title
		name.mockClear();
		files = [scan("Barron's - December 14, 2026.pdf", 200), files[2]];
		await sync.run();
		// Barron's again; Broken's retry is not due yet
		expect(name).toHaveBeenCalledTimes(1);
		expect(name).toHaveBeenCalledWith(
			expect.objectContaining({ fileName: "Barron's - December 14, 2026.pdf" })
		);
		expect((await listMagazineFiles(t!.db)).map((r) => r.path).sort()).toEqual([
			"revistas/Barron's - December 14, 2026.pdf",
			'revistas/Broken.pdf'
		]);
		expect((await listTitles(t!.db)).map((r) => r.slug).sort()).toEqual(['barron-s', 'broken']);
	});
});

describe('naming files by their original names (needs local MySQL)', () => {
	const mtime = new Date(2026, 11, 18, 9, 0);
	const file = (path: string): ScannedEdition => ({
		...parseEditionName(path.split('/').pop()!, mtime),
		id: `m.${path}`,
		file: path,
		name: path.split('/').pop()!,
		size: 10,
		mtimeMs: mtime.getTime()
	});

	it('asks the AI with the sidecar name, keeps it, and asks again when a sidecar appears', async () => {
		const economist = file('1234567890/1500-987654321.pdf');
		const later = file('1234567890/1501-55.pdf');
		const sidecars = new Map([[`/magazines/${economist.id}`, 'The Economist 12, Dec 2026.pdf']]);
		const name = vi.fn(async ({ fileName }: NamingInput) => ({
			title: fileName.includes('-') && !fileName.includes(' ') ? 'Unknown' : fileName.split(' ')[0],
			date: '2026-12-12',
			period: 'day' as const
		}));
		const originalName = vi.fn(async (abs: string) => sidecars.get(abs) ?? null);
		const sync = createTitleSync({
			db: () => t!.db,
			issues: () => [],
			files: () => [economist, later],
			fileOf: (id) => `/magazines/${id}`,
			classify: null,
			name,
			originalName,
			sample: async () => '',
			log: vi.fn(),
			now: () => at
		});

		expect(await sync.run()).toMatchObject({ named: 2 });
		expect(name).toHaveBeenCalledWith(
			expect.objectContaining({ fileName: 'The Economist 12, Dec 2026.pdf' })
		);
		// no sidecar: named from its own name
		expect(name).toHaveBeenCalledWith(expect.objectContaining({ fileName: '1501-55.pdf' }));
		const row = async (path: string) =>
			(await listMagazineFiles(t!.db)).find((r) => r.path === path)!;
		expect(await row(economist.file)).toMatchObject({
			originalName: 'The Economist 12, Dec 2026.pdf',
			title: 'The'
		});
		expect((await row(later.file)).originalName).toBeNull();

		// nothing new: nobody is asked again
		expect(await sync.run()).toMatchObject({ named: 0 });

		// the downloader wrote the missing sidecar: that file is asked again, once
		sidecars.set(`/magazines/${later.id}`, 'Newsweek 18, Dec 2026.pdf');
		expect(await sync.run()).toMatchObject({ named: 1 });
		expect(name).toHaveBeenLastCalledWith(
			expect.objectContaining({ fileName: 'Newsweek 18, Dec 2026.pdf' })
		);
		expect(await row(later.file)).toMatchObject({
			originalName: 'Newsweek 18, Dec 2026.pdf',
			title: 'Newsweek'
		});
		expect(await sync.run()).toMatchObject({ named: 0 });
		expect(name).toHaveBeenCalledTimes(3);
	});
});
