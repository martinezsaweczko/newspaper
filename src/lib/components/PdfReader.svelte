<script lang="ts">
	import { DecoderFactory } from '#lib/pdf-decoders.ts';
	import type {
		PDFDocumentLoadingTask,
		PDFDocumentProxy,
		PDFPageProxy,
		RenderTask
	} from 'pdfjs-dist';
	import { onMount, tick } from 'svelte';

	/**
	 * Renders a PDF in the page with pdf.js: one canvas per page, drawn only while it is near the
	 * viewport (and freed when it leaves, so a 100-page edition does not hold 100 bitmaps). Only the
	 * parts of the file those pages need are downloaded, as the reader scrolls.
	 */
	let {
		src,
		label,
		fallback
	}: {
		/** Same-origin URL of the PDF (`/pdf/[id]`). */
		src: string;
		/** Accessible name of the pages region, e.g. "El País, 17/11/2026". */
		label: string;
		/** Shown when pdf.js cannot open the file: links to the browser viewer and the download. */
		fallback: import('svelte').Snippet;
	} = $props();

	const MAX_WIDTH = 1100; // px at 100 %: a broadsheet page fills a laptop screen without zooming
	const ZOOMS = [0.5, 0.75, 1, 1.25, 1.5, 2, 3];

	const SETTLE_MS = 150; // draw after no page has come near for this long: a fast scroll skips pages
	const STALL_MS = 30_000; // pages waiting and nothing received for this long: offer a retry

	let status: 'loading' | 'ready' | 'error' = $state('loading');
	/** A page failed to load, or nothing has arrived for STALL_MS: shows the retry bar. */
	let failed = $state(false);
	let stalled = $state(false);
	let pageCount = $state(0);
	let current = $state(1);
	let zoomIndex = $state(ZOOMS.indexOf(1));
	let frameWidth = $state(0);
	/** Height/width of each page; page 1's until a page reports its own. */
	let ratios: number[] = $state([]);

	const zoom = $derived(ZOOMS[zoomIndex]);
	const pageWidth = $derived(Math.max(200, Math.round(Math.min(frameWidth, MAX_WIDTH) * zoom)));

	let doc: PDFDocumentProxy | null = null;
	let loading: PDFDocumentLoadingTask | null = null;
	let settling: ReturnType<typeof setTimeout> | undefined;
	let attempt = 0; // bumped by every open and by unmount: an older one must not touch the state
	let lastData = 0; // when the last piece of the file arrived
	let list: HTMLOListElement | undefined = $state();
	const slotAt = (index: number) => list?.children[index] as HTMLElement | undefined;
	const canvasAt = (index: number) => slotAt(index)?.querySelector('canvas') ?? undefined;
	// Render bookkeeping, deliberately not reactive: nothing in the markup reads it.
	/* eslint-disable svelte/prefer-svelte-reactivity */
	const tasks = new Map<number, RenderTask>();
	const pages = new Map<number, PDFPageProxy>(); // drawn or being drawn
	const turns = new Map<number, symbol>(); // the latest unfinished draw of each page
	const near = new Set<number>();
	const drawnAt = new Map<number, number>(); // page → width it was drawn at
	/* eslint-enable svelte/prefer-svelte-reactivity */

	onMount(() => {
		void open();
		const watchdog = setInterval(() => {
			const waiting = status === 'loading' || turns.size > 0;
			stalled = waiting && Date.now() - lastData > STALL_MS;
		}, 2000);

		return () => {
			clearInterval(watchdog);
			clearTimeout(settling);
			close();
		};
	});

	function close() {
		attempt++;
		for (const t of tasks.values()) t.cancel();
		tasks.clear();
		turns.clear();
		pages.clear();
		doc = null;
		void loading?.destroy();
		loading = null;
	}

	/**
	 * Opens the PDF; again after a failure. pdf.js never repeats a request that failed, so a retry
	 * needs a new document. The pages already drawn, and the scroll position, stay.
	 */
	async function open() {
		close();
		const mine = attempt;
		failed = stalled = false;
		lastData = Date.now();
		try {
			const pdfjs = await import('pdfjs-dist');
			const worker = await import('pdfjs-dist/build/pdf.worker.min.mjs?url');
			if (mine !== attempt) return;
			pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
			loading = pdfjs.getDocument({
				url: src,
				// 1 MB pieces: a page in a few requests instead of dozens of the 64 KB default
				rangeChunkSize: 1 << 20,
				// Fetch only what the pages on screen need. Both are required: streaming alone would
				// still download the whole file, on a request that competes with the pages.
				disableAutoFetch: true,
				disableStream: true,
				BinaryDataFactory: DecoderFactory
			});
			loading.onProgress = () => {
				if (mine === attempt) lastData = Date.now();
			};
			const loaded = await loading.promise;
			if (mine !== attempt) return;
			if (pageCount === 0) {
				const first = await loaded.getPage(1);
				if (mine !== attempt) return;
				const vp = first.getViewport({ scale: 1 });
				ratios = Array.from({ length: loaded.numPages }, () => vp.height / vp.width);
				pageCount = loaded.numPages;
			}
			doc = loaded;
			status = 'ready';
			for (const index of near) void draw(index);
		} catch (err) {
			if (mine !== attempt) return;
			console.warn('[reader] could not open the PDF', err);
			if (pageCount === 0) status = 'error';
			else failed = true;
		}
	}

	async function draw(index: number) {
		const canvas = canvasAt(index);
		const source = doc;
		if (!source || !canvas || drawnAt.get(index) === pageWidth) return;
		tasks.get(index)?.cancel();
		const width = pageWidth;
		const turn = Symbol();
		if (turns.size === 0) lastData = Date.now();
		turns.set(index, turn);
		// Scrolled away, zoomed, or reopened while waiting: another draw owns the canvas, or none
		const stale = () => turns.get(index) !== turn || width !== pageWidth;
		let render: RenderTask | undefined;
		try {
			const page = await source.getPage(index + 1);
			if (stale()) return;
			pages.set(index, page);
			const base = page.getViewport({ scale: 1 });
			const ratio = base.height / base.width;
			if (Math.abs(ratios[index] - ratio) > 0.001) ratios[index] = ratio;
			const dpr = Math.min(window.devicePixelRatio || 1, 2);
			const viewport = page.getViewport({ scale: (width / base.width) * dpr });
			canvas.width = Math.floor(viewport.width);
			canvas.height = Math.floor(viewport.height);
			render = page.render({ canvas, viewport });
			tasks.set(index, render);
			await render.promise;
			if (!stale()) drawnAt.set(index, width);
		} catch (err) {
			// a stale draw was cancelled by a zoom change, a retry or by scrolling away
			if (stale()) return;
			console.warn(`[reader] could not draw page ${index + 1}`, err);
			failed = true;
		} finally {
			if (render && tasks.get(index) === render) tasks.delete(index);
			if (turns.get(index) === turn) turns.delete(index);
		}
	}

	function release(index: number) {
		turns.delete(index);
		tasks.get(index)?.cancel();
		tasks.delete(index);
		drawnAt.delete(index);
		pages.get(index)?.cleanup(); // its decoded images
		pages.delete(index);
		const canvas = canvasAt(index);
		if (canvas) {
			canvas.width = 0;
			canvas.height = 0;
		}
	}

	/** Draw the pages near the viewport once the scroll settles. */
	function approach(index: number) {
		near.add(index);
		clearTimeout(settling);
		settling = setTimeout(() => {
			for (const i of near) if (!turns.has(i)) void draw(i);
		}, SETTLE_MS);
	}

	// Draw the pages near the viewport; free the rest.
	$effect(() => {
		if (!list || pageCount === 0) return;
		const observer = new IntersectionObserver(
			(entries) => {
				for (const entry of entries) {
					const index = Number((entry.target as HTMLElement).dataset.index);
					if (entry.isIntersecting) {
						approach(index);
					} else {
						near.delete(index);
						release(index);
					}
				}
			},
			{ rootMargin: '150% 0px' }
		);
		for (const slot of list.children) observer.observe(slot);
		return () => observer.disconnect();
	});

	// The page counter: the page crossing the middle of the screen.
	$effect(() => {
		if (!list || pageCount === 0) return;
		const observer = new IntersectionObserver(
			(entries) => {
				for (const entry of entries) {
					if (entry.isIntersecting) {
						current = Number((entry.target as HTMLElement).dataset.index) + 1;
					}
				}
			},
			{ rootMargin: '-50% 0px -50% 0px' }
		);
		for (const slot of list.children) observer.observe(slot);
		return () => observer.disconnect();
	});

	// Redraw what is on screen after a zoom or a resize.
	$effect(() => {
		void pageWidth;
		for (const index of near) void draw(index);
	});

	/** Zoom, keeping the same spot of the current page under the top of the screen. */
	async function setZoom(next: number) {
		const anchor = slotAt(current - 1);
		const before = anchor?.getBoundingClientRect();
		const fraction = before ? -before.top / before.height : 0;
		zoomIndex = Math.max(0, Math.min(ZOOMS.length - 1, next));
		await tick();
		if (!anchor || !before) return;
		const after = anchor.getBoundingClientRect();
		window.scrollBy({ top: after.top + fraction * after.height, behavior: 'instant' });
	}
