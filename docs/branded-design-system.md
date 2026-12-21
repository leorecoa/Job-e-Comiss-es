# Branded design system

## Principles

Job e Comissões is an operational tool for barbershops. The visual language uses warm graphite and gold across the whole application: a dark graphite background, deep brown surfaces, elevated cards with large figures, cream text, gold as the primary action and active-state color, green for success, and soft terracotta for destructive states. Surfaces are solid, the shadow is warm and quiet, corners are firm, and focus is always visible.

Typography pairs IBM Plex Sans for dense operational reading with Fraunces for short product headings. Motion is optional and must communicate state rather than decorate the interface.

## Semantic palette

Tokens live in `styles.css` as the single source of truth: `--bg`, `--surface`, `--surface-muted`, `--ink`, `--ink-strong`, `--muted`, `--line`, `--line-strong`, `--gold`, `--gold-soft`, `--gold-bright`, `--success`, `--danger`, `--warning`, and `--disabled`. The historical `--color-*` names are aliases pointing at these tokens, never redefining values. Type scale tokens are `--text-12/14/16/20/24/32/44/56`, radii are `--radius-sm/md/lg` (10/16/22px), and `--shadow`, `--touch-min` (44px), `--leading-body` (1.6), `--leading-heading` (1.15), and `--tracking-heading` (-0.03em) complete the foundation. Components must consume these meanings instead of spreading color names through JSX.

## Foundations

Base components live in their own files under `components/ui/` (`Button`, `Input`, `Badge`, `Card`, `Skeleton`, `EmptyState`) and are re-exported from `components/ui.tsx`, which also provides `Label`, `Textarea`, `Surface` (historical alias of `Card`), `FieldMessage`, `PageHeader`, `AuthLayout`, `InlineNotice`, and `LoadingState`. `Button` supports `primary`/`secondary`/`ghost`/`danger` variants (plus the historical filled `destructive`), `sm`/`md`/`lg` sizes, and a loading state; `Input` accepts `label`, `hint`, and `error` wired through ARIA; `Skeleton` is decorative (`aria-hidden`) and the containing region announces loading. Props stay close to native HTML, accept `className`, and preserve keyboard behavior. Loading buttons expose `aria-busy`; labels and field messages use native IDs and ARIA relationships.

## Usage rules

- Use one primary action per region; brass is an accent, not a background default.
- Prefer layout and spacing before adding another surface.
- Use success, warning, and destructive colors only for their semantic state.
- Keep focus-visible styles intact and connect labels, controls, and errors.
- Avoid glassmorphism, decorative gradients, gold glow, oversized radii, and cards around every group.
- Do not copy shadcn/ui themes. It is only a structural reference for small, composable APIs.

## Gradual migration

Authentication and owner onboarding share `AuthLayout`: a mobile-first warm-graphite workspace with one primary surface, a compact product mark, and stable vertical spacing. Async processing uses `LoadingState`; recoverable feedback uses `InlineNotice` with polite or assertive live regions according to severity.

Forms keep labels above controls, required fields explicit, one primary submit action, and messages associated through IDs. Fraunces is reserved for page and state titles; all controls and operational copy use IBM Plex Sans. At narrow widths the layout becomes one column without hiding actions, and reduced-motion preferences remove the authentication entrance animation.

Future PRs should migrate one bounded area at a time, preserve behavior and tests, and remove old page-specific classes only after visual and accessibility review. Dashboard, agenda, finance, and public booking remain unchanged until separately scoped.

The owner operational shell separates navigation from feature content. Desktop uses a persistent charcoal navigation region; mobile uses a labelled, dismissible panel with the same destinations. Active destinations combine `aria-current` with a brass inset marker, section headers stay compact, and long tenant or account names truncate without changing their accessible text. Feature-specific cards, tables, forms, and loading rules remain owned by their bounded content areas.

Scheduling uses a compact operational toolbar, labelled date and professional controls, and a chronological list rather than a compressed table. Each appointment presents time, client, service, professional and a textual status before its actions. Primary actions remain visually distinct, secondary actions stay quiet, and destructive actions use the destructive token without competing with completion. On mobile, details and actions reflow vertically while retaining 44px touch targets and chronological scanning.

Administrative work belongs in a separate owner workspace rather than ahead of daily operations. Group public presence, readiness, team and catalog under one short navigation destination, then use labelled in-page links for long forms. Administrative grids must use shrinkable columns; media previews remain proportional, and file controls, URLs and long names wrap inside the available width. Keep component state and persistence contracts in their existing owners when reorganizing composition.

Redesign stage 1 only establishes tokens and base components; screens are not redesigned yet beyond safe adoption of the shared foundation (focus ring, touch targets, viewport zoom, and reduced motion). Later stages migrate one bounded area at a time.
