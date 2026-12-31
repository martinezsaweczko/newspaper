<script lang="ts">
	import AdminNav from '#lib/components/AdminNav.svelte';
	import SiteHeader from '#lib/components/SiteHeader.svelte';
	import { formatDateTime, formatIssueDate } from '#lib/format/date.ts';
	import { countIssues, plural } from '#lib/format/count.ts';
	import { enhance } from '$app/forms';
	import { resolve } from '$app/paths';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	const TABS = [
		{ view: 'adultos', label: 'Solo adultos' },
		{ view: 'todos', label: 'Para todos' },
		{ view: 'sin-clasificar', label: 'Sin clasificar' }
	] as const;

	const EMPTY: Record<(typeof TABS)[number]['view'], string> = {
		adultos: 'Ninguna revista está marcada solo para adultos.',
		todos: 'Ninguna revista está marcada para todos los lectores.',
		'sin-clasificar':
			'Todas las revistas están clasificadas. Las nuevas aparecen aquí hasta que la IA responde.'
	};

	type Row = (typeof data.rows)[number];

	/** Spanish sets a no-break space before %. */
	const NBSP = String.fromCharCode(160);

	/** Where the title stands now, and who put it there. */
	function state(row: Row): string {
		if (row.adult === null) return 'Sin clasificar: oculta sin permiso +18';
		const by = row.source === 'admin' ? 'decidido por la administración' : 'según la IA';
		return `${row.adult ? 'Solo adultos' : 'Para todos'}, ${by}`;
	}

	/** The AI's last word on the title. */
	function aiLine(row: Row): string {
		const ai = row.ai;
		if (!ai) return data.aiEnabled ? 'La IA todavía no la ha mirado.' : 'Sin IA: decide tú.';
		if (ai.error) return `La IA no respondió (${ai.error}). Lo volverá a intentar.`;
		const verdict = ai.adult ? 'para adultos' : 'para todos';
		return `IA: ${verdict}, ${ai.confidence ?? 0}${NBSP}% de confianza. «${ai.reason ?? ''}»`;
	}

	type Choice = { value: 'si' | 'no'; label: string };

	/** Issues of an open title that readers without +18 do not get yet. */
	const pendingLine = (n: number) =>
		n === 1
			? '1 número por revisar: oculto sin permiso +18.'
			: `${n} números por revisar: ocultos sin permiso +18.`;

	/**
	 * Classified (by the AI or an admin): the way to the other side. Unclassified: both. A title
	 * for everyone with issues held back can also let those out.
	 */
	function choicesFor(row: Row): Choice[] {
		if (row.adult === null) {
			return [
				{ value: 'si', label: 'Solo adultos' },
				{ value: 'no', label: 'Para todos' }
			];
		}
		return row.adult
			? [{ value: 'no', label: 'Pasar a para todos' }]
			: [
					...(row.held.flagged.length > 0
						? [{ value: 'no' as const, label: 'Mostrar todos los números' }]
						: []),
					{ value: 'si', label: 'Pasar a solo adultos' }
				];
	}
</script>

<svelte:head>
	<title>Revistas · Administración · NewsPaper</title>
</svelte:head>

