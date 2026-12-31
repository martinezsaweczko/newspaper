import { DrizzleQueryError } from 'drizzle-orm/errors';
import { describe, expect, it } from 'vitest';
import { errorDetails, errorText } from './error-text.ts';

const text = 'hola,\n    at the kiosk\nparams: llámame al 600 000 000';
const cause = new Error("Duplicate entry 'ana@example.com' for key 'users.users_email_uq'");
const failed = new DrizzleQueryError(
	'insert into `t` values (?, ?)',
	['ana@example.com', text],
	cause
);

describe('database errors in logs and traces', () => {
	it('keep the query and lose its values', () => {
		expect(errorText(failed)).toBe(
			'Failed query: insert into `t` values (?, ?)\nparams: [removed]'
		);
		expect(errorText(cause)).toBe("Duplicate entry '[removed]' for key 'users.users_email_uq'");
	});

	it('keep the stack and the cause', () => {
		const details = errorDetails(failed);
		expect(details).toContain('error-text.spec.ts');
		expect(details).toContain("Caused by: Error: Duplicate entry '[removed]'");
		for (const secret of ['ana@', 'hola', 'kiosk', '600']) expect(details).not.toContain(secret);
	});

	it('leave other errors alone', () => {
		expect(errorText(new Error('connect ECONNREFUSED'))).toBe('connect ECONNREFUSED');
		expect(errorText('plain')).toBe('plain');
		expect(errorDetails(undefined)).toBe('');
	});
});
