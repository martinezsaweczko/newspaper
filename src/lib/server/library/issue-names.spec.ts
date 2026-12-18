import { describe, expect, it } from 'vitest';
import { createIssueNames, fileVersion, nameMagazine, type IssueName } from './issue-names.ts';
import { parseEditionName } from './parse.ts';
import type { ScannedEdition } from './scan.ts';

const mtime = new Date(2026, 11, 18, 9, 30, 0, 250); // local 18/12/2026
const mtimeMs = mtime.getTime() + 0.75; // file systems give fractions

function scanned(name: string): ScannedEdition {
	return {
		...parseEditionName(name, mtime),
		id: 'm.x',
		file: `a/${name}`,
		name,
		size: 10,
		mtimeMs
	};
}

const answer = (over: Partial<IssueName> = {}): IssueName => ({
	...fileVersion(10, mtimeMs),
	answered: true,
	title: "Barron's",
	date: '2026-12-14',
	period: 'day',
	...over
});

describe('nameMagazine', () => {
	it("uses the AI's title and date", () => {
		const e = nameMagazine(scanned("Barron's - December 14, 2026.pdf"), answer());
		expect(e).toMatchObject({
			masthead: "Barron's",
			slug: 'barron-s',
			date: '2026-12-14',
			period: 'day',
			dateSource: 'filename'
		});
	});

	it('files an answer without a date under the month the file arrived', () => {
		const e = nameMagazine(
			scanned('Time_Tribute Edition - Warren Buffett - 2026.pdf'),
			answer({ title: 'Time', date: null, period: null })
		);
		expect(e).toMatchObject({
			masthead: 'Time',
			slug: 'time',
			date: '2026-12-01',
			period: 'month'
		});
		// even when the name had a date the AI did not take
		expect(
			nameMagazine(scanned('Hola 25-11.pdf'), answer({ title: 'Hola', date: null, period: null }))
		).toMatchObject({ date: '2026-12-01', period: 'month', dateSource: 'mtime' });
	});

	it('keeps the parsed date without an answer, else the month of the file', () => {
		expect(nameMagazine(scanned('12-26-Casa y Jardin.pdf'), undefined)).toMatchObject({
			masthead: 'Casa y Jardin',
			date: '2026-12-01',
			period: 'month',
			dateSource: 'filename'
		});
		expect(nameMagazine(scanned('Bloomberg Businessweek Dec 2026.pdf'), undefined)).toMatchObject({
			date: '2026-12-01',
			period: 'month',
			dateSource: 'mtime'
		});
		// a failed attempt is no answer
		const failed = answer({ answered: false, title: null, date: null, period: null });
		expect(nameMagazine(scanned('12-26-Casa y Jardin.pdf'), failed).masthead).toBe('Casa y Jardin');
	});
});

describe('nameMagazine with an original name (files named by ID)', () => {
	const byId = () => scanned('1234567890/1500-987654321.pdf');

	it('parses the original name while the AI has no answer', () => {
		const failed = answer({
			answered: false,
			originalName: 'The Economist 12-12-2026.pdf',
			title: null,
			date: null,
			period: null
		});
		expect(nameMagazine(byId(), failed)).toMatchObject({
			masthead: 'The Economist',
			slug: 'the-economist',
			date: '2026-12-12',
			period: 'day'
		});
	});

	it("still prefers the AI's answer", () => {
		const named = answer({ originalName: 'Barrons Dec 2026.pdf' });
		expect(nameMagazine(byId(), named)).toMatchObject({ masthead: "Barron's", date: '2026-12-14' });
	});
});

describe('createIssueNames', () => {
	it('answers only for the version of the file that was asked about', () => {
		const names = createIssueNames();
		names.replace([['a/x.pdf', answer()]]);
		expect(names.get('a/x.pdf', 10, mtimeMs)).toBeDefined();
		expect(names.get('a/x.pdf', 11, mtimeMs)).toBeUndefined();
		expect(names.get('a/x.pdf', 10, mtimeMs + 5)).toBeUndefined();
		expect(names.get('b/x.pdf', 10, mtimeMs)).toBeUndefined();
		names.replace([]);
		expect(names.get('a/x.pdf', 10, mtimeMs)).toBeUndefined();
	});
});