<div class="mx-auto max-w-[1440px] px-4 sm:px-8">
	<SiteHeader user={data.user} skipLabel="Saltar a las revistas" />
	<AdminNav current="revistas" pending={data.pending} />

	<main id="main" class="pb-24">
		<div
			class="flex flex-col gap-1 border-b border-ink py-3 sm:flex-row sm:items-baseline sm:justify-between sm:gap-6"
		>
			<h1 class="font-serif text-[24px] leading-tight font-semibold sm:text-[30px]">Revistas</h1>
			<p class="text-[14px] text-ink-soft tabular-nums">
				{plural(data.counts.adultos, 'revista solo para adultos', 'revistas solo para adultos')}
			</p>
		</div>

		<p class="mt-3 max-w-[72ch] text-[14px] text-ink-soft">
			{data.aiEnabled
				? 'La IA revisa cada número por el texto de sus primeras páginas: si uno es para adultos, la revista entera pasa a solo adultos. Si no estás de acuerdo, cámbiala: tu decisión vale para los números que ya están, y la IA solo revisa los que lleguen después.'
				: 'No hay IA configurada (AI_BASE_URL): clasifica tú cada título nuevo.'} Lo que está sin clasificar
			solo lo ve quien tiene permiso +18. Quién puede ver las de adultos se elige en
			<a
				class="text-ink underline underline-offset-4"
				href={resolve('/admin/usuarios?vista=aprobados')}
			>
				Usuarios
			</a>.
		</p>

		<nav aria-label="Clasificación de las revistas" class="mt-4 flex flex-wrap gap-1">
			{#each TABS as tab (tab.view)}
				{@const active = tab.view === data.view}
				<a
					href={resolve(`/admin/revistas?vista=${tab.view}`)}
					aria-current={active ? 'page' : undefined}
					class={[
						'flex min-h-11 items-center gap-2 rounded-[6px] px-3 text-[14px]',
						active ? 'bg-shelf font-medium text-ink' : 'text-ink-soft hover:text-ink'
					]}
				>
					{tab.label}
					<span
						class={[
							'min-w-6 rounded-full px-1.5 text-center text-[12px] leading-5 tabular-nums',
							tab.view === 'sin-clasificar' && data.counts['sin-clasificar'] > 0
								? 'bg-ink text-on-ink'
								: 'border border-hairline text-ink-soft'
						]}
					>
						{data.counts[tab.view]}<span class="sr-only">
							{data.counts[tab.view] === 1 ? 'revista' : 'revistas'}
						</span>
					</span>
				</a>
			{/each}
		</nav>

		<div aria-live="polite" class="mt-4 min-h-6 text-[14px]">
			{#if form?.message}
				<p class="font-medium text-error">{form.message}</p>
			{:else if data.notice}
				<p class="text-ink">{data.notice}</p>
			{/if}
		</div>

		{#if data.rows.length === 0}
			<p class="mt-4 max-w-[60ch] border-t border-hairline pt-4 text-base text-ink-soft">
				{EMPTY[data.view]}
			</p>
		{:else}
			<ul class="mt-2 border-t border-ink">
				{#each data.rows as row (row.slug)}
					<li
						class="grid grid-cols-[54px_minmax(0,1fr)] gap-x-4 gap-y-3 border-b border-hairline py-4 md:grid-cols-[54px_minmax(0,1fr)_minmax(0,1.3fr)_auto] md:items-center md:gap-x-6"
					>
						<div class="aspect-[3/4] w-[54px] overflow-hidden bg-shelf">
							{#if row.latest}
								<img
									src={resolve('/thumb/[id]', { id: row.latest.id })}
									alt=""
									width="54"
									height="72"
									loading="lazy"
									decoding="async"
									class="h-full w-full object-cover object-top"
								/>
							{/if}
						</div>
						<div class="min-w-0">
							<p class="truncate font-serif text-[17px] font-semibold">
								{#if row.latest}
									<a
										class="underline-offset-4 hover:underline"
										href={resolve('/revistas/[slug]', { slug: row.slug })}
									>
										{row.name}
									</a>
								{:else}
									{row.name}
								{/if}
							</p>
							<p class="text-[13px] text-ink-soft tabular-nums">
								{#if row.latest}
									{countIssues(row.issues)} · último: {formatIssueDate(
										row.latest.date,
										row.latest.period
									)}
								{:else}
									Ya no tiene números en la carpeta
								{/if}
							</p>
						</div>
						<div class="col-span-2 min-w-0 md:col-span-1">
							<p class="text-[14px] font-medium text-ink">{state(row)}</p>
							<p class="text-[13px] text-ink-soft">{aiLine(row)}</p>
							{#if row.adult === false && row.held.pending > 0}
								<p class="text-[13px] text-ink-soft tabular-nums">
									{pendingLine(row.held.pending)}
								</p>
							{/if}
							{#if row.held.flagged.length > 0}
								<p class="text-[13px] text-ink-soft tabular-nums">
									{row.adult === false
										? 'Ocultos sin permiso +18, para adultos según la IA:'
										: 'Para adultos según la IA:'}
									{#each row.held.flagged.slice(0, 6) as issue, i (issue.id)}{i > 0 ? ', ' : ' '}<a
											class="text-ink underline underline-offset-4"
											href={resolve('/leer/[id]', { id: issue.id })}
										>
											{formatIssueDate(issue.date, issue.period)}
										</a>{/each}{row.held.flagged.length > 6
										? ` y ${row.held.flagged.length - 6} más`
										: ''}
								</p>
							{/if}
							{#if row.reviewedAt}
								<p class="text-[13px] text-ink-soft tabular-nums">
									Decidido el {formatDateTime(row.reviewedAt)}
								</p>
							{/if}
						</div>
						<div class="col-span-2 flex flex-wrap gap-2 md:col-span-1 md:justify-end">
							{#each choicesFor(row) as choice (choice.value)}
								<form method="POST" use:enhance>
									<input type="hidden" name="slug" value={row.slug} />
									<input type="hidden" name="vista" value={data.view} />
									<button
										type="submit"
										name="adulto"
										value={choice.value}
										aria-label={`${choice.label}: ${row.name}`}
										class="h-11 cursor-pointer rounded-[6px] border border-control px-4 text-[14px] font-medium whitespace-nowrap text-ink hover:bg-shelf"
									>
										{choice.label}
									</button>
								</form>
							{/each}
						</div>
					</li>
				{/each}
			</ul>
		{/if}
	</main>
</div>
