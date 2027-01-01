<script lang="ts">
	import PdfReader from '#lib/components/PdfReader.svelte';
	import SaveToBooks from '#lib/components/SaveToBooks.svelte';
	import SiteHeader from '#lib/components/SiteHeader.svelte';
	import { formatIssueDate, formatIssueShort } from '#lib/format/date.ts';
	import { pdfFileName } from '#lib/share-pdf.ts';
	import { resolve } from '$app/paths';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	const pdf = $derived(resolve('/pdf/[id]', { id: data.id }));
	const download = $derived(resolve('/pdf/[id]?download=1', { id: data.id }));
	const magazine = $derived(data.collection === 'magazine');
	const dateline = $derived(formatIssueDate(data.date, data.period));
	const short = $derived(formatIssueShort(data.date, data.period));
	const backIssues = $derived(
		magazine
			? resolve('/revistas/[slug]', { slug: data.slug })
			: resolve('/paper/[slug]', { slug: data.slug })
	);
</script>

<svelte:head>
	<title>{data.masthead}, {dateline} · NewsPaper</title>
</svelte:head>

<div class="mx-auto max-w-[1440px] px-4 sm:px-8">
	<SiteHeader
		user={data.user}
		skipLabel="Saltar a la edición"
		magazines={data.magazines}
		section={data.collection === 'magazine' ? 'revistas' : 'periodicos'}
	/>

	<main id="main" class="pb-24">
		<div
			class="flex flex-col gap-2 border-b border-ink py-3 sm:flex-row sm:items-end sm:justify-between"
		>
			<div>
				<a
					href={backIssues}
					class="-ml-2 inline-flex min-h-11 items-center gap-1 rounded-[6px] px-2 text-[14px] text-ink hover:bg-shelf"
				>
					<span aria-hidden="true">‹</span> Números anteriores
				</a>
				<h1
					class="font-serif text-[26px] leading-tight font-bold tracking-[-0.02em] sm:text-[32px]"
				>
					{data.masthead}
				</h1>
				<p class="text-[14px] text-ink-soft">{dateline} · {data.region}</p>
			</div>
			<div class="flex flex-col sm:items-end">
				<p class="flex gap-4 text-[14px]">
					<a
						href={pdf}
						data-sveltekit-reload
						class="inline-flex min-h-11 items-center text-ink-soft underline-offset-4 hover:text-ink hover:underline sm:min-h-0"
					>
						Abrir en el navegador
					</a>
					<a
						href={download}
						data-sveltekit-reload
						download
						class="inline-flex min-h-11 items-center text-ink underline underline-offset-4 sm:min-h-0"
						aria-label={magazine
							? `Descargar en PDF el número de ${short}`
							: `Descargar en PDF la edición del ${short}`}
					>
						Descargar PDF
					</a>
				</p>
				{#key data.id}
					<SaveToBooks href={download} name={pdfFileName(data.masthead, short)} />
				{/key}
			</div>
		</div>

		{#key data.id}
			<PdfReader src={pdf} label={`${data.masthead}, ${short}`}>
				{#snippet fallback()}
					<p class="text-[14px] text-ink-soft">
						Puedes <a
							href={pdf}
							data-sveltekit-reload
							class="text-ink underline underline-offset-4"
						>
							abrirla con el visor del navegador
						</a>
						o
						<a
							href={download}
							data-sveltekit-reload
							download
							class="text-ink underline underline-offset-4"
						>
							descargarla
						</a>.
					</p>
				{/snippet}
			</PdfReader>
		{/key}
	</main>
</div>
