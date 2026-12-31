import { describe, expect, it } from 'vitest';
import { setSecurityHeaders } from './security-headers.ts';

describe('setSecurityHeaders', () => {
	it('sends HSTS only when served over https', () => {
		const lan = new Headers();
		setSecurityHeaders(lan, false);
		expect(lan.get('x-content-type-options')).toBe('nosniff');
		expect(lan.get('x-frame-options')).toBe('SAMEORIGIN');
		expect(lan.has('strict-transport-security')).toBe(false);

		const https = new Headers();
		setSecurityHeaders(https, true);
		expect(https.get('strict-transport-security')).toBe('max-age=86400');
	});
});
