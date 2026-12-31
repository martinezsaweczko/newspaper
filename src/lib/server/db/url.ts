/**
 * The connection URL as the app uses it. MySQL 8 accounts (`caching_sha2_password`) need the
 * server's RSA key for a first login without TLS, and mysql2 ≥ 3.26 only fetches it when told to.
 * Without this the app connects while the server has the account cached and fails after the server
 * restarts. The password is never sent in clear, but someone in control of the network between the
 * app and MySQL could swap the key and recover it: where that network is not trusted, put
 * `?ssl={"rejectUnauthorized":true}` or `?allowPublicKeyRetrieval=false` in DATABASE_URL.
 */
export function connectionUrl(url: string): string {
	const u = new URL(url);
	if (!u.searchParams.has('allowPublicKeyRetrieval')) {
		u.searchParams.set('allowPublicKeyRetrieval', 'true');
	}
	return u.toString();
}
