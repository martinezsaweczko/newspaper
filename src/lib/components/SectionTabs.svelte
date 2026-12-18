<script lang="ts">
	/**
	 * The stand's two sections, set like a newspaper's section heads under the nameplate:
	 * Periódicos (the day's front pages) and Revistas (the rack). Rendered only when there is a
	 * magazine folder.
	 */
	import { resolve } from '$app/paths';

	let { current }: { current: 'periodicos' | 'revistas' | null } = $props();

	const SECTIONS = [
		{ id: 'periodicos', label: 'Periódicos', href: resolve('/') },
		{ id: 'revistas', label: 'Revistas', href: resolve('/revistas') }
	] as const;
</script>

<nav aria-label="Secciones del quiosco" class="mt-1">
	<ul class="flex justify-center gap-8">
		{#each SECTIONS as section (section.id)}
			{@const active = section.id === current}
			<li>
				<a
					href={section.href}
					aria-current={active ? 'page' : undefined}
					class={[
						'flex min-h-11 items-center border-b-2 font-serif text-[18px] leading-tight font-semibold tracking-[-0.01em] transition-colors',
						active
							? 'border-ink text-ink'
							: 'border-transparent text-ink-soft hover:border-hairline hover:text-ink'
					]}
				>
					{section.label}
				</a>
			</li>
		{/each}
	</ul>
</nav>
