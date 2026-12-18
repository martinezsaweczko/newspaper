import { defineEnvVars } from '@sveltejs/kit/env';

const optional = (value: string | undefined) =>
	value === undefined || value === '' ? undefined : value;

export const variables = defineEnvVars({
	NEWSPAPER_DIR: {
		description: 'The shared flat folder of newspaper PDFs (read-only). Default ./newspapers',
		schema: (value) => optional(value) ?? './newspapers'
	},
	MAGAZINE_DIR: {
		description:
			'The shared folder of magazine PDFs (read-only), shown under Revistas. Unset: no magazines.',
		schema: (value) => optional(value)
	},
	AI_BASE_URL: {
		description:
			'OpenAI-compatible API base (ending in /v1) that classifies new magazine titles as adult or not. Unset: an admin classifies them by hand.',
		schema: (value) => optional(value)?.replace(/\/+$/, '')
	},
	AI_API_KEY: {
		description: 'Bearer key for AI_BASE_URL, if it needs one.',
		schema: (value) => optional(value)
	},
	AI_MODEL: {
		description: 'Model id for AI_BASE_URL. Default haiku.',
		schema: (value) => optional(value) ?? 'haiku'
	},
	MAGAZINE_NAMES_DATABASE_URL: {
		description:
			"Optional MySQL URL of telegram-download's database, read-only: the original file names of the magazines (its files are named by IDs).",
		schema: (value) => optional(value)
	},
	DATA_DIR: {
		description:
			'Writable app data: users.json, regions.json, ignore.json, thumbs/. Default ./data',
		schema: (value) => optional(value) ?? './data'
	},
	SESSION_SECRET: {
		description: 'HMAC key for session cookies. Required in production (32+ characters).',
		schema: (value) => optional(value)
	},
	COOKIE_SECURE: {
		description: 'Set to "true" behind https so the session cookie is Secure. Default false.',
		schema: (value) => /^(1|true|yes|on)$/i.test(value ?? '')
	},
	AUTH_DISABLED: {
		description:
			'Testing only: "true" skips the login under `npm run dev`. Ignored by production builds.',
		schema: (value) => /^(1|true|yes|on)$/i.test(value ?? '')
	},
	DATABASE_URL: {
		description:
			'MySQL connection URL, e.g. mysql://newspaper:newspaper@127.0.0.1:3307/newspaper. Required.',
		schema: (value) => {
			const url = optional(value);
			if (!url) throw new Error('DATABASE_URL is required (mysql://user:pass@host:port/db).');
			return url;
		}
	},
	GOOGLE_CLIENT_ID: {
		description: 'Google OAuth client id. Google sign-in is off unless id and secret are set.',
		schema: (value) => optional(value)
	},
	GOOGLE_CLIENT_SECRET: {
		description: 'Google OAuth client secret.',
		schema: (value) => optional(value)
	},
	GOOGLE_ISSUER: {
		description:
			'OpenID issuer whose /.well-known/openid-configuration is used. Default https://accounts.google.com (tests point it at a fake provider).',
		schema: (value) => optional(value) ?? 'https://accounts.google.com'
	},
	PUBLIC_ORIGIN: {
		description:
			'The origin users reach the app on, e.g. https://news.example.com or http://localhost:5173. The Google redirect URI is <origin>/auth/google/callback.',
		schema: (value) => optional(value)?.replace(/\/+$/, '')
	},
	ADMIN_EMAILS: {
		description:
			'Comma-separated emails that become approved admins on their first Google sign-in.',
		schema: (value) => optional(value) ?? ''
	},
	LEGAL_OPERATOR_NAME: {
		description:
			'Who runs this newsstand, named as the data controller on /privacidad and /condiciones. Default: a generic "el administrador de este quiosco".',
		schema: (value) => optional(value)?.trim()
	},
	LEGAL_CONTACT_EMAIL: {
		description:
			'Contact address for privacy requests on /privacidad and /condiciones. Default: the first ADMIN_EMAILS address, or none.',
		schema: (value) => optional(value)?.trim()
	}
});
