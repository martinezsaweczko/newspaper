/**
 * Asking the AI which magazine a file is and which issue: from the file name and the text of its
 * first page, never the PDF or its cover. Pure: the prompt, the strict parse of the answer, and a
 * client over the shared chat call. `date` null = no real date (the caller files the issue under
 * the month the file arrived).
 */
import type { EditionPeriod } from '#lib/types.ts';
import { AiError, createChat, type AiConfig, type ChatOptions } from './chat.ts';
import { trimSample } from './classify.ts';

/** How much of the first page goes into the prompt. */
export const NAMING_SAMPLE_CHARS = 1500;
/** Known titles offered to the model, so issues of one magazine share one name. */
export const MAX_KNOWN_TITLES = 150;

export interface NamingInput {
	/** The file name (`Barron's - December 14, 2026.pdf`), never its folders. */
	fileName: string;
	/** Text of the first page; may be empty (a scanned PDF). */
	sample: string;
	/** Titles already on the rack. */
	known: string[];
}

export interface IssueAnswer {
	/** The magazine's name, without the issue's date, number or topic. */
	title: string;
	/** ISO `YYYY-MM-DD` (the 1st for a monthly) or null when the AI found no real date. */
	date: string | null;
	period: EditionPeriod | null;
}

const SYSTEM = [
	'You catalogue magazine PDFs for a newsstand. From the file name and the text of the first',
	'page, say which magazine it is and which issue.',
	'"title": the magazine’s name as on its cover, without the issue’s date, number, season or the',
	'topic of a special issue, and without file noise (underscores, "(1)", "PDF"). Keep a country or',
	'edition that makes it a different magazine (ELLE USA, Elle Decoration Canada). If it is one of',
	'the known titles, copy that title exactly.',
	'"date": the cover date of the issue. "YYYY-MM-DD" for a weekly or daily issue with a day',
	'(a number next to the month name is the day: "12, Dec 2026" is 2026-12-12);',
	'"YYYY-MM" for a monthly; for a double issue or a season, its first month (Fall = September,',
	'Winter = December, Spring = March, Summer = June). null when there is no month (only a year,',
	'or none): never guess a month.',
	'Answer with one JSON object and nothing else, no code fence:',
	'{"title": "...", "date": "YYYY-MM-DD" or "YYYY-MM" or null}'
].join(' ');

export function buildNamingMessages(input: NamingInput): { role: string; content: string }[] {
	const sample = trimSample(input.sample, NAMING_SAMPLE_CHARS);
	const known = input.known.slice(0, MAX_KNOWN_TITLES);
	return [
		{ role: 'system', content: SYSTEM },
		{
			role: 'user',
			content:
				`File name: ${input.fileName.slice(0, 300)}\n` +
				(known.length > 0 ? `Known titles: ${known.join(' | ')}\n` : '') +
				(sample
					? `Text of the first page:\n"""\n${sample}\n"""`
					: 'No text could be read from the first page: use the file name.')
		}
	];
}

const DAY = /^(\d{4})-(\d{2})-(\d{2})$/;
const MONTH = /^(\d{4})-(\d{2})$/;

/** A real calendar date in a sane range, as ISO and its period, or null. */
export function parseIssueDate(
	text: unknown,
	now = new Date()
): { date: string; period: EditionPeriod } | null {
	if (typeof text !== 'string') return null;
	const day = DAY.exec(text.trim());
	const month = day ? null : MONTH.exec(text.trim());
	const m = day ?? month;
	if (!m) return null;
	const [y, mo, d] = [+m[1], +m[2], day ? +m[3] : 1];
	const probe = new Date(Date.UTC(y, mo - 1, d));
	if (probe.getUTCFullYear() !== y || probe.getUTCMonth() !== mo - 1 || probe.getUTCDate() !== d) {
		return null;
	}
	if (y < 1950 || y > now.getFullYear() + 1) return null;
	const pad = (n: number) => String(n).padStart(2, '0');
	return { date: `${y}-${pad(mo)}-${pad(d)}`, period: day ? 'day' : 'month' };
}

/**
 * The model's answer, or null when it is not the JSON asked for. A title is required (1-160
 * characters); a date that is not a real one is read as no date.
 */
export function parseIssueAnswer(reply: string, now = new Date()): IssueAnswer | null {
	const start = reply.indexOf('{');
	const end = reply.lastIndexOf('}');
	if (start === -1 || end <= start) return null;
	let data: unknown;
	try {
		data = JSON.parse(reply.slice(start, end + 1));
	} catch {
		return null;
	}
	if (!data || typeof data !== 'object') return null;
	const { title, date } = data as Record<string, unknown>;
	if (typeof title !== 'string') return null;
	const name = title.replace(/\s+/g, ' ').trim();
	if (name.length === 0 || name.length > 160 || !/[\p{L}\p{N}]/u.test(name)) return null;
	const issue = parseIssueDate(date, now);
	return { title: name, date: issue?.date ?? null, period: issue?.period ?? null };
}

/** A namer over an OpenAI-compatible `/chat/completions`. */
export function createNamer(config: AiConfig, options: ChatOptions & { now?: () => Date } = {}) {
	const chat = createChat(config, options);
	const now = options.now ?? (() => new Date());
	return async (input: NamingInput): Promise<IssueAnswer> => {
		const answer = parseIssueAnswer(await chat(buildNamingMessages(input)), now());
		if (!answer) throw new AiError('unreadable answer');
		return answer;
	};
}

export type Namer = ReturnType<typeof createNamer>;