</script>

{#if (failed || stalled) && status !== 'error'}
	<div
		class="fixed inset-x-0 bottom-0 z-20 flex items-center justify-center gap-4 border-t border-hairline bg-paper px-4 py-2"
		role="alert"
	>
		<p class="text-[14px] text-ink">
			{failed ? 'No se han podido cargar algunas páginas.' : 'La descarga se ha detenido.'}
		</p>
		<button
			type="button"
			class="min-h-11 cursor-pointer text-[14px] text-ink underline underline-offset-4"
			onclick={() => void open()}
		>
			Reintentar
		</button>
	</div>
{/if}

{#if status === 'ready'}
	<div
		class="sticky top-0 z-10 -mx-4 flex items-center justify-between gap-3 border-b border-hairline bg-paper/95 px-4 py-1.5 backdrop-blur-sm sm:-mx-8 sm:px-8"
	>
		<p class="text-[14px] text-ink-soft tabular-nums" aria-live="polite">
			Página <span class="text-ink">{current}</span> de {pageCount}
		</p>
		<div class="flex items-center gap-1" role="group" aria-label="Zoom">
			<button
				type="button"
				class="min-h-11 min-w-11 cursor-pointer rounded-[6px] text-[18px] text-ink hover:bg-shelf disabled:cursor-default disabled:opacity-40"
				onclick={() => setZoom(zoomIndex - 1)}
				disabled={zoomIndex === 0}
				aria-label="Reducir"
			>
				−
			</button>
			<button
				type="button"
				class="min-h-11 min-w-16 cursor-pointer rounded-[6px] px-2 text-[14px] text-ink tabular-nums hover:bg-shelf"
				onclick={() => setZoom(ZOOMS.indexOf(1))}
				aria-label="Ajustar al ancho"
			>
				{Math.round(zoom * 100)} %
			</button>
			<button
				type="button"
				class="min-h-11 min-w-11 cursor-pointer rounded-[6px] text-[18px] text-ink hover:bg-shelf disabled:cursor-default disabled:opacity-40"
				onclick={() => setZoom(zoomIndex + 1)}
				disabled={zoomIndex === ZOOMS.length - 1}
				aria-label="Ampliar"
			>
				+
			</button>
		</div>
	</div>
{/if}

<div bind:clientWidth={frameWidth} class="w-full">
	{#if status === 'loading'}
		<div class="flex min-h-[50vh] flex-col items-center justify-center gap-4 text-center">
			<p class="font-serif text-[22px] font-semibold text-ink">Cargando la edición…</p>
			<div
				class="h-1.5 w-64 max-w-full overflow-hidden rounded-full bg-hairline"
				aria-hidden="true"
			>
				<div class="h-full w-1/3 animate-pulse bg-ink"></div>
			</div>
		</div>
	{:else if status === 'error'}
		<div class="flex min-h-[40vh] flex-col items-center justify-center gap-3 text-center">
			<p class="font-serif text-[22px] font-semibold text-ink">
				No se ha podido mostrar la edición.
			</p>
			{@render fallback()}
		</div>
	{:else}
		<section class="overflow-x-auto py-6" aria-label={label}>
			<ol bind:this={list} class="mx-auto flex w-max min-w-full flex-col items-center gap-6">
				{#each ratios as ratio, i (i)}
					<li
						data-index={i}
						class="front-page relative bg-sheet"
						style:width={`${pageWidth}px`}
						style:height={`${Math.round(pageWidth * ratio)}px`}
					>
						<!-- Behind the canvas, which is transparent until its page is drawn -->
						<span
							class="absolute inset-0 flex items-center justify-center text-[14px] text-ink-soft"
							aria-hidden="true"
						>
							Cargando página {i + 1}…
						</span>
						<canvas class="relative block h-full w-full" aria-label={`Página ${i + 1}`}></canvas>
					</li>
				{/each}
			</ol>
		</section>
	{/if}
</div>
