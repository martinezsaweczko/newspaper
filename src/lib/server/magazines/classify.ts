/**
 * Asking an OpenAI-compatible chat model whether a magazine title is adult content. Pure: the
 * prompt, the strict parse of the answer, and a client over an injected `fetch`.
 *
 * Only the title and some text of its latest issue (pdftotext of the first pages) leave the
 * server: never the PDF or its cover. The endpoint may ignore `response_format`, so the prompt asks
 * for one JSON object and `parseVerdict` accepts nothing else.
 */
import { AiError, createChat, type ChatOptions } from './chat.ts';
import type { Verdict } from './titles.ts';

/** How much of the issue's text goes into the prompt. */
export const MAX_SAMPLE_CHARS = 4000;

export type { AiConfig } from './chat.ts';
import type { AiConfig } from './chat.ts';

export interface ClassifyInput {
	/** Display name of the title (`Hola Fashion`). */
	name: string;
	/** Text of the latest issue's first pages; may be empty (a scanned PDF). */
	sample: string;
}

const SYSTEM = [
	'You classify magazines for a private newsstand that hides adult content from some readers.',
	'Adult means the magazine is mainly erotic or pornographic: nudity or sex as its subject',
	'(for example Playboy, Penthouse, Interviú with nude covers, Private, Hustler).',
	'General, fashion, fitness, health, lifestyle, celebrity, men’s or women’s magazines are not',
	'adult even when they mention sex or show swimwear. Judge the title and the sample text.',
	'Answer with one JSON object and nothing else, no code fence:',
	'{"adult": true or false, "confidence": 0 to 100, "reason": "one short sentence in Spanish"}'
].join(' ');

/** Collapse whitespace and cut the sample to the budget. */
export function trimSample(text: string, max = MAX_SAMPLE_CHARS): string {
	const flat = text
		.replace(/[^\S\n]+/g, ' ')
		.replace(/\s*\n\s*/g, '\n')
		.replace(/\n{2,}/g, '\n')
		.trim();
	return flat.length > max ? flat.slice(0, max) : flat;
}

export function buildMessages(input: ClassifyInput): { role: string; content: string }[] {
	const sample = trimSample(input.sample);
	return [
		{ role: 'system', content: SYSTEM },
		{
			role: 'user',
			content:
				`Magazine title: ${input.name.slice(0, 200)}\n` +
				(sample
					? `Text from the first pages of its latest issue:\n"""\n${sample}\n"""`
					: 'No text could be read from the issue (scanned pages): judge the title alone.')
		}
	];
}

/**
 * The model's answer as a Verdict, or null when it is not exactly the JSON asked for. Tolerates a
 * code fence or words around the one object; never guesses from prose.
 */
export function parseVerdict(reply: string): Verdict | null {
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
	const { adult, confidence, reason } = data as Record<string, unknown>;
	if (typeof adult !== 'boolean') return null;
	let score = typeof confidence === 'number' ? confidence : Number.NaN;
	if (!Number.isFinite(score)) return null;
	if (score > 0 && score <= 1) score *= 100; // a 0-1 scale
	if (score < 0 || score > 100) return null;
	const why = typeof reason === 'string' ? reason.trim() : '';
	return { adult, confidence: Math.round(score), reason: why || 'Sin explicación.' };
}

export { AiError as ClassifyError } from './chat.ts';

/** A classifier over an OpenAI-compatible `/chat/completions`. */
export function createClassifier(config: AiConfig, options: ChatOptions = {}) {
	const chat = createChat(config, options);
	return async (input: ClassifyInput): Promise<Verdict> => {
		const verdict = parseVerdict(await chat(buildMessages(input)));
		if (!verdict) throw new AiError('unreadable answer');
		return verdict;
	};
}

export type Classifier = ReturnType<typeof createClassifier>;
