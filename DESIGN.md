# DESIGN.md — NewsPaper ("The stand")

The source of truth for how the app looks. Tokens live in `src/routes/layout.css`; components use
only the Tailwind names mapped from them. Directed with the design-taste-frontend skill (app-screen
run, style **Achromatic ledger**, seed 1636931064), adapted to a newspaper.

## Idea

The app's chrome is a newspaper's top fold. The product name is set as a nameplate over a double
rule, the selected day is the dateline (`Martes, 17 de noviembre de 2026`, the page's `h1`; UI copy is Spanish), and every
region is a column head (a heavy ink rule, the region name, a count) standing over its shelf of
front pages. The front pages are the only pictures and the biggest thing on every screen; the
interface around them stays ink on newsprint.

## The one question per screen

| Screen             | Question                                  | Answered by                                          |
| ------------------ | ----------------------------------------- | ---------------------------------------------------- |
| `/`                | What is on the stand today?               | Front pages grouped by region, Nacional first        |
| `/paper/[slug]`    | What back issues of this paper are there? | Its front pages, newest first, with a download link  |
| `/revistas`        | Which magazines are there, and which new? | Each title's newest cover under its month, «Nuevo»   |
| `/revistas/[slug]` | What issues of this magazine are there?   | Its covers, newest first, captioned by month         |
| `/login`           | Who are you?                              | The Google buttons, then the admin form              |
| `/pendiente`       | Can I read yet?                           | The pending notice, sign-out and the privacy notice  |
| `/privacidad`      | What does the stand keep about me?        | The privacy policy as one reading column             |
| `/condiciones`     | What may I do with the papers?            | The terms as one reading column                      |
| `/admin/usuarios`  | Who is waiting to be let in?              | Accounts by status (Pendientes first) with actions   |
| `/admin`           | Who is reading what lately?               | Openings today / 7 / 30 days, top papers and readers |
| `/admin/lecturas`  | Who opened which edition, and when?       | The filtered reading log, 50 per page, and its CSV   |
| `/admin/revistas`  | Which titles are for adults?              | Titles by state with the AI's answer; overrule one   |

## Colour

Achromatic: no brand hue in the chrome. One ground, one ink, the ink as the primary action.

| Token          | Light      | Dark      | Use                                                     |
| -------------- | ---------- | --------- | ------------------------------------------------------- |
| `--t-paper`    | `#f3f2ef`  | `#141312` | Page ground (newsprint, low-chroma stone)               |
| `--t-sheet`    | `#fbfaf7`  | `#1c1b19` | Fields, the unavailable-front-page card                 |
| `--t-shelf`    | `#e8e6e0`  | `#24231f` | Front page while loading, hover on quiet links          |
| `--t-ink`      | `#141414`  | `#ecebe6` | Text, rules, the primary button                         |
| `--t-ink-soft` | `#5b5954`  | `#a6a39b` | Counts, secondary notes (4.5:1 or better)               |
| `--t-hairline` | `#d6d3cb`  | `#34322e` | Quiet separators                                        |
| `--t-control`  | `#a8a49a`  | `#6b6861` | Field borders (3:1 against the field)                   |
| `--t-on-ink`   | `#fafafa`  | `#141312` | Text on an ink fill                                     |
| `--t-signal`   | `#1d5fbf`  | `#7eaaf5` | The one hue: the focus ring                             |
| `--t-error`    | `#a3201c`  | `#ff8c84` | Login error text                                        |
| `--t-online`   | `#1e8449`  | `#5cc98a` | Presence dot: online                                    |
| `--t-offline`  | `#b3261e`  | `#ff7a70` | Presence dot: offline                                   |
| `--t-shadow`   | `20 18 12` | `0 0 0`   | RGB of the paper shadow                                 |
| `--t-page-dim` | `1`        | `0.9`     | Brightness of front pages (dimmed a little in the dark) |

Rules:

- Never hard-code a colour in a component; add a token with a light and a dark value instead.
  (`app.html` repeats `--t-paper` for `theme-color`; keep them in sync.)
- Colour stays under 1% of the screen: the focus ring only. The front pages bring their own.
  One exception, from the app-screen rules: on `/admin` the main data element (the bars of
  "Periódicos más leídos") carries `--t-signal`; everything else on the dashboard stays ink.
- Second exception: the presence dots (8-10px, green online / red offline) are status, not
  decoration. They are never alone: the words next to them say the same ("Administración en
  línea", "Desconectados"), so colour is not the only cue.
- Dark mode follows `prefers-color-scheme`; front pages stay printed paper, slightly dimmed.
- **Brand exception: the Google button.** `GoogleButton.svelte` follows Google's sign-in branding
  guidelines, which fix its colours, so they are taken as given rather than tuned to the stand:
  `--t-google-surface` `#ffffff` / `#131314`, `--t-google-border` `#747775` / `#8e918f`,
  `--t-google-text` `#1f1f1f` / `#e3e3e3` (light / dark), `--t-google-hover` (the text at 8% over
  the surface), and the four logo colours `--t-google-blue` `#4285f4`, `--t-google-green`
  `#34a853`, `--t-google-yellow` `#fbbc05`, `--t-google-red` `#ea4335` (same in both themes). The
  "G" is never recoloured, stretched or reused elsewhere, and these tokens are for that button only.

## Type

Two faces, both self-hosted from npm (`@fontsource-variable/*`), no external requests.

- **Newsreader** (serif, optical size axis): nameplate (800, opsz 72, tracking -0.035em), the
  dateline `h1` (600, 24-30px), region heads `h2` (600, 22-24px), masthead captions (600, 17px).
- **Geist** (sans): controls, counts and notes at 13-16px; `tabular-nums` on dates and counts.
- Sentence case everywhere. No tracked capitals, no eyebrows, no monospace.
- Fields are 16px on phones (no iOS zoom), 14px from `sm` up.

## Layout

- One centred column, max 1440px, 16px gutters on phones and 32px from `sm`.
- **The shelf grid** (`src/lib/components/shelf.ts`): 2 / 3 / 4 / 5 columns (base, `md`, `lg`,
  `xl`). A region spans as many columns as it has papers (capped per row) and lays its papers on a
  `subgrid`, so small regions stand side by side and every front page lines up with the others.
- Front pages are `32 / 45`, cropped from the top (`object-cover object-top`), square corners.
- Rules are ink and they are the newspaper's own: the nameplate's double rule (3px + 1px), the
  dateline's 1px rule, a 3px rule over every region head. No other lines except field borders.

## Components

- `Nameplate.svelte` — the wordmark and its double rule (`stand` size on app pages, `cover` on login).
- `SiteHeader.svelte` — skip link, "Private newsstand", the signed-in user, Administración (admins)
  and Sign out.
- `SectionTabs.svelte` — only with a magazine folder: «Periódicos · Revistas» centred under the
  nameplate, Newsreader 18px, the current one in ink with a 2px ink underline, the other in
  ink-soft. On the stand, the back issues and the reader (by the edition's collection).
- The rack (`/revistas`): the title row carries the count («6 revistas · 2 nuevas») and the
  search on the right. Months are the column heads, the stand's region head (3px ink rule, serif
  `h2` «Diciembre de 2026», count right); covers are 3:4 on the stand grid, captioned by the title
  (link to its issues) with a «Nuevo» outline tag (1px ink, 4px radius, 13px), then «9 dic 2026 ·
  1 número» for weekly issues or just the issue count for monthly ones.
- `ChatWidget.svelte` — readers only: a paper pill in the bottom-right corner ("Mensajes", the
  dot, an ink unread pill) opening a 380px sheet (full width on a phone) with the soft
  `.chat-panel` shadow: "Administración" in Newsreader with the dot and "En línea" / "Desconectada:
  verá tu mensaje al volver", the thread, and a textarea with an ink "Enviar" (Enter sends,
  Shift+Enter breaks the line; the character count shows in the last 200). Escape closes it and
  returns focus to the pill.
- `SoundToggle.svelte` — a 44px speaker button (`aria-pressed`) muting the new-message water drop:
  icon only in the chat panel's header, with "Sonido activado / desactivado" on Mensajes.
- `ChatThread.svelte` — bubbles: mine on the right in ink, theirs on the left on the shelf tone,
  10px radius, the author over the first of a run, the time under each (`09:05` today, else
  `dd/mm/yyyy HH:mm`), "· Visto" under my last one once read.
- `PresenceDot.svelte` — the 8px (sm) or 10px (md) online/offline dot, `aria-hidden`, grey while
  the stream has not answered. In `SiteHeader`, after "Quiosco privado": readers see "Administración
  en línea / desconectada"; admins see "N personas más en línea", linking to Conectados.
- `AccountNotice.svelte` — the page of an account that cannot read (pending, blocked).
- `PrivacyNotice.svelte` — the reading-log notice in small print (`/login`, `/pendiente`), linking
  to `/privacidad`. Under it, and in a small hairline footer on signed-in pages, "Política de
  privacidad · Condiciones del servicio" in 13px grey.
- `LegalPage.svelte` — the frame of `/privacidad` and `/condiciones`: the site header, one centred
  68ch column, the title in Newsreader (28-32px), "Última actualización: dd/mm/yyyy" over a 1px ink
  rule, Geist body at 16-17px / 1.65, section heads in Newsreader 22-24px, and a way back (stand,
  account notice or login, by session) beside the link to the other page.
- `FrontPage.svelte` — the front page linking to the PDF, alt text
  `"Portada de <Masthead>, dd/mm/yyyy"`, masthead caption linking to the back issues. On a render
  failure it becomes a sheet with the masthead set in Newsreader and "Front page unavailable".
- `AdminNav.svelte` — Resumen / Lecturas / Usuarios / Revistas / Mensajes / Conectados as underline
  tabs on one hairline; Usuarios carries the pending count and Revistas the unclassified titles as an
  ink pill (Revistas only with a magazine folder).
- Revistas (`/admin/revistas`): a note on how it works, the Usuarios-style filter pills (Solo
  adultos / Para todos / Sin clasificar, the last with an ink count while any wait). Rows: a 54px
  cover, the title in Newsreader with «N números · último: …», the state in semibold («Solo
  adultos, según la IA» or «…, decidido por la administración») over the AI's answer in grey, then
  one outline button to the other side («Pasar a para todos»; unclassified rows get both choices; a title for everyone with issues held
  back lists them as links and adds «Mostrar todos los números»).
  No filled button: the AI's answer already applies, the screen is for overruling it.
- Usuarios: each approved reader's facts add «Revistas +18: Permitidas / Ocultas» (admins:
  «Todas») and an outline «Permitir +18» / «Ocultar +18».
