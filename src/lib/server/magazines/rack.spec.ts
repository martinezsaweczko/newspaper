import type { Edition } from '#lib/types.ts';
import { describe, expect, it } from 'vitest';
import { slugify } from '../library/text.ts';
import { buildRack, latestBySlug, NEW_FOR_DAYS, titleIssues } from './rack.ts';

const DAY = 86_400_000;
const NOW = Date.UTC(2026, 11, 17, 12);
let n = 0;
function mag(masthead: string, date: string, ageDays = 30, period: Edition['period'] = 'month') {
	n += 1;
	return {
		id: `m.id${n}`,
		collection: 'magazine',
		masthead,
		slug: slugify(masthead),
		date,
		dateSource: 'filename',
		period,
		region: 'Revistas',
		size: 100,
		mtimeMs: NOW - ageDays * DAY
	} satisfies Edition;
}

describe('the magazine rack', () => {
	const editions = [
		mag('Muy Historia', '2026-11-01', 40),
		mag('Muy Historia', '2026-12-01', 2),
		mag('Hola', '2026-11-25', 20, 'day'),
		mag('Icon EP', '2026-10-01', 70),
		mag('Hola Fashion', '2026-12-01', 10)
	];

	it('shows each title once, by its newest issue, newest first', () => {
		const rack = buildRack(editions, { nowMs: NOW });
		expect(rack.items.map((i) => [i.latest.masthead, i.latest.date, i.issues])).toEqual([
			// same month: the issue that arrived last first
			['Muy Historia', '2026-12-01', 2],
			['Hola Fashion', '2026-12-01', 1],
			['Hola', '2026-11-25', 1],
			['Icon EP', '2026-10-01', 1]
		]);
		expect(rack.titles).toBe(4);
	});

	it(`marks issues that arrived in the last ${NEW_FOR_DAYS} days`, () => {
		const fresh = buildRack(editions, { nowMs: NOW }).items.filter((i) => i.fresh);
		expect(fresh.map((i) => i.latest.masthead)).toEqual(['Muy Historia']);
	});

	it('marks nothing when every title is new (a folder filled at once)', () => {
		const all = [mag('A', '2026-12-01', 1), mag('B', '2026-12-01', 2)];
		expect(buildRack(all, { nowMs: NOW }).items.some((i) => i.fresh)).toBe(false);
	});

	it('searches titles ignoring case and accents', () => {
		const rack = buildRack([...editions, mag('Interviú', '2026-12-01')], {
			nowMs: NOW,
			q: '  INTERVIU '
		});
		expect(rack.items.map((i) => i.latest.masthead)).toEqual(['Interviú']);
		expect(rack.q).toBe('INTERVIU');
		expect(rack.titles).toBe(5);
	});

	it('breaks a date tie by the file written last', () => {
		const a = mag('Hola', '2026-11-25', 5, 'day');
		const b = { ...mag('Hola', '2026-11-25', 1, 'day') };
		expect(latestBySlug([a, b]).get('hola')?.latest).toBe(b);
	});

	it('lists every issue of a title newest first', () => {
		expect(titleIssues(editions, 'muy-historia').map((e) => e.date)).toEqual([
			'2026-12-01',
			'2026-11-01'
		]);
		expect(titleIssues(editions, 'nope')).toEqual([]);
	});
});
