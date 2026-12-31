/**
 * Error text for logs and traces, which hold no personal data (see /privacidad). Database errors
 * quote the values they were given: Drizzle lists them after `params:` (emails, chat messages) and
 * MySQL repeats them in messages such as `Duplicate entry 'ana@example.com' for key …`.
 */
export function cleanError(text: string): string {
	return text
		.replace(/\nparams: [\s\S]*?(?=(?:\n {4}at [^\n]*)*$)/, '\nparams: [removed]')
		.replace(/(Duplicate entry|Incorrect [\w ]+ value:) '[\s\S]*?' for /g, "$1 '[removed]' for ");
}

/** One line for a warning. */
export function errorText(err: unknown): string {
	return cleanError(err instanceof Error ? err.message : String(err));
}

/** The stack of an unexpected error and of its causes. */
export function errorDetails(err: unknown): string {
	const parts: string[] = [];
	for (let e = err; e !== undefined && e !== null && parts.length < 5;) {
		parts.push(cleanError(e instanceof Error ? (e.stack ?? e.message) : String(e)));
		e = e instanceof Error ? e.cause : undefined;
	}
	return parts.join('\nCaused by: ');
}
