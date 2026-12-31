<script lang="ts">
	/** The sections of /admin: underline tabs on one hairline, Usuarios carrying the pending queue. */
	import { live } from '#lib/chat/live.svelte.ts';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';

	let {
		current,
		pending = 0
	}: {
		current: 'resumen' | 'lecturas' | 'usuarios' | 'revistas' | 'mensajes' | 'conectados';
		pending?: number;
	} = $props();

	// from the admin layout: is there a magazine folder, and how many titles await a decision
	const magazines = $derived(page.data.magazines === true);
	const unclassified = $derived(Number(page.data.unclassified ?? 0));

	const ALL = [
		{ id: 'resumen', label: 'Resumen', href: resolve('/admin') },
		{ id: 'lecturas', label: 'Lecturas', href: resolve('/admin/lecturas') },
		{ id: 'usuarios', label: 'Usuarios', href: resolve('/admin/usuarios') },
		{ id: 'revistas', label: 'Revistas', href: resolve('/admin/revistas') },
		{ id: 'mensajes', label: 'Mensajes', href: resolve('/admin/mensajes') },
		{ id: 'conectados', label: 'Conectados', href: resolve('/admin/conectados') }
	] as const;
	const SECTIONS = $derived(ALL.filter((s) => s.id !== 'revistas' || magazines));
</script>

<nav aria-label="Administración" class="mt-3 border-b border-hairline">
	<ul class="-mb-px flex gap-5 overflow-x-auto text-[14px]">
		{#each SECTIONS as section (section.id)}
			{@const active = section.id === current}
			<li>
				<a
					href={section.href}
					aria-current={active ? 'page' : undefined}
					class={[
						'flex min-h-11 items-center gap-2 border-b-2 whitespace-nowrap',
						active
							? 'border-ink font-medium text-ink'
							: 'border-transparent text-ink-soft hover:text-ink'
					]}
				>
					{section.label}
					{#if section.id === 'usuarios' && pending > 0}
						<span
							class="min-w-5 flex-none rounded-full bg-ink px-1.5 text-center text-[12px] leading-5 text-on-ink tabular-nums"
						>
							{pending}<span class="sr-only"> pendientes</span>
						</span>
					{/if}
					{#if section.id === 'revistas' && unclassified > 0}
						<span
							class="min-w-5 flex-none rounded-full bg-ink px-1.5 text-center text-[12px] leading-5 text-on-ink tabular-nums"
						>
							{unclassified}<span class="sr-only"> sin clasificar</span>
						</span>
					{/if}
					{#if section.id === 'mensajes' && live.unread > 0}
						<span
							class="min-w-5 flex-none rounded-full bg-ink px-1.5 text-center text-[12px] leading-5 text-on-ink tabular-nums"
						>
							{live.unread}<span class="sr-only"> sin leer</span>
						</span>
					{/if}
				</a>
			</li>
		{/each}
	</ul>
</nav>