- Mensajes (`/admin/mensajes`): conversations on the left ("Escribir a" select, then a list with
  dot, name in semibold while unread, compact time, the last line and an ink unread pill), the open
  conversation on the right as a sheet with its own header and reply box; on a phone, one at a
  time with "‹ Conversaciones" back.
- Conectados (`/admin/conectados`): "En línea" and "Desconectados" under region-style heads (3px
  ink rule, serif `h2`, count on the right), rows of dot + name + email (or "Administrador local")
  and an "Admin" outline tag or an "Escribir" link for readers; a note in small grey that it updates itself and keeps no history.
- `ReadingTable.svelte` — the reading log rows (fecha y hora, lector, periódico, región, edición,
  tipo); a reader or newspaper links to the log filtered by it; below `md` each row folds into
  two lines under the reader.
- Dashboard (`/admin`): the KPI strip is one container split by hairlines into three columns
  (Hoy / Últimos 7 días / Últimos 30 días), figures in Newsreader, no tiles or icons; section heads
  reuse the region head (3px ink rule, serif `h2`) with the period right-aligned in grey.
- `SaveToBooks.svelte` — «Guardar en Libros» under the reader's download link, iPhone and iPad only:
  a text link, then «Descargando N %» with «Cancelar», then the ink button «Abrir Compartir».
