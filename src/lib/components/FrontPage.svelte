<script lang="ts">
	import { resolve } from '$app/paths';
	import { formatIssueShort } from '#lib/format/date.ts';
	import type { Edition } from '#lib/types.ts';

	/**
	 * One edition on the stand or the rack: its rendered front page (a newspaper, 32:45) or cover
	 * (a magazine, 3:4), opening the in-app reader.
	 */
	let {
		edition,
		caption,
		priority = false
	}: {
		edition: Edition;
		/** Text under the page; defaults to the masthead name. */
		caption?: import('svelte').Snippet;
		/** Load eagerly (first row above the fold). */
		priority?: boolean;
	} = $props();

	let failed = $state(false);
	/** Extra tries after an error: the server answers 503 when too many front pages are waiting. */
	const MAX_RETRIES = 2;
	let retries = $state(0);
	let img: HTMLImageElement | undefined = $state();

	// An SSR'd image may fail before hydration attaches onerror.
	$effect(() => {
		if (img && img.complete && img.naturalWidth === 0) failed = true;
	});

	$effect(() => {
		if (!failed || retries >= MAX_RETRIES) return;
		const timer = setTimeout(
			() => {
				retries += 1;
				failed = false;
			},
			5000 * (retries + 1) + Math.random() * 2000
		);
		return () => clearTimeout(timer);
	});

	const magazine = $derived(edition.collection === 'magazine');
	const alt = $derived(
		`Portada de ${edition.masthead}, ${formatIssueShort(edition.date, edition.period)}`
	);
	const backIssues = $derived(
		magazine
			? resolve('/revistas/[slug]', { slug: edition.slug })
			: resolve('/paper/[slug]', { slug: edition.slug })
	);
</script>

<figure class="flex flex-col gap-3">
	<a
		href={resolve('/leer/[id]', { id: edition.id })}
		class="group block rounded-[2px] focus-visible:outline-offset-[6px]"
	>
		<div
			class={[
				'front-page relative overflow-hidden bg-shelf',
				magazine ? 'aspect-[3/4]' : 'aspect-[32/45]'
			]}
		>
			{#if failed}
				<div
					class="flex h-full flex-col items-center justify-center gap-3 bg-sheet px-4 text-center"
				>
					<span class="font-serif text-xl leading-tight font-bold text-ink">
						{edition.masthead}
					</span>
					<span class="text-[13px] text-ink-soft">Portada no disponible. Abre la edición.</span>
					<span class="sr-only">{alt}</span>
				</div>
			{:else}
				<img
					bind:this={img}
					src={resolve('/thumb/[id]', { id: edition.id }) + (retries ? `?r=${retries}` : '')}
					{alt}
					width="640"
					height="900"
					loading={priority ? 'eager' : 'lazy'}
					fetchpriority={priority ? 'high' : 'auto'}
					decoding="async"
					class="h-full w-full object-cover object-top"
					onerror={() => (failed = true)}
				/>
			{/if}
		</div>
	</a>
	<figcaption class="min-w-0">
		{#if caption}
			{@render caption()}
		{:else}
			<a
				href={backIssues}
				class="-my-1 inline-block py-1 font-serif text-[17px] leading-snug font-semibold text-ink underline-offset-4 hover:underline"
				aria-label={`${edition.masthead}, números anteriores`}
			>
				{edition.masthead}
			</a>
		{/if}
	</figcaption>
</figure>
