import { describe, expect, it, vi } from 'vitest';
import { AiError } from './chat.ts';
import {
	buildNamingMessages,
	createNamer,
	MAX_KNOWN_TITLES,
	NAMING_SAMPLE_CHARS,
	parseIssueAnswer,
	parseIssueDate
} from './naming.ts';

const now = new Date('2026-12-18T10:00:00Z');

describe('parseIssueDate', () => {
	it('reads a day or a month', () => {
		expect(parseIssueDate('2026-12-14', now)).toEqual({ date: '2026-12-14', period: 'day' });
		expect(parseIssueDate(' 2026-12 ', now)).toEqual({ date: '2026-12-01', period: 'month' });
	});

	it('refuses what is not a real, plausible date', () => {
		for (const bad of [null, undefined, 2026, '', '2026', '2026-13', '2026-02-30', 'Dec 2026']) {
			expect(parseIssueDate(bad, now)).toBeNull();
		}
		expect(parseIssueDate('1900-01', now)).toBeNull();
		expect(parseIssueDate('2028-01', now)).toBeNull();
		expect(parseIssueDate('2027-01', now)).not.toBeNull();
	});
});

describe('parseIssueAnswer', () => {
	it('takes the title and the date', () => {
		expect(parseIssueAnswer('{"title": "Barron\'s", "date": "2026-12-14"}', now)).toEqual({
			title: "Barron's",
			date: '2026-12-14',
			period: 'day'
		});
		expect(
			parseIssueAnswer('```json\n{"title": "  BBC   Science Focus ", "date": "2026-12"}\n```', now)
		).toEqual({ title: 'BBC Science Focus', date: '2026-12-01', period: 'month' });
	});

	it('keeps the title when there is no real date', () => {
		for (const date of [null, '2026', 'invierno', 3]) {
			expect(parseIssueAnswer(JSON.stringify({ title: 'Time', date }), now)).toEqual({
				title: 'Time',
				date: null,
				period: null
			});
		}
	});

	it('refuses an answer without a usable title', () => {
		for (const reply of [
			'',
			'Barron’s, December 2026',
			'{"date": "2026-12"}',
			'{"title": "", "date": "2026-12"}',
			'{"title": "—", "date": "2026-12"}',
			JSON.stringify({ title: 'x'.repeat(161) }),
			'{"title": "Time", ',
			'[1, 2]'
		]) {
			expect(parseIssueAnswer(reply, now)).toBeNull();
		}
	});
});

describe('buildNamingMessages', () => {
	it('sends the file name, the known titles and a trimmed first page', () => {
		const known = Array.from({ length: MAX_KNOWN_TITLES + 5 }, (_, i) => `T${i}`);
		const [system, user] = buildNamingMessages({
			fileName: 'FHM USA - 12.2026.pdf',
			sample: 'a'.repeat(NAMING_SAMPLE_CHARS + 100),
			known
		});
		expect(system.role).toBe('system');
		expect(system.content).toContain('never guess a month');
		expect(user.content).toContain('File name: FHM USA - 12.2026.pdf');
		expect(user.content).toContain(`T${MAX_KNOWN_TITLES - 1}\n`);
		expect(user.content).not.toContain(`T${MAX_KNOWN_TITLES}\n`);
		expect(user.content).toContain('a'.repeat(NAMING_SAMPLE_CHARS));
		expect(user.content).not.toContain('a'.repeat(NAMING_SAMPLE_CHARS + 1));
	});

	it('says when there is no text and no known title', () => {
		const [, user] = buildNamingMessages({ fileName: 'x.pdf', sample: '  ', known: [] });
		expect(user.content).not.toContain('Known titles');
		expect(user.content).toContain('use the file name');
	});
});

describe('createNamer', () => {
	const config = { baseUrl: 'https://ai.example/v1', apiKey: null, model: 'haiku' };
	const reply = (content: string) =>
		new Response(JSON.stringify({ choices: [{ message: { content } }] }), { status: 200 });

	it('returns the parsed answer', async () => {
		const fetch = vi.fn<typeof globalThis.fetch>(async () =>
			reply('{"title": "The Economist", "date": "2026-12-12"}')
		);
		const name = createNamer(config, { fetch, now: () => now });
		expect(
			await name({ fileName: 'The Economist 12, Dec 2026.pdf', sample: '', known: [] })
		).toEqual({ title: 'The Economist', date: '2026-12-12', period: 'day' });
		const body = JSON.parse(String(fetch.mock.calls[0][1]?.body));
		expect(body).toMatchObject({ model: 'haiku', temperature: 0, stream: false });
	});

	it('fails on an answer it cannot read', async () => {
		const name = createNamer(config, { fetch: async () => reply('No sé.'), now: () => now });
		await expect(name({ fileName: 'x.pdf', sample: '', known: [] })).rejects.toEqual(
			new AiError('unreadable answer')
		);
	});
});
