/**
 * The environment poppler (`pdftoppm`, `pdftotext`) runs with. The PDFs are untrusted and these
 * are native parsers, so they get what they need to run and none of the app's secrets
 * (SESSION_SECRET, DATABASE_URL, API keys), which `execFile` would otherwise pass on.
 */
const ALLOWED = [
	'PATH',
	'HOME',
	'TMPDIR',
	'LANG',
	'LC_ALL',
	'LC_CTYPE',
	'XDG_CACHE_HOME', // fontconfig's cache
	'FONTCONFIG_FILE',
	'FONTCONFIG_PATH'
];

export function popplerEnv(from: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
	return Object.fromEntries(
		ALLOWED.flatMap((name) => (from[name] === undefined ? [] : [[name, from[name]]]))
	) as NodeJS.ProcessEnv;
}
