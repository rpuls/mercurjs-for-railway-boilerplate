# REBRAND SPEC — BidRoom / Griffin (visible branding only)

Context: Mercur boilerplate repo, three frontends (`admin-panel/`, `vendor-panel/`, `storefront/`).
Read the repo `AGENTS.md` first and obey it.

Brand rules are locked:
- Admin portal = **Griffin** (platform owners + Griffin team).
- Vendor panel = **BidRoom** name in text + **"Powered by Griffin"** attribution always visible.
- Storefront = **BidRoom** name in text + small footer attribution.
- BidRoom has no logo kit yet — text wordmark only. Do NOT invent a BidRoom logo.
- Do not change backend code. Do not rename internal Medusa/Mercur strings in
  settings/help text. Do not remove license notices.
- Work on branch `rebrand-griffin-bidroom`. Commit when done. Do NOT push or merge.

Assets are in `docs/brand-assets/` (Griffin kit, SVG masters):
`griffin-wordmark-white.svg`, `griffin-wordmark-black.svg`,
`griffin-g-white.svg`, `griffin-g-black.svg`,
`griffin-powered-by-white.png`, `griffin-powered-by-black.png`,
`griffin-powered-by-stacked-white.png`, `griffin-powered-by-stacked-black.png`,
`griffin-favicon.ico`.
Copy the ones each app needs into that app's `public/brand/`.

Logo sizing rule: the Griffin wordmark needs height — minimum 42px tall,
target ~72px in the sidebar brand row. Below 42px use the G mark alone.
Never squash, crop, recolor, or add effects. Panels support light/dark:
white asset on dark, black asset on light, switched with the theme.

## 1. Admin panel (`admin-panel/`) — Griffin

- `index.html`: title → `Griffin Admin`; favicon → G mark
  (`griffin-favicon.ico` / G SVG); remove the `vite.svg` reference.
- Login / invite / reset-password screens: replace the Medusa logo box
  (`src/components/common/logo-box/`, `avatar-box`) with the Griffin wordmark,
  height ≥64px on auth screens, theme-aware variant.
- Sidebar brand row: Griffin wordmark ~72px tall; collapsed sidebar: G mark only.
- i18n `src/i18n/translations/en.json`: `login.title` and `invite.title`
  "Welcome to Medusa" → "Welcome to Griffin".
  `ar.json`: same keys → "مرحباً بك في Griffin"
  (keep Griffin in Latin script, do not transliterate).
- Sweep: no user-visible "Medusa" on auth screens, sidebar, tab title, or
  favicon. Internal settings/help references may stay.

## 2. Vendor panel (`vendor-panel/`) — BidRoom + Powered by Griffin

- `index.html`: title → `BidRoom Seller Panel`. Favicon: BidRoom has no mark
  yet — generate a simple "B" letter favicon in code, or keep the existing
  one and flag which you did.
- Login / register / invite: replace the Mercur logo box with a "BidRoom"
  text wordmark (bold, the panel's existing font, no fake logo), and place
  the Powered by Griffin lockup (stacked variant) visibly below the form
  card. Attribution must be on login AND register.
- Sidebar: "BidRoom" text in the brand row; Powered by Griffin stacked
  lockup pinned at the sidebar bottom, always visible, theme-aware variant,
  not collapsible away (collapsed state: G mark with "Powered by Griffin"
  tooltip/title).
- i18n `en.json`: `login.title` / `invite.title` →
  "Welcome to BidRoom Seller Panel"; `register.title` →
  "Join BidRoom Seller Panel". `ar.json` equivalents, BidRoom in Latin script.
- The seller avatar fallback `/logo.svg` is the vendor's own store avatar —
  leave it; it is not platform branding.

## 3. Storefront (`storefront/`) — BidRoom

- Header (`src/components/organisms/Header/Header.tsx`): replace the
  `/Logo.svg` image with a "BidRoom" text wordmark, same slot/size.
- Footer (`src/components/organisms/Footer/Footer.tsx`): "© 2024 Fleek" →
  "© {current year} BidRoom" plus a small "Powered by Griffin" line
  (horizontal lockup, small, muted but legible).
- Remove hardcoded "Fleek" in `CartItems.tsx` (both copies) → "BidRoom".
- `NEXT_PUBLIC_SITE_NAME` is set via Railway env by the owner; code fallbacks
  `"Storefront"` / `"our store"` → `"BidRoom"` so metadata/SEO never leaks
  template branding.
- Hero/marketing copy mentioning Fleek: replace the name only, do not
  rewrite copy.

## Acceptance checklist (verify and screenshot each)

- Admin login, vendor login, vendor register, storefront home + footer —
  light and dark where applicable, desktop and 390px width.
- Tab titles and favicons correct on all three apps.
- Powered by Griffin visible on vendor login, register, and sidebar without
  scrolling.
- Griffin wordmark never below 42px height, never distorted; G mark used in
  collapsed/small spots.
- Builds pass for all three apps (install inside each app folder, not repo
  root). No backend files touched. Diff limited to branding files +
  `public/brand/` assets.
