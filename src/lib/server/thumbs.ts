/**
 * Front pages: page 1 of a PDF rendered to JPEG by pdftoppm (poppler-utils), cached on disk in
 * `DATA_DIR/thumbs/` under sha256(relpath|mtime|size). Concurrent requests for the same file share
 * one render; at most `concurrency` renders run at once and `maxQueue` wait (beyond that `ThumbnailerBusy`);
 * failures are remembered for a while.
 */
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, renameSync, rmSync } from 'node:fs';
import path from 'node:path';
import { popplerEnv } from './poppler.ts';

export interface ThumbSource {
	abs: string;
	rel: string;
	mtimeMs: number;
	size: number;
}

export interface ThumbnailerOptions {
	cacheDir: string;
	concurrency?: number;
	/** Renders that may wait for a slot. */
	maxQueue?: number;
	timeoutMs?: number;
	failureTtlMs?: number;
	bin?: string;
}

/** Too many front pages are waiting: try again later. Says nothing about this PDF. */
export class ThumbnailerBusy extends Error {
	constructor() {
		super('too many front pages waiting to be rendered');
		this.name = 'ThumbnailerBusy';
	}
}

export function thumbKey(source: Pick<ThumbSource, 'rel' | 'mtimeMs' | 'size'>): string {
	return createHash('sha256')
		.update(`${source.rel}|${source.mtimeMs}|${source.size}`)
		.digest('hex');
}

function run(bin: string, args: string[], timeoutMs: number): Promise<void> {
	return new Promise((resolve, reject) => {
		execFile(
			bin,
			args,
			{ timeout: timeoutMs, killSignal: 'SIGKILL', windowsHide: true, env: popplerEnv() },
			(err, _out, stderr) => {
				if (err)
					reject(
						new Error(
							`${bin} failed: ${err.message}${stderr ? ` (${String(stderr).trim().slice(0, 200)})` : ''}`
						)
					);
				else resolve();
			}
		);
	});
}

export function createThumbnailer({
	cacheDir,
	concurrency = 3,
	maxQueue = 100,
	timeoutMs = 30_000,
	failureTtlMs = 10 * 60_000,
	bin = 'pdftoppm'
}: ThumbnailerOptions) {
	const inFlight = new Map<string, Promise<string>>();
	const failures = new Map<string, number>();
	const queue: (() => void)[] = [];
	let running = 0;

	async function withSlot<T>(job: () => Promise<T>): Promise<T> {
		if (running < concurrency) running += 1;
		else if (queue.length >= maxQueue) throw new ThumbnailerBusy();
		else await new Promise<void>((resolve) => queue.push(resolve)); // is handed a slot
		try {
			return await job();
		} finally {
			// pass the slot straight to the next in line, so nobody can take it in between
			const next = queue.shift();
			if (next) next();
			else running -= 1;
		}
	}

	async function render(source: ThumbSource, key: string, file: string): Promise<string> {
		mkdirSync(cacheDir, { recursive: true });
		const prefix = path.join(cacheDir, `.${key}.${process.pid}.tmp`);
		try {
			await withSlot(() =>
				run(
					bin,
					[
						'-f',
						'1',
						'-l',
						'1',
						'-jpeg',
						'-jpegopt',
						'quality=82',
						'-scale-to',
						'640',
						'-singlefile',
						source.abs,
						prefix
					],
					timeoutMs
				)
			);
			renameSync(`${prefix}.jpg`, file);
			return file;
		} finally {
			rmSync(`${prefix}.jpg`, { force: true });
		}
	}

	return {
		/** The cached JPEG for this source, rendered first when needed (`cached` false = rendered now). */
		async get(
			source: ThumbSource,
			now = Date.now()
		): Promise<{ file: string; key: string; cached: boolean }> {
			const key = thumbKey(source);
			const file = path.join(cacheDir, `${key}.jpg`);
			if (existsSync(file)) return { file, key, cached: true };

			const failedAt = failures.get(key);
			if (failedAt !== undefined && now - failedAt < failureTtlMs) {
				throw new Error('front page could not be rendered (cached failure)');
			}

			let pending = inFlight.get(key);
			if (!pending) {
				pending = render(source, key, file)
					.catch((err) => {
						if (!(err instanceof ThumbnailerBusy)) failures.set(key, Date.now());
						throw err;
					})
					.finally(() => inFlight.delete(key));
				inFlight.set(key, pending);
			}
			return { file: await pending, key, cached: false };
		},
		/** For tests and diagnostics. */
		stats: () => ({ running, queued: queue.length, inFlight: inFlight.size })
	};
}