- `GoogleButton.svelte` — the standard Google button (the 20px four-colour "G", 12px gap, the
  label in Geist 500 since Roboto is not shipped, 48px tall, 6px radius, full width), used on
  `/login` for "Iniciar sesión con Google" and, under "¿No tienes cuenta?", "Registrarse con
  Google" (`?intent=register` asks Google for its account chooser). An "o" between two hairlines
  separates them from the "Acceso de administración" disclosure. Unconfigured on the dev server,
  both show disabled with a hint naming the missing `.env` keys; unconfigured in production they
  are not rendered.
- Buttons: one style, ink fill, 6px radius, 44-48px tall. Quiet actions are text links. The Google
  button is the one exception (above).

## Depth and motion

- Front pages carry a soft paper shadow (the one exception to "no shadows at rest": they are the
  physical objects on the stand) and lift 3px on hover and keyboard focus.
- Nothing performs an entrance. `prefers-reduced-motion` drops the lift.

## Accessibility

- Visible 3px focus ring in `--t-signal`, offset from the element.
- Every control has a label (visually hidden where the form is self-evident), touch targets are
  44px, the result count is announced in a polite live region. A login error is tied to both fields
  (`aria-describedby="login-error"`, `aria-invalid`) and focus returns to the password when the
  username came back filled, else to the username (`autofocus`, so it works without JS).
- Dates are written through `src/lib/format/date.ts` only.
- Counts are written through `src/lib/format/count.ts`: an edition is always a **portada** in a
  count (stand header, region heads, back issues; "periódico" names the masthead). Filtered, the
  header counts the visible set against the day (`3 de 35 portadas · Catalunya · «voz»`) with the
  "Ver todas" reset link beside it.
