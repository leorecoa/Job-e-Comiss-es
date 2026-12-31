# Branded design system

## Principles

Job e Comissões is an operational tool for barbershops. The visual language is a flat editorial "receipt" aesthetic across the whole application: a light neutral background (`#f7f7f5`) with white surfaces (`#ffffff`), pure black ink (`#14150f`), a single deep bottle-green accent (`#1f4a38`) used only for primary buttons and selected states, soft sage (`#dce7e0`) for selected rows, and thin 1px hairline borders (`#dcdcd8`). Corner radius is 6px. There are no shadows, no glow, no gradients, no glass, no gold, and no dark mode; separation comes from hairlines and whitespace, never elevation.

Typography pairs Archivo 600 with tight tracking for headings, IBM Plex Sans for dense operational reading, and IBM Plex Mono with tabular figures for every number, price, and time. Motion is optional and must communicate state rather than decorate the interface.

## Semantic palette

Tokens live in `styles.css` as the single source of truth: `--bg`, `--surface`, `--surface-muted`, `--ink`, `--ink-strong`, `--muted`, `--line`, `--line-strong`, `--accent`, `--accent-soft`, `--accent-hover`, `--success`, `--danger`, `--warning`, and `--disabled`. The `--color-*` names are aliases pointing at these tokens, never redefining values. Type scale tokens are `--text-12/14/16/20/24/32/44/56`, radii are `--radius-sm/md/lg` (all 6px), `--shadow` is `none`, and `--touch-min` (44px), `--leading-body` (1.6), `--leading-heading` (1.12), and `--tracking-heading` (-0.02em) complete the foundation. Components must consume these meanings instead of spreading color names through JSX.

## Foundations

Base components live in their own files under `components/ui/` (`Button`, `Input`, `Badge`, `Card`, `Skeleton`, `EmptyState`) and are re-exported from `components/ui.tsx`, which also provides `Label`, `Textarea`, `Surface` (historical alias of `Card`), `FieldMessage`, `PageHeader`, `AuthLayout`, `InlineNotice`, and `LoadingState`. `Button` supports `primary`/`secondary`/`ghost`/`danger` variants (plus the historical filled `destructive`), `sm`/`md`/`lg` sizes, and a loading state; `Input` accepts `label`, `hint`, and `error` wired through ARIA; `Skeleton` is decorative (`aria-hidden`) and the containing region announces loading. Props stay close to native HTML, accept `className`, and preserve keyboard behavior. Loading buttons expose `aria-busy`; labels and field messages use native IDs and ARIA relationships.

## Usage rules

- Use one primary action per region; bottle green is reserved for that action and for selected states, with sage behind selected rows.
- Prefer layout, whitespace, and hairlines before adding another surface.
- Use success, warning, and destructive colors only for their semantic state.
- Keep focus-visible styles intact and connect labels, controls, and errors.
- Avoid glassmorphism, decorative gradients, glow, shadows, oversized radii, centered heroes, generic icon-card rows, and cards around every group.
- Numbers, prices, and times always render in IBM Plex Mono with tabular figures; KPI strips and totals read like a receipt, divided by hairlines with a black total row.
- Do not copy competitor identities. Borrowable structure (layout, agenda pattern) never brings another product's color or logo.

## Application

Authentication and owner onboarding share `AuthLayout`: a mobile-first light neutral workspace with an editorial brand column (black Archivo headline, hairline rules, a receipt-like agenda preview), one primary surface, and stable vertical spacing. Async processing uses `LoadingState`; recoverable feedback uses `InlineNotice` with polite or assertive live regions according to severity.

Forms keep labels above controls, required fields explicit, one primary submit action, and messages associated through IDs. Archivo is reserved for page and state titles; all controls and operational copy use IBM Plex Sans. At narrow widths the layout becomes one column without hiding actions, and reduced-motion preferences remove the authentication entrance animation.

The owner operational shell separates navigation from feature content. Desktop uses a persistent light navigation region divided by a hairline, with the active destination filled in black; mobile uses a labelled, dismissible panel and a bottom navigation with the same destinations. Section headers stay compact, and long tenant or account names truncate without changing their accessible text. Feature-specific cards, tables, forms, and loading rules remain owned by their bounded content areas.

Scheduling uses a compact operational toolbar, labelled date and professional controls, and a chronological list rather than a compressed table. Each appointment presents time (IBM Plex Mono), client, service, professional, and a textual status before its actions; soft per-professional color may mark appointments like notes on glass, inside the light and green system. Primary actions remain visually distinct, secondary actions stay quiet, and destructive actions use the destructive token without competing with completion. On mobile, details and actions reflow vertically while retaining 44px touch targets and chronological scanning.

Administrative work belongs in a separate owner workspace rather than ahead of daily operations. Group public presence, readiness, team, and catalog under one short navigation destination, then use labelled in-page links for long forms. Administrative grids must use shrinkable columns; media previews remain proportional, and file controls, URLs, and long names wrap inside the available width. Keep component state and persistence contracts in their existing owners when reorganizing composition.

Public booking follows the same receipt language: a 4-step progress bar, service rows with monospace prices, the selected row in sage, a date strip, a time-slot grid with the chosen slot filled in black, and a full-width bottle-green confirmation button.

Brand surfaces move together: the application opening, favicon and brand mark (light scissors on a bottle-green tile), horizontal logo, share card, installable-app icons, manifest theme and background colors, and the razor asset (`public/navalha.svg`) all carry the same identity, with no surface left on a previous palette. The opening is a single gesture with no text: the official scissors monogram appears on the light neutral page background (`#f7f7f5`), the scissors close exactly once and a two-half curtain with a 1px seam opens (top half up, bottom half down) only once the application is ready — never on a blind timer, and instantly under `prefers-reduced-motion`. Public routes (`/`, `/selos/<token>`, `/book/<slug>`) paint immediately with no opening; application routes, the Android entry (`?origem=app-android`) and authentication returns keep it.
