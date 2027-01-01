<script lang="ts">
	import { fetchPdf, isAppleMobile, TooLargeError } from '#lib/share-pdf.ts';
	import { onMount } from 'svelte';

	/**
	 * «Guardar en Libros», on iPhone and iPad only: downloads the PDF, then opens the Share menu,
	 * where the reader picks Libros. Two taps, because Safari refuses to open that menu once a
	 * download has used up the first one.
	 */
	let {
		href,
		name
	}: {
		/** The download URL (`/pdf/[id]?download=1`), so the reading log counts a download. */
		href: string;
		/** File name, which Books shows as the title. */
		name: string;
	} = $props();

	let supported = $state(false);
	let step: 'idle' | 'downloading' | 'ready' = $state('idle');
	let percent: number | null = $state(0);
	let problem = $state('');
	let file: File | null = null;
	let abort: AbortController | null = null;

	onMount(() => {
		const probe = new File([], 'a.pdf', { type: 'application/pdf' });
		supported = isAppleMobile(navigator) && !!navigator.canShare?.({ files: [probe] });
		return () => abort?.abort();
	});

	async function download() {
		const mine = (abort = new AbortController());
		step = 'downloading';
		percent = 0;
		problem = '';
		try {
			file = await fetchPdf(href, name, {
				signal: mine.signal,
				onProgress: (f) => (percent = f === null ? null : Math.round(f * 100))
			});
			step = 'ready';
		} catch (err) {
			step = 'idle';
			if (mine.signal.aborted) return;
			console.warn('[books] could not download the PDF', err);
			problem =
				err instanceof TooLargeError
					? 'Es demasiado grande para guardarlo desde aquí. Usa «Descargar PDF».'
					: 'No se ha podido descargar. Inténtalo de nuevo.';
		}
	}

	async function share() {
		if (!file) return;
		problem = '';
		try {
			await navigator.share({ files: [file] });
			file = null; // frees the memory
			step = 'idle';
		} catch (err) {
			// Closing the menu is not a failure: the file stays ready for another tap
			if (err instanceof DOMException && err.name === 'AbortError') return;
			console.warn('[books] could not open the Share menu', err);
			problem = 'No se ha podido abrir el menú Compartir. Inténtalo de nuevo.';
		}
	}
</script>

{#if supported}
	<div class="flex flex-wrap items-center gap-x-4 text-[14px] sm:justify-end">
		{#if step === 'idle'}
			<button
				type="button"
				class="min-h-11 cursor-pointer text-ink underline underline-offset-4"
				onclick={download}
			>
				Guardar en Libros
			</button>
		{:else if step === 'downloading'}
			<span class="text-ink-soft tabular-nums">
				Descargando{percent === null ? '…' : ` ${percent} %`}
			</span>
			<button
				type="button"
				class="min-h-11 cursor-pointer text-ink underline underline-offset-4"
				onclick={() => abort?.abort()}
			>
				Cancelar
			</button>
		{:else}
			<button
				type="button"
				class="min-h-11 cursor-pointer rounded-[6px] bg-ink px-4 font-medium text-paper"
				onclick={share}
			>
				Abrir Compartir
			</button>
		{/if}
		<p class="text-ink-soft" role="status">
			{problem || (step === 'ready' ? 'Descargado. Elige Libros en el menú.' : '')}
		</p>
	</div>
{/if}
