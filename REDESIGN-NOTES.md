# Gradeva UI redesign — notes (8 Dec 2026)

UI/layout/theme redesign only. No business logic, routes, database migrations,
edge functions, or test logic changed. One latent bug fixed along the way (see
"Also fixed" below).

## Direction change — read this first

The first redesign preview used a deep pine-teal (#0C3B3E) + warm off-white
school palette. Samuel rejected it on 8 Dec 2026: "no oo this design is bad oo
i need some smooth compelling and attractive and not something that looks like
a school project please". That palette was dropped completely.

The replacement, approved by Samuel with "nice", is premium SaaS — Linear /
Stripe / modern fintech: soft glass, subtle gradients, generous whitespace,
large confident type, refined shadows, micro-animations. The landing should
feel like a product people pay for; the dashboard should feel calm, fast and
expensive. Gold is a tiny luxury accent only, never a main colour.

## New palette tokens (single source of truth: `src/theme.css`)

| Token | Light | Dark |
|---|---|---|
| Background `--bg` | #F8F9FC soft ivory | #0A0F1E midnight |
| Card `--card` | #FFFFFF | #121A2E |
| Ink `--ink` | #0A0F1E | #EDF0F7 |
| Muted `--muted` | #5B6478 | #9AA3B8 |
| Line `--line` | #E7EAF2 | #1E2A45 |
| Tint `--tint` | #EEF0FE | #1A2340 |
| Primary `--brand` | #5B5BF0 electric indigo | #8B8CF8 (readable on dark) |
| Primary gradient | #4F46E5 → #6366F1 → #8B5CF6 | same |
| Gold accent `--accent` / `--gold` | #F2A93B (sparingly) | #F2A93B |
| Gold text `--gold-text` | #9A6A00 | #F6C453 |
| Sidebar (dark) | — | #0E1526 |

Typography: Sora headings, Inter body. Radius: 18px cards, 12px controls.
`.btn.gold` keeps its class name (used everywhere for primary CTAs) but now
renders the violet gradient with white text, not gold — a gold primary button
would have broken the "gold sparingly" rule.
Browser chrome: `index.html` theme-color and `src/lib/theme.ts` updated to
#0A0F1E (dark) / #5B5BF0 (light); they still said navy before.

## What changed per area

### Tokens + theme (`src/theme.css`, `src/styles.css`)
- `theme.css` rewritten as the single source of truth for colour.
- `styles.css` rewritten to base + layout only. The entire "Soft theme"
  override section at the end is deleted, along with the white light-sidebar,
  light hero and pale hero-banner overrides that fought `theme.css`. No navy
  (#1E3A8A / #4457D6) or teal (#0C3B3E) hex remains anywhere in either file
  (verified by grep, and again in the built CSS).
- New classes added by the integrator: `.table-wrap` (horizontal table
  scroll on narrow screens), pricing `<ul>` styling inside `.l-grid article`,
  full-width `.l-cta .btn` under 800px.

### App shell (`src/workspace/Workspace.tsx`, `src/lib/roles.ts`, shell CSS)
- `.shell`: `grid-template-columns: 264px minmax(0,1fr)`, `height: 100dvh`,
  `overflow: hidden`. Sidebar: sticky, `100dvh`, its own vertical scroll
  (thin scrollbar), header pinned at top, nav scrolls, footer pinned at
  bottom. Main `.content`: its own `100dvh` vertical scroll. Topbar: sticky,
  glass background + blur. This is the headline fix — the Proprietor's 29
  nav items are all reachable now without the sidebar scrolling away.
- Nav grouping: new `NAV_GROUPS` export in `roles.ts` covers every NAV item
  exactly once per role, same labels, same order, same routes (`toPath`).
  Owner groups: Overview; Money; Results; Academics; People; School. Other
  roles got equivalent groupings. Empty groups (module switched off) are
  hidden. Mobile drawer reuses the same grouped links.
- Pinned sidebar footer (desktop, previously missing entirely): Legal links,
  InstallCard, and a Log out button calling the existing `signOut`. Mobile:
  sidebar hidden, drawer + tabbar as before, theme toggle floats above the
  tabbar (`bottom: 80px`).
- New classes: `.nav-group`, `.nav-section`, `.sidebar-head`,
  `.sidebar-nav`, `.sidebar-foot`, `.sidebar-legal`.

### Landing (`src/pages/Landing.tsx`, `src/pages/Demos.tsx`)
- Full structure + copy rewrite, same data flows (plan prices from DB, demo
  school link, find-school, register, legal links — nothing hardcoded).
- Hero: "Fees, results and attendance. One place for your whole school.",
  two CTAs (Register your school / Open the demo school), trust line
  (30-day free trial, no card, works on phones even on weak networks).
- Dashboard preview with realistic sample numbers (₦4.2M collected this
  term, ₦860k still owed, 96% attendance today), labelled as sample figures.
- How it works in 3 steps; 8-feature grid; live demos (copy only);
  pricing rendered from DB fields with a loading fallback; separate demo
  school section (Greenfield Nursery and Primary School, read-only, five
  entry roles); Find-my-school section; final CTA band; footer.
- Copy honesty kept: no SMS/email auto-send or chat claimed; offline is
  scores + attendance only, never money; AI only "coming soon" when the DB
  value is > 0.

### Auth + public pages (`LoginPage`, `RegisterPage`, `ApplyPage`,
`FindSchool`, `SchoolHome`, `Misc`)
- Login: plain-language help under the ID field per kind (phone / admission
  number), school name now shown inside the card (the auth-side banner is
  hidden on mobile), forgotten-login help for all kinds, not just students.
- Register: three numbered fieldsets (Your school / Your school link /
  About you), plain help under tricky fields, slug-taken message suggests
  another, success state tells the owner to keep the school link safe.
- Apply: "What happens next" notice before the form, honest that there is
  no SMS/email (school will call/WhatsApp), fields grouped into fieldsets
  with proper labels.
- FindSchool: "Step 1 of 2 / Step 2 of 2", result-count line, visible empty
  state with a next step. SchoolHome: admissions-closed now explains itself
  instead of dead-ending. Misc: NotFound now has a way out (Back to home,
  Find, Register); PlatformHome plans are cards with the 30-days-free line
  as a notice; SetupNotice clarifies it is installer-facing.
- No new CSS classes used; no coloured pills/capsules added.

### Workspace screens (30 files, `src/admin`, `src/fees`, `src/results`,
`src/attendance`, `src/timetable`, `src/people`, `src/cbt`, `src/homework`,
`src/storage`, `src/staff`, `src/school`, `src/setup`, `src/reports`,
`src/admissions`, `src/birthdays`, `src/results`, `src/fees`)
- 74 tables wrapped in `.table-wrap` so they scroll horizontally on mobile
  instead of breaking layout.
