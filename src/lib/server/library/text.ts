/** Text helpers shared by filename parsing and region matching. Pure. */
import { createHash } from 'node:crypto';

/** Lowercase, accents stripped, every non-alphanumeric run collapsed to one space. */
export function normalise(text: string): string {
	return text
		.normalize('NFD')
		.replace(/\p{M}+/gu, '')
		.toLowerCase()
		.replace(/[^\p{L}\p{N}]+/gu, ' ')
		.trim();
}

/** The width of the slug columns (`magazine_titles.slug`, `reading_events.masthead_slug`). */
export const MAX_SLUG_LENGTH = 160;

/**
 * Accent-stripped kebab case: `La Voz de Galicia` -> `la-voz-de-galicia`. A slug too long for its
 * column is cut and ends in a hash of the whole, so two long names stay apart.
 */
export function slugify(text: string): string {
	const slug = normalise(text).replace(/ /g, '-');
	const chars = [...slug];
	if (chars.length <= MAX_SLUG_LENGTH) return slug;
	const hash = createHash('sha256').update(slug).digest('hex').slice(0, 12);
	return `${chars.slice(0, MAX_SLUG_LENGTH - 13).join('')}-${hash}`;
}

/** Words kept lowercase in a masthead unless they open it. */
const SMALL_WORDS = new Set([
	'a',
	'al',
	'de',
	'del',
	'el',
	'en',
	'i',
	'la',
	'las',
	'les',
	'lo',
	'los',
	'y',
	'e',
	'of',
	'the',
	'and'
]);

/**
 * `la voz de galicia` -> `La Voz de Galicia`; all-caps tokens such as `EMV` are kept. The first
 * word is always capitalised, small words elsewhere stay lower case (`el pais semanal` ->
 * `El Pais Semanal`); accents are kept as written. Callers strip dates first.
 */
export function titleCase(words: string[]): string {
	return words
		.map((word, index) => {
			const lower = word.toLowerCase();
			const acronym = word.length > 1 && word === word.toUpperCase() && /\p{Lu}/u.test(word);
			if (acronym && !SMALL_WORDS.has(lower)) return word;
			if (index > 0 && SMALL_WORDS.has(lower)) return lower;
			return lower.charAt(0).toUpperCase() + lower.slice(1);
		})
		.join(' ');
}
