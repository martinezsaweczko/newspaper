<script lang="ts">
	import FrontPage from '#lib/components/FrontPage.svelte';
	import { SHELF_GRID, shelfSpan } from '#lib/components/shelf.ts';
	import SiteHeader from '#lib/components/SiteHeader.svelte';
	import { formatCompactDate, formatIssueDate } from '#lib/format/date.ts';
	import { countIssues, countMagazines, rackSummary } from '#lib/format/count.ts';
	import { resolve } from '$app/paths';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	let form: HTMLFormElement | undefined = $state();
	let timer: ReturnType<typeof setTimeout> | undefined;
	function submitSoon(delay = 0) {
		clearTimeout(timer);
		timer = setTimeout(() => form?.requestSubmit(), delay);
	}

	const summary = $derived(
		rackSummary({ shown: data.shown, titles: data.titles, fresh: data.fresh, q: data.q })
	);
	// eager-load roughly the first screen of covers
	const eagerIds = $derived(
		new Set(
			data.months
				.flatMap((m) => m.items)
				.slice(0, 6)
				.map((i) => i.latest.id)
		)
	);
</script>

<svelte:head>
	<title>Revistas · NewsPaper</title>
</svelte:head>

<div class="mx-auto max-w-[1440px] px-4 sm:px-8">
	<SiteHeader
		user={data.user}
		skipLabel="Saltar a las revistas"
		magazines={data.magazines}
		section="revistas"
	/>

	<main id="main" class="pb-24">
		<!-- The title row carries the search: one row, no lone field under it. -->
		<div
			class="flex flex-col gap-3 border-b border-ink py-3 sm:flex-row sm:items-center sm:justify-between sm:gap-6"
		>
			<div class="flex flex-col gap-1 sm:flex-row sm:items-baseline sm:gap-4">
				<h1
					class="font-serif text-[24px] leading-tight font-semibold tracking-[-0.01em] sm:text-[30px]"
				>
					Revistas
				</h1>
				{#if data.titles > 0}
					<p class="text-[14px] text-ink-soft tabular-nums">
						{summary}{#if data.q}&nbsp;· <a
								class="text-ink underline underline-offset-4"
								href={resolve('/revistas')}
							>
								Ver todas
							</a>{/if}
					</p>
				{/if}
			</div>
			{#if data.titles > 0}
				<form
					bind:this={form}
					method="GET"
					action="/revistas"
					data-sveltekit-keepfocus
					data-sveltekit-noscroll
					data-sveltekit-replacestate
					class="flex"
					role="search"
					aria-label="Buscar una revista"
				>
					<label class="sr-only" for="q">Buscar una revista</label>
					<input
						id="q"
						name="q"
						type="search"
						value={data.q}
						placeholder="Buscar una revista…"
						autocomplete="off"
						spellcheck="false"
						maxlength="80"
						class="h-11 w-full min-w-0 rounded-[6px] border border-control bg-sheet px-3 text-base text-ink placeholder:text-ink-soft sm:w-[300px] sm:text-[14px]"
						oninput={() => submitSoon(300)}
					/>
					<noscript>
						<button
							type="submit"
							class="ml-2 h-11 rounded-[6px] bg-ink px-4 text-[14px] font-medium text-on-ink"
						>
							Buscar
						</button>
					</noscript>
				</form>
			{/if}
		</div>

		{#if data.titles === 0}
			<section class="mt-12 max-w-[60ch]" aria-labelledby="empty-title">
				<h2 id="empty-title" class="font-serif text-[24px] leading-tight font-semibold">
					Todavía no hay revistas
				</h2>
				<p class="mt-3 text-base leading-relaxed text-ink">
					Las revistas aparecen aquí en cuanto sus PDF llegan a la carpeta y se clasifican: cada una
					por la portada de su último número, bajo el mes de ese número.
				</p>
			</section>
		{:else}
			<p class="sr-only" aria-live="polite">Mostrando {summary}</p>

			{#if data.months.length === 0}
				<section class="mt-6 border-t-[3px] border-ink pt-4" aria-labelledby="none-title">
					<h2 id="none-title" class="font-serif text-[24px] leading-tight font-semibold">
						Ninguna revista coincide
					</h2>
					<p class="mt-2 text-base text-ink">
						No hay ninguna revista llamada «{data.q}» entre las {countMagazines(data.titles)} del quiosco.
						<a class="underline underline-offset-4" href={resolve('/revistas')}>
							Ver todas las revistas
						</a>
					</p>
				</section>
			{/if}

			<div class={[SHELF_GRID, 'mt-6 gap-y-14']}>
				{#each data.months as group (group.month)}
					{@const headingId = `mes-${group.month.slice(0, 7)}`}
					<section
						class={[shelfSpan(group.items.length), 'grid grid-cols-subgrid content-start']}
						aria-labelledby={headingId}
					>
						<div
							class="col-span-full flex flex-wrap items-baseline justify-between gap-x-4 border-t-[3px] border-ink pt-2"
						>
							<h2
								id={headingId}
								class="font-serif text-[22px] leading-tight font-semibold tracking-[-0.01em] sm:text-[24px]"
							>
								{formatIssueDate(group.month, 'month')}
							</h2>
							<span class="text-[14px] text-ink-soft tabular-nums">
								{countMagazines(group.items.length)}
							</span>
						</div>
						<ul class="col-span-full mt-5 grid grid-cols-subgrid gap-y-8 sm:gap-y-10">
							{#each group.items as item (item.latest.id)}
								{@const edition = item.latest}
								<li class="min-w-0">
									<FrontPage {edition} priority={eagerIds.has(edition.id)}>
										{#snippet caption()}
											<p class="flex items-baseline gap-2">
												<a
													href={resolve('/revistas/[slug]', { slug: edition.slug })}
													class="-my-1 inline-block min-w-0 py-1 font-serif text-[17px] leading-snug font-semibold text-ink underline-offset-4 hover:underline"
													aria-label={`${edition.masthead}, números anteriores`}
												>
													{edition.masthead}
												</a>
												{#if item.fresh}
													<span
														class="flex-none rounded-[4px] border border-ink px-1.5 text-[12px] leading-[18px] font-medium text-ink"
													>
														Nuevo
													</span>
												{/if}
											</p>
											<p class="text-[13px] text-ink-soft tabular-nums">
												{edition.period === 'day'
													? `${formatCompactDate(edition.date)} · ${countIssues(item.issues)}`
													: countIssues(item.issues)}
											</p>
										{/snippet}
									</FrontPage>
								</li>
							{/each}
						</ul>
					</section>
				{/each}
			</div>
		{/if}
	</main>
</div>