- KPI cards standardised to `.card kpi-card` (AdminPages, MorePages,
  BursarPages FeesOverview, SchoolPages overview).
- Loading states that rendered blank now show "Loading..." (PackRequests,
  PayoutRequests). Empty states gained a next action (attendance parent
  view, timetable setup, teacher Comments with no pupils).
- Long share-link URL in Admissions now wraps instead of overflowing.
- No button, field, table column, or rule/money/legal copy changed. No
  logic, hooks, props, routes, or data fetching touched.

### Accessibility
- `:focus-visible` accent outlines everywhere; 44px minimum touch targets
  on nav links and buttons (stepper and table-row buttons bumped to 44px);
  `aria-live` on errors; labels on every auth/apply input;
  `prefers-reduced-motion` kills entrance and hover animation.

## Also fixed (not UI, found during the redesign)
- `src/pages/RegisterPage.tsx`: `useState(false)` for `agree` sat *after* the
  `if (message) return …` early return, so on the success render the hook
  was skipped — a Rules-of-Hooks violation that could misalign hook order.
  Moved the declaration up with the other `useState` calls. One-line move,
  no behaviour change. Tests re-run after the move (see below).

## Known issues / left as-is
- `linkish` text-toggle buttons (MoneyPages, MorePages, ReportsCentre,
  SyncStatus "Sync now") were left as text toggles, not converted to `.btn`,
  so their inline-toggle appearance is unchanged.
- Build warns the JS chunk is 980 kB (single bundle, no code-splitting).
  Pre-existing, not introduced by this redesign.
- `vite.config.ts` import of `./shared/manifest` without a file extension
  triggers a Vite native-config warning in preview. Pre-existing.
- The auth agent deliberately did not claim "no card needed" for the trial
  in PlatformHome (no source for it); the landing trust line says "No card
  needed" as it did before this redesign — confirm before launch if unsure.

## Verification (all run in `~/workspace/gradeva-foundation-review`)
- `npm install` — added 152 packages, exit 0.
- `npx tsc --noEmit` — exit 0, no errors (re-run after the RegisterPage
  hook move and the theme-color edits).
- `npm test` — 55 test files, **442 passed, 0 failed** (vitest run,
  ~42s). No test was weakened or changed.
- `npm run build` with
  `VITE_SUPABASE_URL=https://x.supabase.co VITE_SUPABASE_ANON_KEY=k` —
  built in ~1.2s, exit 0 (chunk-size warning only, see above).
- `npx vite preview` on port 4173 — served the landing page with the new
  theme-color `#0A0F1E`; built CSS checked by grep: 9× `#0a0f1e`, 9×
  `#5b5bf0`, 11× `#6366f1`, 11× `#f2a93b`, 2× `#f8f9fc`, and 0 matches for
  teal/navy hex (`0c3b3e`, `1e3a8a`, `4457d6`).
- Not deployed anywhere. No live browser visual check was possible from
  here; the preview served correctly and the built CSS was verified.
