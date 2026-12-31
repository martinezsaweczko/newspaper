import { describe, expect, it } from 'vitest';
import { cacheControl } from './cache.ts';

describe('cacheControl', () => {
	it('lets browsers reuse newspapers', () => {
		expect(cacheControl('newspaper', 'cover')).toBe('private, max-age=86400');
		expect(cacheControl('newspaper', 'pdf')).toBe('private, max-age=3600');
	});
	it('never lets a magazine be shown again without asking the server', () => {
		expect(cacheControl('magazine', 'cover')).toBe('private, no-cache');
		expect(cacheControl('magazine', 'pdf')).toBe('private, no-store');
	});
});
