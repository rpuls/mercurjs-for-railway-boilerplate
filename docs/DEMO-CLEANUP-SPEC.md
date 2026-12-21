# DEMO CLEANUP SPEC — BidRoom live system, client-presentation ready

Goal: the deployed Mercur system (storefront + vendor panel + admin) must be
presentable to the client and prospective vendors as the BidRoom demo until
the brand kit, UI redesign, and auction module land. This is a cleanup stage,
not a redesign: no new identity, no layout reinvention, no auction features.
Read repo `AGENTS.md` first. Branch `demo-cleanup` off master. Commit, do not
push or merge. Do not touch `backend/` except where a copy string lives there
(flag it instead of editing if unsure).

## P0 — must fix (visible embarrassments)

Storefront (`storefront/`):
1. `/eg/categories` renders a raw developer banner ("Algolia is not
   configured. Please set NEXT_PUBLIC_ALGOLIA_APP_ID…") with blurred filters.
   When Algolia env vars are absent: hide the banner AND the filter rail
   entirely; show the product grid full-width. Never render env-var names.
2. Homepage is a fashion template: hero photo/copy ("SNAG YOUR STYLE IN A
   FLASH"), SHOP BY CATEGORY (Sneakers/Sandals/Boots/Sport/Accessories),
   "BOHO VIBES", SHOP BY STYLE, fashion blog cards. Replace with phone-market
   content: hero headline "New and used phone auctions in Egypt" / Arabic
   "مزادات موبايلات جديدة ومستعملة في مصر" if locale strings exist, CTA to
   /eg/categories; category tiles = Phones (and brands if data exists);
   remove style/blog sections entirely rather than leaving fashion content.
   Keep layout structure; this is content/section cleanup, not redesign.
3. Product page: hide the single-variant selector ("Default option value"),
   hide 0.0 rating stars when there are no reviews, replace returns/delivery
   copy ("returning the chair", "Free delivery within the US", "Free returns
   within 30 days in the US") with Egypt-appropriate generic copy:
   delivery arranged by seller, returns per platform policy.
4. Filter facets on categories page are fictional (shoe sizes UK 5–12,
   colours, counts 78/72/60 vs 4 listings). With Algolia hidden per #1 this
   is moot; if any facet UI remains, derive from catalogue or remove.
5. Footer: "©2026BidRoom" spacing fix; "LinekdIn" aria-label typo; enlarge
   Powered by Griffin lockup to ≥140px wide so "POWERED BY" is legible.
6. Header: BidRoom wordmark must not be weaker than the SELL NOW pill —
   increase weight/size/contrast within existing style.

Vendor panel (`vendor-panel/`):
7. Dashboard heading "Welcome to Mercur marketplace"
   (`src/routes/dashboard/components/dashboard-onboarding.tsx`) →
   "Welcome to BidRoom marketplace". Arabic equivalent if present.
8. Invite success strings "Get started with Medusa Admin" / "Start Medusa
   Admin" (`en.json` successHint/successAction) → BidRoom Seller Panel
   wording. Arabic equivalents if present.
9. Purple Mercur "M" avatar in Profile/Store settings → neutral BidRoom "B"
   or Griffin G fallback, consistent with favicon.
10. Powered by Griffin sidebar lockup: cap width (~110px), add sidebar
    bottom padding so it is never clipped by the viewport; keep branding
    visible in the Settings shell (currently vanishes).
11. Login heading wrap ("Panel" orphaned) and login/register alignment
    inconsistency; stray dash in "Already have an account? - Sign In"
    (and admin equivalent). Placeholder-only fields: add labels or keep
    placeholders but ensure contrast; grey primary button must not read as
    disabled.

Admin panel (`admin-panel/`):
12. Store name spelling "Bidroom" → "BidRoom" wherever it is a code/i18n
    string (if it comes from the database store record, flag it — owner
    fixes in admin settings, builder does not edit data).
13. Login button "Continue with Email" while password is required on the
    same form → "Sign in". Stray dash in forgot-password line.

## P1 — demo data (owner/operator task, builder supports if scriptable)

- 8–12 demo phone listings across 2–3 demo vendors, EGP prices, condition +
  battery health in titles/descriptions, real-looking product photos
  (no grey placeholder icons), all on the "Bidroom Egypt" sales channel
  (products not on that channel are invisible on the storefront).
- Categories: Phones + brand subcategories if supported.
- Every listing must open from the storefront with image, price, seller name.

## Acceptance — demo click-path must work end to end

1. Storefront /eg: phone-market homepage, no fashion content, no dev banner.
2. /eg/categories: grid of demo phones, EGP prices, images, no blurred rail.
3. Product page: image, price, seller, Add to cart; no US/chair copy, no
   "Default option value", no empty stars.
4. Vendor register → admin approve → vendor login → dashboard says BidRoom,
   Powered by Griffin visible in sidebar without clipping.
5. Admin login: Griffin branding; sellers list shows demo vendors.
6. Builds pass per-app; screenshots desktop + 390px for storefront home,
   categories, product, vendor login/dashboard, admin login.
7. Diff: branding/copy/component cleanup only; `backend/` untouched.
