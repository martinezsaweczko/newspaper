import type { Collection } from '../library/ids.ts';

/**
 * How long a browser may reuse an edition without asking. Every approved reader may open any
 * newspaper, so those are reused. Who may see a magazine can change at any time (+18 permission, a
 * new verdict, another account on the same browser), so the server is asked every time: covers are
 * kept but confirmed (a 304 after the access check), and the PDFs are not kept at all.
 */
export function cacheControl(collection: Collection, what: 'cover' | 'pdf'): string {
	if (collection === 'magazine')
		return what === 'cover' ? 'private, no-cache' : 'private, no-store';
	return what === 'cover' ? 'private, max-age=86400' : 'private, max-age=3600';
}
