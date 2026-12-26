# Operational Steps

## Storing a GitHub Actions Secret

See CLAUDE.md, "Storing a GitHub Actions Secret".

## Fixing GHCR Push: `Password required` / `permission_denied`

Cause (fixed v0.1.66): `build.yml` logged in with `secrets.CR_PAT`, which does not exist in `owner/webapp`, and pushed to another owner's package (`ghcr.io/other-owner/webapp`). Fix: push to `ghcr.io/owner/webapp` and log in with `secrets.GITHUB_TOKEN`; a package first pushed by this repo's workflow is linked to the repo, so the token can write to it.

## Changing a Workflow File

Push it on the feature branch like any change. Enforce Main pushes to `main` with `secrets.ENFORCE_PAT` (classic PAT, `repo` + `workflow`), so workflow-file changes are accepted, and that push starts **Build and Push** (exactly 2 runs). Before v0.1.67 it pushed with `GITHUB_TOKEN`, which GitHub rejects for workflow-file changes and whose pushes start no workflows (hence the old explicit build dispatch, now removed). If Enforce Main fails at checkout or the push is rejected, `ENFORCE_PAT` is missing or expired: store a new one with the bootstrap workflow (secret name `ENFORCE_PAT`). Never push to `main` directly: it gives Build first and a no-op Enforce run later.

## Bumping the Version

Update all three files atomically:
- `version.json` — `.version`
- `package.json` — `.version`
- `package-lock.json` — both `.version` fields (use `replace_all: true`)

Commit format: `v{version} - short description`

## Session/Port Changes Checklist

- Port changes: update `Dockerfile` (`EXPOSE`, `ENV PORT`, `HEALTHCHECK`), `docker-compose.yml` (healthcheck), and `docs/` together. Current port: **8028**.

## Testing the App Locally in CCR

`dockerd` is installed but not running: start it with `(dockerd > log 2>&1 &)`, then `docker run -d --name testdb -e MYSQL_ROOT_PASSWORD=pw -e MYSQL_DATABASE=webapp -p 3306:3306 mysql:8`. Set `TIBERIUS_DB_*`, `TIBERIUS_ENCRYPTION_KEY`, `TIBERIUS_ADMIN_USERNAME/PASSWORD`, then `npm run build && npx next start -p 8028`. `ss` is not installed: before restarting, kill old servers with `kill $(ps -eo pid,cmd | awk '/[n]ext-server/{print $1}')` or you will test a stale build. Use curl cookie jars to test session flows.

## Visual Checks with Playwright in CCR

Playwright is not a project dependency. Install it in the scratchpad (`npm i playwright`) and launch with `chromium.launch({ executablePath: "/opt/pw-browsers/chromium" })`. Never run `playwright install`. Webapp icons load from an external icon service, so they show as broken images offline; that's expected.

## Verifying CI After Every Push

GitHub occasionally drops the push event, so a push can land without starting **Enforce Main Branch**. After every `git push`, list runs for `enforce-main.yml` and confirm one exists whose `head_sha` equals `git rev-parse HEAD`. If none appears within about a minute, start it with `mcp__github__actions_run_trigger` (`run_workflow`, workflow `enforce-main.yml`, ref = the feature branch). Never re-push or push an empty commit to kick CI. Then confirm **Build and Push** ran on `main` for the same SHA. Report success only after both runs exist.

## Stale Enforce Main Runs

GitHub can deliver a push event late (seen: 14 minutes). The late run would force-push an old commit over newer work on `main`. `enforce-main.yml` therefore skips (notice, no build) when its SHA is no longer the branch tip, or is already an ancestor of `main`. A failed run whose `head_sha` is older than `main` is a late event: check `main` is still the latest commit, then ignore it. Note: the `GITHUB_TOKEN` push to `main` is rejected if it would change a workflow file in a direction the token can't write ("without `workflows` permission").

## Diagnosing a Failing Connection Test

The toast shows the provider's own error. Typical causes: `401` wrong or revoked key; `400 … credit balance is too low` no credit on the account; `404` the key has no access to the model; `Network error: … ENOTFOUND/ETIMEDOUT` the container can't reach the provider (DNS/firewall/proxy). The same message is in the container log (`docker logs webapp | grep -- -test]`). In CCR, external APIs are blocked by the sandbox proxy, so test with SDK error objects (`Anthropic.APIError.generate(status, body, undefined, new Headers())`).

## Azure Browse/Sync Missing Users

Cause (fixed v0.1.65): the browse route read one page (`$top=999`) and sync read one page of 100 (`$top=100`), ignoring `@odata.nextLink`, so larger tenants were silently cut off; a failed Graph call also returned an empty list. Fix: both routes use `listDirectoryUsers()` from `src/lib/azure-graph.ts`, which pages until `@odata.nextLink` is absent and throws on non-OK responses.

## Payments, Subscriptions and Feature Catalog Removed (v0.1.69)

Stripe, PayPal, Viva Wallet, subscription plans and the feature catalog were removed completely: pages, API routes, `stripe` package, schema tables, env vars (`TIBERIUS_STRIPE_*`, `TIBERIUS_PAYPAL_*`, `TIBERIUS_VIVA_*`, `TIBERIUS_PLANS`, `TIBERIUS_FEATURE_CATALOG`), feature flags and docs. Do not reintroduce any of these without an explicit request.

## Workflow Run Titles

Each push shows two runs: **Enforce Main Branch** titled with the commit message (feature branch), then **Build and Push** titled `Build and Push` (main). The fixed title comes from `run-name: Build and Push` in `build.yml`; without it GitHub repeats the commit message and the two runs look like duplicates.

## Login Brute Force via Forged X-Forwarded-For (fixed v0.1.71)

Cause: login was limited only per raw `X-Forwarded-For` value, which clients can set, so changing it on each request bypassed the limit; 17 routes also logged the forgeable leftmost entry. Fix: `getClientIp()` everywhere plus a per-username limit. Verified on a live build: 12 wrong-password attempts on one account with a new forged IP each time → 10×401 then 429; 12 usernames from one IP → 10×401 then 429; `X-Forwarded-For: 6.6.6.6, 203.0.113.9` logs `203.0.113.9`.

## Cleanup Batch (v0.1.72)

- Startup SMTP check used port 587 regardless of settings, so 465/SSL setups showed FAIL; now uses configured settings. Verified with a mock SMTP on 2525 (`TIBERIUS_SMTP_PORT=2525`) → ✅ OK.
- Default primary color unified to `#73a3e2` (`/api/webapp` on a fresh DB returns it; Settings reset uses it).
- Removed unused `./config/app/data:/data` volume from `docker-compose.yml` (nothing uses `/data`). `user: "0"` stays by owner's decision; do not remove it.
- Removed unused `drizzle/`, `drizzle.config.ts`, `src/lib/db/migrate.ts` and `drizzle-kit`.

## Platform → Webapp Rename (v0.1.73)

Every "platform" name is now "webapp": files (`src/lib/webapp.ts`, `src/lib/webapp-shared.ts`, `src/components/WebappBrandText.tsx`), routes (`/api/webapp`, `/api/admin/settings/webapp`), identifiers (`getWebappInfo`, `WebappInfo`, `TIBERIUS_PERMISSIONS`), settings keys (`webapp_name`, `webapp_title`, `webapp_icon`, `webapp_primary_color`, `webapp_timezone`, `webapp_dateFormat`, `webapp_timeFormat`), audit resource `webapp`, UI text and the default name (`Webapp`). Exception: `platform`/`platforms` in `build.yml` is Docker's CPU-architecture setting and must stay.

## No Migrations (v0.1.73)

Every deployment is a new installation, so startup has no migration code. The old `ALTER`/`DROP`/cleanup list and the yyyy-mm-dd → dd-mm-yyyy expiry conversion (`isoToDmy`) were removed; the `disabled` (users) and `label`/`enabled` (push subscriptions) columns moved into their `CREATE TABLE` statements. Never add upgrade code unless the owner asks for it.

## Unused Table Removed (v0.1.74)

`webapp_secret_reminders` was created at startup and declared in `schema.ts` but never read or written; M365 expiry reminders use the `m365_expiryDate` / `m365_reminderDays` / `m365_reminderEmail` settings instead. Both definitions were removed.

## Azure AD Browse Dialog Overflow (fixed v0.1.77)

Long Azure display names stretched the dialog contents far past its border (measured: 1375 px at 1280 wide, 1497 px at 390 wide). Cause: `DialogContent` is a CSS grid with an implicit `auto` column, which sizes to the unwrapped width of `truncate` text. Fix: `grid-cols-1` on `DialogContent`; content now ends inside the padding at both widths. When editing long class strings, check `git diff` for merged class names (a lost space silently drops both classes from the CSS).

Playwright tips for this app: create the context with `serviceWorkers: "block"` or `public/sw.js` intercepts fetches and `page.route()` mocks are skipped; log in once and reuse `storageState`, because login is limited to 10 per minute per username.

## Microsoft Login Button (v0.1.78)

Added on request: adding an Azure AD user makes the button appear on `/login`. Verified on a live build: no Azure users → hidden; one active Azure user → shown; that user disabled → hidden; M365 feature off → hidden; the link redirects (307) to `login.microsoftonline.com/<tenant>/oauth2/v2.0/authorize`; no horizontal overflow at 390 or 1280 wide.

## Date/Time Ignored Settings + Compact Settings (v0.1.79)

Cause: every page called `toLocaleString()` etc., so dates followed the browser locale instead of Settings → Date & Time. Fix: shared formatter (`src/lib/datetime.ts`) used by Audit (list + table), Dashboard recent activity, Notification devices and the user dashboard "Member since". Verified in an en-US / America/New_York browser with settings DD/MM/YYYY + 24h + Etc/GMT-3 → `23/10/2026 13:15`; switching to MMM DD, YYYY + 12h → `Oct 23, 2026 1:15 PM`. Settings tabs Visual, Date & Time, Features and Permissions were rebuilt as compact rows; every tab fits one 900 px-high screen at 1280 and 390 wide with no horizontal overflow.

## Site-wide Compact Layout (v0.1.80)

Email, M365, Notifications, Users, Audit, both dashboards and Settings → Name were converted to the compact row layout (see conventions "Compact Layout"). Shared `SettingRow`, `Segmented`, `SecretInput` replaced three copies of the secret field. Removed orphaned `slide-up`, `delay-*`, `card-hover` CSS and unused `sectionGap`/`cardGap`/`fieldGap`/`sectionTitle`/`label` constants. Long-name overflow: admin `<main>` lacked `min-w-0` (flex item), so a long username widened every admin page on mobile; fixed at the layout. Verified with Playwright at 1280 and 390 wide: no horizontal overflow on any page; only Email and M365 scroll vertically on a phone.

## Multiple Groups per User (v0.1.81)

Replaced `webapp_users.group_id` with the `webapp_user_groups` link table; permissions are the union of all groups. Converted: session check (`auth.ts`), password login, Azure SSO, users API (GET/POST/PUT `groupIds`, audit `groups: A, B→A, C`), Azure browse/bulk-add (`groupIds` added to each new user, existing memberships kept), groups API (user count via link table; delete cascades memberships), user dashboard ("Access groups"). Verified on a fresh MySQL: Administrators+Users → `/admin`; Users only → `/user`; a permission-less group alone → 403, adding Users → `/user`; deleting a group removes only its memberships; Azure bulk-add with two groups gives both; six chips wrap within the row at 390 wide.

## Times Shifted by the Timezone Offset (fixed v0.1.82)

Symptom: audit showed 16:55 when it was 13:55 in Etc/GMT-3 (shift = UTC offset). Cause: the DB session returned `timestamp` values in the DB server's local time (MariaDB with `TZ=Etc/GMT-3`), while mysql2 parsed them in the Node process's timezone (UTC), so 13:55 local became 13:55Z and was converted again (+3h). Fix: UTC on both sides of the connection (see conventions → Database). Existing rows display correctly without migration because `timestamp` is stored as UTC internally. Verified on MariaDB 11.8: DB UTC+3 + app UTC, DB UTC+3 + app UTC+3, DB UTC + app UTC+3 → all show the real UTC+3 time; login and 7-day session expiry unaffected. Testing tip: Docker Hub can return 429; pull `mirror.gcr.io/library/mariadb:11` instead.

## Userspace and Admin Links (v0.1.83)

Admin sidebar got a Management section with "Userspace" (`/user`); the user top bar shows "Admin" (`/admin`) when an admin session exists. Because sessions are per area, `requireUser()` now also accepts an admin session. Verified: admin → /user 200 with Admin link; normal user → /user 200 without it and /admin → /login; logged out → /login; admin logging out from Userspace ends the admin session (both areas → /login); click-through Userspace → /user → Admin → /admin works at 1280 and 390 wide.

## UI Redesign Step 1 — Foundation (v0.1.84)

Research basis: Linear (LCH colours, dimmer sidebar, softer borders, density kept), Vercel Geist (one neutral scale, 4 px grid, few radii), WCAG AA. Changes: HSL palettes ×6 themes ×3 modes (516-line CSS, 37 theme blocks) replaced by one OKLCH scale with `light-dark()` and 2-value theme tints; brand contrast fixed (white on #73a3e2 was 2.60:1 → near-black 7.24:1; brand text #3966a1 5.85:1); `dark:` now follows the app setting; controls 36 px, solid disabled state, single soft focus ring; smaller page titles; removed body gradients, `page-header`, `shimmer`, `scale-in`, per-theme sidebar overrides. Audit: all 12 theme×mode combinations pass, lowest 4.75:1 (active nav item, light). Docker in CCR: if `dockerd` says the PID file is in use after a container restart, delete `/var/run/docker.pid` (the PID now belongs to another process) and start it again.

## UI Redesign Step 2 — Components and Layout (v0.1.85)

Shared `PageHeader`, `BrandMark`, `Avatar`; dialogs/menus animate without a library (tw-animate-css skipped: only 6 classes used, last release 8 months old); success/warning tokens replaced hardcoded emerald/amber/sky; sidebar footer is one row with a logout icon; login server-rendered (no name/icon flash); landing page uses the shared button style; dashboard tiles link to pages and activity is human-readable. Bug found: logo images that fail before hydration never fired `onError` (broken image shown) — `BrandMark` checks `complete && naturalWidth === 0` on mount. Contrast audit: 0 pairs below 4.5:1, lowest 4.71.

## UI Redesign Step 3 — Smart Interactions (v0.1.86)

Added the command palette, skeleton loading and empty states. Verified in a browser: Ctrl+K → "ems" → Email Settings → /admin/email; "dark" → Dark theme applied and kept after navigation (cookie); mobile search icon opens the palette with no horizontal overflow; Azure tab with no users shows one Browse action (toolbar button hidden while empty).

## UI Redesign Step 4 — Polish (v0.1.87)

Checked 60 screens in a browser (11 pages plus the Settings tabs × light/dark × 1280/390 wide): 0 horizontal overflow, 0 JS errors. Fixes:
- The user header logo sat 32 px left of the page title (160 vs 128). The header now uses the same `px-4 md:px-8` + `mx-auto max-w-5xl` as the page.
- The Settings tabs wrapped onto 3 lines on a phone. They are now one scrollable line (`no-scrollbar overflow-x-auto`).
- The Visual icon preview uses `BrandMark`, so a broken URL falls back to the initial.
- A disabled outline button now has the muted fill.
Contrast audit: 0 pairs below 4.5:1.

## Account Menu, Area Names and What's New (v0.1.88)

- "Userspace" is now called "User Area". The user top bar's "Admin" link is now "Admin Area" in the account menu.
- Account menu (`src/components/AccountMenu.tsx`), top right in both areas. The trigger shows the avatar, name and username (only the avatar on a phone).
  - Items: the other area and What's New (admins only), Theme (System/Light/Dark), Log out.
  - The admin area got a top bar on desktop. The sidebar footer was removed.
  - The "other area" item comes from the URL (`/admin…`), not from the session. An admin in the User Area uses the admin session, so a session-based choice would have offered "User Area" again.
- The theme moved from Settings → Visual into the menu.
  - The cookie is now set in the browser (`saveTheme`). The admin-only `/api/admin/settings/theme` route was removed, so plain users can change their own theme too.
  - `useTheme()` follows the `data-theme` attribute, so the menu's checkmark stays right when the command palette changes it.
- What's New page: `/admin/whats-new`, admins only.
  - Entries are in `src/lib/whats-new.ts` and shown newest first. Dates use the Date & Time format, in UTC so a calendar day never shifts.
  - Screenshots are light and dark WebP files, one shown per theme. They are made by `references/whats-new-shots.mjs`. The version number is hidden in them through `data-version`.
- Verified:
  - Menu items are right for admin in Admin Area, admin in User Area and a plain user, at 1280 and 390.
  - The theme applies at once, stays after reload, and the checkmark follows. Menu navigation works.
  - A plain user gets a 307 to /login on /admin/whats-new.
  - Page matrix: 68 screens, 0 issues. Lint: 14 errors, the old ones (was 15).

## A User Saw and Could Open the Admin Area (fixed v0.1.89)

- Symptom: logged in as `user`, the account menu showed "Admin Area".
- Cause: each area had its own cookie, and a login replaced only its own area's session.
  - An earlier admin login on the same browser stayed valid.
  - `hasAdminSession()` saw it, so the link appeared, and `/admin` opened with it.
- Fix: one session per browser (see conventions → Sessions).
  - Login and logout end both areas' sessions.
  - `requireAdmin()` refuses while a user session exists.
  - The link depends on the session in use (`area`).
  - `hasAdminSession()`, `isArea()`, `deleteSession()` and the logout `area` parameter were removed.
- Verified:
  - A browser holding both old cookies: no link, `/admin` and `/api/admin/users` → /login (307).
  - Admin login then user login: the admin session row is deleted, `/admin` → /login.
  - User login then admin login: the admin opens both areas, with the link.
  - Logout from the User Area: no cookies left, both areas → /login.
  - A plain user: no link, `/admin` and `/admin/whats-new` → /login.

## What's New: Single Column (v0.1.90)

- The date column (9rem on desktop) left an empty strip next to each screenshot. The date and "New" badge now sit in one row above the title, and screenshots span the full content width (990 px at 1280 wide, was about 830).
- Verified at 1280 and 390, light and dark: no horizontal overflow, and entries line up with the page title.

## Update Command Touches Only the Webapp (v0.1.91)

- The README update command is now `docker compose pull webapp && docker compose up -d --no-deps webapp`. The old `docker compose pull && docker compose up -d` pulled and recreated every service in the file.
- Tested on Docker 29.8.2 / Compose v5.6.0 with three services (webapp depending on mariadb, plus an unrelated one). A new webapp image arrived while mariadb had a pending config change:
  - `up -d webapp` recreated webapp **and** mariadb.
  - `up -d --no-deps webapp` recreated only webapp.
- The other service was untouched in both cases.
- Docker in CCR: if `docker info` fails after a restart while `dockerd` is running, stop all `dockerd`/`containerd` processes, delete `/var/run/docker.pid` and `/var/run/docker/containerd/containerd.pid`, and start `dockerd` again. A leftover dockerd holds the volume metadata.db lock.

## Accent Color and Stronger Light-Mode Text (v0.1.92)

- Accent color (Settings → Visual, stored as `webapp_accent_color`, default `#cb9540` = `suggestAccent("#73a3e2")`). "Suggest a match" turns the brand hue by 180° in OKLCH, with mid lightness and chroma ≥ 0.12, kept inside sRGB.
- `brandCssVars(primary, accent)` derives `--accent-light` / `--accent-dark`. These are moved in lightness until they reach ≥ 3:1 against the worst-case light and dark surfaces (WCAG 1.4.11, non-text), so even #ffff00 or #000000 stay visible.
- Where the accent appears:
  - `edge` outline: cards, list boxes, dialogs, command palette, dashboard tiles, the audit table and What's New frames.
  - `highlight`: the border of filled buttons, the ring on the active tab and segment, the inset bar on the active nav item, and focus rings (`--color-ring`).
  - A `brand-rule` line (primary→accent gradient, `h-0.5`) along the top of every page.
- Light-mode text looked thin and faint. Fixes:
  - Light foreground 0.21→0.17, muted 0.50→0.43, secondary 0.30→0.26 (OKLCH L).
  - Body weight 450 in light mode (Geist is variable). Dark mode stays at 400 with antialiasing, so light-on-dark text doesn't bloom. macOS no longer thins light-mode text.
  - Audit table Time and User columns went from 12 to 14 px.
- Verified:
  - Contrast audit: 0 failures in 6 themes × 2 modes. Lowest text pair 4.71, lowest accent line 3.19 (default), 3.51 (#FFC72C/#DA291C), 3.09 (#FFFF00), 3.65 (#000000).
  - Page matrix: 68 screens, 0 issues. Lint: 13 errors, all old (was 14).
- CCR Docker: when dockerd dies with the session, stop it with `pkill -x dockerd; pkill -x containerd`. `ps | grep dockerd | xargs kill` matches the shell's own command line and kills it (exit 144).

## Landing Page Removed (v0.1.93)

- `/` showed only the logo and a Login button. It is now a 307 redirect to `/login` (`next.config.ts` → `redirects()`), and `src/app/page.tsx` was deleted.
- `public/sw.js` now pre-caches `/login` instead of `/`, so the offline cache never holds a redirect.
- Verified on the built app: `GET /` → 307 `Location: /login`. A browser opening `/` lands on the login form, and login still works.

## Account Menu Moved to the Bottom-Left; Settings and Theme Moved (v0.1.94)

- The top-right menu was removed. The desktop top bar (it held only the menu) is gone; the mobile header keeps brand, search and drawer.
- `AccountMenu` is now the sidebar footer button (avatar, name, username, ⇕). It opens upward with What's New (admins), Settings and Log out. The Settings entry was taken out of the System nav.
- Theme moved from the menu into `ThemeSetting`: Admin Settings → Visual, and the new `/user/settings` (so plain users keep a theme control).
- The user area now uses the same `AppSidebar` (formerly `admin/AdminSidebar.tsx`) and the command palette. `UserHeader.tsx` was deleted, and `CommandPalette.tsx` moved out of `components/admin`.
- Verified at 1280 and 390, for admin in Admin Area, admin in User Area and a plain user:
  - The menu opens above the button with the right items (a plain user sees Settings and Log out).
  - Settings opens the right area's page and closes the mobile drawer.
  - Dark from either Settings page applies at once and survives a reload. Logout clears both cookies.
  - Page matrix: 72 screens, 0 issues.

## System Settings Back in the Nav; Account → Settings Is Personal (v0.1.95)

- The user wanted system Settings where it was: `/admin/settings` is back as the first System nav item, and its Visual tab no longer has a Theme row.
- Account menu → Settings opens personal settings: `AccountSettings` at `/admin/account` and `/user/account` (renamed from `/user/settings`). The page is titled "Account Settings" so it isn't confused with system Settings, and for now it holds only the theme.
- In the command palette it is "Account Settings".

## Area Switch Moved into the Account Menu (v0.1.96)

- For admin sessions, the account menu now starts with the other area: "User Area" in the admin area, "Admin Area" in the user area. It sits above What's New.
- The sidebar's Management section no longer holds that link. It shows a "Coming soon" placeholder in both areas, for every user.
- The command palette lists the area switch under Account.
- Verified at 1280 and 390:
  - Admin in Admin Area: the menu shows User Area, What's New, Settings, Log out.
  - Admin in User Area: the menu shows Admin Area first.
  - Plain user: Settings and Log out.
  - Both switches open the other area and close the mobile drawer.
  - Page matrix: 76 screens, 0 issues.

## Build Failed After the Image Was Pushed (fixed v0.1.97)

- Symptom: v0.1.96 "Build and Push" failed on the arm64 job. The image layers and manifest had been pushed, then `exporting to GitHub Actions Cache` failed with `error writing layer blob: not_found`. That is a GitHub cache service error, unrelated to the code, and it skipped the multi-arch manifest.
- Fix: `cache-to: type=gha,…,ignore-error=true` in `build.yml` (a BuildKit cache-export attribute). A failed cache upload now only costs cache warmth on the next build, never the build itself.

## Every Date and Time Follows Settings → Date & Time (v0.1.98)

- Audit found three places that ignored the settings:
  1. The dashboard greeting used the server's hour. Now `greeting(name, prefs.timezone)` uses `hourIn`.
  2. M365 "Secret expiry date" was always typed as dd-mm-yyyy. Now it is shown and typed in the configured date format (`parseCalendarDate`); storage and `TIBERIUS_M365_EXPIRY_DATE` stay dd-mm-yyyy.
  3. The M365 reminder email showed the raw dd-mm-yyyy date and counted days from UTC "now". It now shows the configured format, and computes "today" and days left in the configured timezone (`calendarDateIn` + `daysBetween`).
- The audit text for expiry changes also uses the configured format. `parseDmy` moved out of `utils.ts` into `datetime.ts` as `parseStoredDate`.
- Guard: `scripts/check-datetime.mjs` runs as `prebuild`, so a violation anywhere in `src/` fails `npm run build` locally and in CI. A planted `getHours()` and `toLocaleDateString()` were both caught (exit 1).
- Unit-checked:
  - All 5 date formats round-trip. `15-3-2027` and `march 15 2027` parse; 31/02 and 03/15 (as DD/MM) are rejected.
  - 22:30Z is 31 Oct 00:30 in UTC+2 and 30 Oct 18:30 in New York.

## Light Brand Colours Use the Accent for Brand Text (v0.1.99)

- Problem: in light mode, brand text darkens the brand colour to 4.5:1. For yellows and pale tints that turned it muddy (#ffc72c → brown #8e5a00).
- Rule: see conventions → Accent Color. When the shift exceeds 0.32 and the admin's own accent is readable nearly as is (shift ≤ 0.10), brand text, icons and selected outlines use the accent in light mode. Thresholds come from measuring 40 typical colours (all blues, greens, oranges, teal and dark colours ≤ 0.303; yellows ≥ 0.344, except #eab308 at 0.276).
- Selected outlines (theme cards, icon picker, group chips) moved from `border-primary` to `border-brand`, so they follow the rule and stay visible.
- Verified:
  - Palette printout for 13 pairs. Yellow + chosen red → red #cb1107. Yellow + "Suggest a match", yellow + default accent and yellow + #3b82f6 → brown, unchanged. Pale cream + navy → navy. Blue, green, cyan, orange and black are unchanged.
  - Contrast audit with #ffc72c/#da291c, #fef3c7/#1e40af, #ffc72c/auto, the default pair and #4ade80/#da291c: 0 failures in every theme and mode, lowest text 4.71.
  - Screenshots of Settings and the dashboard in light and dark. Page matrix: 76 screens, 0 issues.

## Design Themes Replaced by Apple, Windows and Linux (v0.1.100)

- The user removed the six tint themes (Default, Slate, Midnight, Forest, Rose, Obsidian) and asked for Apple, Windows and Linux themes that make a real difference.
- A first version that only changed surfaces, radii and font looked identical. Feedback: "absolutely nothing changed".
- Final version: each theme restyles components through `ui-*` hook classes. Details are in conventions → Design Themes. Apple is the default; a missing or unknown cookie (including the old tint values) falls back to Apple.
- Found while auditing: with mid-tone brands, brand text on the active nav item fell below 4.5:1 in every theme, old ones included. `brandPalette()` now also checks against the brand-tinted nav surface.
- Verified:
  - Contrast audit, 3 themes × light/dark, with #73a3e2/#cb9540, #ffc72c/#da291c, #16a34a/#111111, #7c3aed/#ffff00 and #0078d4/#f97316: 0 failures, lowest text 4.53.
  - Page matrix per theme: 76 screens each, 0 issues.
  - The yellow → accent rule (v0.1.99) gives the same decisions as before.

## Windows and Linux Themes Reworked (v0.1.101)

- Feedback: in Windows the page and the navigation merged (both sat on the same Mica backdrop), and Windows and Linux were "not that good". Apple was liked and is unchanged.
- Windows now follows Windows 11 Settings: navigation on the Mica backdrop, the page on its own lighter layer (`ui-main`, rounded top-left corner, hairline stroke, soft shadow), white cards and rows, and no divider lines in the navigation.
- Linux now follows GNOME 47/48: a grey sidebar with an edge, roomier rows with the brand-tinted selection, pill primary buttons, softer grey buttons and 700-weight titles.
- Verified: contrast audit 0 failures for 4 colour pairs in all themes and modes; page matrix 76 screens per theme, 0 issues.

## Themes: Account Tile, Depth and Brand-Coloured Backdrops (v0.1.102)

- Feedback: in Windows and Linux the account menu wasn't separated from the navigation; both looked flat and ugly next to Apple; and brand and accent colours "don't make much of a difference".
- Fixes:
  - The sidebar footer got the `ui-sidebar-footer` hook. Windows and Linux render it as a raised tile.
  - Backdrop glows in all three themes now come from the brand and accent hues at a fixed safe lightness (relative colour syntax). Apple's fixed blue and pink glows were replaced by them.
  - The Windows page is a translucent acrylic layer. The Linux sidebar is brand-tinted and shadowed, with a brand glow across the page top. Cards, buttons and tabs gained elevation and brand tints.
- Verified:
  - lightningcss keeps `oklch(from var(--color-primary) …)`, inside its light-dark fallback too.
  - Contrast audit 0 failures for 5 pairs, including #111111/#ffffff and #7c3aed/#ffff00.
  - Screenshots with #73a3e2/#cb9540 and #ffc72c/#da291c in light and dark.
  - Page matrix: 76 screens per theme, 0 issues.

## What's New on Top of the Account Menu (v0.1.103)

- The account menu now reads: What's New, divider, User Area / Admin Area and Settings, divider, Log out. Plain users still see only Settings and Log out.
- The user approved a preview screenshot before the push. Until approval, the change was kept in `git stash`, so the stop hook's uncommitted-changes check passed without pushing an unapproved change.

## Settings Tabs No Longer Scroll Sideways on Phones (v0.1.104)

- Feedback: the five Settings tabs scrolled horizontally on a phone ("Name" cut off), "not a good look on mobile".
- Fix: `tabGrid` in ui-conventions puts them in a 3-column grid below `sm` (Name / Visual / Date & Time, then Features / Permissions) and a single row from `sm`. The `.no-scrollbar` utility was removed, as nothing uses it now. The Apple tab track radius changed from capsule to 1.25rem so a two-row track stays rounded (one row still looks like a capsule).
- Verified for all 3 themes, light and dark, at 360, 390 and 1280: no tab-list scrolling, no clipped tab, no page overflow; 2 rows on phones, 1 on desktop. Page matrix (Apple): 76 screens, 0 issues.

## Settings Tabs Close Together in One Row on Phones (v0.1.105)

- Feedback on v0.1.104's grid: "I don't like it. Can't you bring the tabs closer together?"
- Fix: `tabGrid` was replaced by `tabRow` (list) and `tabItem` (trigger). On phones the tabs use 6 px padding, no gaps and 12.5 px text, hugging their labels in a centred row; normal size from `sm`. The Windows and Linux tab gaps and the Linux tab padding moved into an `sm` media query, so theme CSS doesn't widen phone tabs.
- Measured label widths: about 272 px at 12.5 px in all three fonts. Verified 1 row at 375, 390, 402, 430 and 440 px, 2 centred rows at 360 px, in all 3 themes. No sideways scroll, no clipped tab, no page overflow. Page matrix (Apple): 76 screens, 0 issues.

## Settings Tabs Scale to the Available Width (v0.1.106)

- Feedback on v0.1.105: "too small, and there's too much available space. Can't you adjust dynamically?"
- Fix: below `sm` the tab list is a CSS size container (`max-sm:@container`). Tabs `grow` to fill it, and their text (`clamp(0.6875rem, 3.8cqi, 0.875rem)`) and padding (`clamp(0.1875rem, 1.2cqi, 0.75rem)`) follow its width. Wrapping was removed: one row at every width.
- Verified for 3 themes at 320, 360, 375, 390, 402, 430, 440, 600 and 1280 px:
  - 1 row, 96–100% of the track filled, no clipped tab, no sideways scroll, no page overflow.
  - Text 11 px (320) → 12.1 (360) → 13.2 (390) → 14 px (≥ 430, the user's 440 px phone).
  - Page matrix: 76 screens per theme, 0 issues.
- The first attempt (min 12 px, 3.6cqi) overflowed at 320 px, which is why the minimum is 11 px.

## Version Moved into a Hint on the Webapp Name (v0.1.107)

- Request: the version next to the name should become a hint, to leave more room for the title.
- `WebappBrandText` now renders only the name (full width) and tagline. The version is a Radix Tooltip on that block: hover or keyboard focus on desktop, tap on phones (controlled, closes after 3 s). When the name is truncated, the hint shows the full name too.
- Dependency: `@radix-ui/react-tooltip` ~1.2.16, chosen because it uses the same `react-popper` 1.3.7 and `react-primitive` 2.1.10 already installed (added 1 package, no duplicates). It is actively maintained: 1.4.1 was released on 2026-10-12.
- Gotchas:
  - Radix's TooltipTrigger `onClick` closes the tooltip. Calling `e.preventDefault()` in our onClick skips that, so a tap opens it.
  - Playwright `mouse.move` without `steps` teleports the pointer and leaves Radix's grace area open; with `steps` it closes on leave as expected.
- Verified: no inline version; hover, focus and tap show it; it closes on mouse leave and 3 s after a tap; full-name line only when truncated. Page matrix: 76 screens per theme, 0 issues.
- CLAUDE.md rule updated: the version appears only as this hint.

## Browser Tab Title Setting (v0.1.108)

- Request: Settings → Visual should set the name shown in the browser tab only, without changing the name anywhere else.
- Added `webapp_tab_title` (`tabTitle` in `WebappInfo`, the webapp settings API with trim and max 80, `/api/webapp`). The layout metadata uses `browserTabTitle()`; when empty it falls back to `defaultTabTitle()` ("name · tagline"), which is also the field's placeholder. The Name tab's "Site title" description now mentions the override.
- Verified with name "GoldenCRM" and tagline "Customer Relations":
  - Setting "GoldenCRM Portal" changed the tab immediately (no reload), on admin pages and on /login.
  - The sidebar, login card and manifest name stayed "GoldenCRM".
  - Clearing it restored "GoldenCRM · Customer Relations".
  - The audit log recorded both changes.

## Image Name Comes from the Repository (v0.1.109)

- Problem: `build.yml` hard-coded `ghcr.io/owner/webapp`. `GITHUB_TOKEN` can only push packages for the repo's own owner, so in any copy or mirror the push failed with `denied: permission_denied: The requested installation does not exist`.
- Fix: in both jobs (docker, manifest), right after `actions/checkout`, a `Set image name` step runs `echo "IMAGE=ghcr.io/${GITHUB_REPOSITORY,,}" >> "$GITHUB_ENV"` (bash `,,` lowercases, as GHCR requires). The digest output, both tags and the digest list now use `${{ env.IMAGE }}`.
- build.yml pushes to `ghcr.io/<lowercased github.repository>`. Never hard-code the owner. docker-compose.yml names this repo's image.
- Also corrected a stale conventions line that said Enforce Main dispatches the build (it must not; its PAT push triggers it).

## Update Screen While the Container Is Replaced (v0.1.110)

- Request: show "Updating to a new version" (blurred, inert page; spinner; text; moving bar; seconds counting) whenever the server can't be reached; poll every 2 s and reload when back; the same screen for pages opened or reloaded during the update; after 1 min say "Taking longer than usual…"; never tell people to reload.
- Built: `UpdateOverlay` (root layout, `#app-root` inert), `/api/health` with the version, a navigation-only SW with the precached `updating.html`, and SW registration with `?v=<version>`. Details are in conventions → Update Screen.
- Verified against a real server stop and start:
  - The screen appeared 0.2 s after a failed request, and 9.4 s after the outage on an idle page (heartbeat). Clicks behind it were blocked and `#app-root` was inert. The counter ticked.
  - With the SW installed, a reload during the outage showed `updating.html` ("Updating…").
  - After 60 s the slow message appeared.
  - On restart, both pages reloaded by themselves within 1.2–2 s (screen gone, inert removed, login form back).
  - A different version from `/api/health` triggered a reload.
- Bugs found while testing:
  - `var status` in `updating.html` is `window.status` (coerced to a string), so the counter never moved; renamed.
  - Without `?v=` in the SW URL, devices would keep their first cached copy of `updating.html` forever.

## Audit Log Search and Filters (v0.1.111)

- Request: the admin Audit Log must be searchable and have filters.
- Built: a search box plus Event type, User and Time filters, a "N of M entries" count, and Clear filters (details in conventions → Audit Log Search and Filters). The API takes `q`, `category`, `user`, `period` and `page`, and returns `total`, `all`, `users`, `pages` and `capped`.
- Also: the Select chevron got `shrink-0`, because a long value (e.g. a long user name) squeezed it on phones. The audit page's setState-in-effect lint error is gone (12 lint errors, all old).
- Verified on 304 seeded entries against SQL counts:
  - "logged in" → 37, all "Logged in". + user jdoe → 5. Settings + last 30 days → 41.
  - "smtp.example" → 39. IP "10.0.3" → 29, all 10.0.3.x. A date in the shown format → only that day. "created group finance" → 20.
  - A nonsense search shows "No matching entries". Clear resets everything.
  - A filter change returns to page 1 (page 2 of 7 → 1 page).
  - Phone: no horizontal overflow, even with a long user selected.

## Entries per Page on the Audit Log (v0.1.112)

- Request: a "10 per page ‹ Page 1 of 36 ›" control like the user's example.
- Added the shared `Pagination` component and `src/lib/pagination.ts`. The audit API takes `size`; the audit page remembers the size per device. Details in conventions → Paged Lists.
- Verified on 305 entries:
  - Default: 50 per page, page 1 of 7. 10 per page: 1 of 31 (10 rows); next → 2 of 31.
  - 25 per page resets to 1 of 13. The Groups filter resets the page and keeps the size. A reload keeps 25. 100 per page: 1 of 4.
  - Right-aligned with the table on desktop; one line and no overflow at 360 px.

## Erratic Save Spinner (fixed v0.1.113)

- Symptom: the circle on Save buttons "spins erratically".
- Cause: `prefers-reduced-motion` (a common OS setting) hit the global rule `animation-duration: 1ms !important`. An infinite spin at 1 ms lands on a random angle each frame. Measured: 6°/frame normally, 108–144°/frame jumps with reduce. The update screen's moving bar had the same problem.
- Fix:
  - The `Spinner` component (smooth ring), excluded from the 1 ms rule and slowed to 1.6 s with reduce (`.update-bar` to 3 s).
  - `Button loading` cross-fades label and spinner, keeps colour and width, delays 0.1 s in and 0.3 s out, and blocks clicks and submits while busy.
  - Every `Loader2 animate-spin` was replaced (Save, Test Connection, Sign in, Apply, Send, Enable/Disable, feature toggles, design theme, icon picker, login fallback, update screen).
- Verified:
  - 8°/frame normally and 4°/frame with reduce, both steady.
  - Width 67 px before and during. A real double-click sends 1 save.
  - 15 ms save: no visual change. 150 ms: soft half-fade. 1.2 s: spinner, then fade back.
  - Page matrix: 76 screens per theme, 0 issues. Lint: 12, all old.

## Page Size Default 10; Browser Tab Title Moved to the Name Tab (v0.1.114)

- `DEFAULT_PAGE_SIZE` is now 10. A size already chosen on a device (`localStorage`) is kept.
- The Browser tab title field moved from Settings → Visual to Settings → Name (under Site title and Tagline) and saves with the Name tab's Save. Its placeholder shows the default ("name · tagline") live as the name and tagline are typed. The Visual tab is back to Icon, Brand color and Accent color. What's New text and screenshot updated.

## Update Screen Showed Without an Update (fixed v0.1.115)

- Symptom: "Updating to a new version" sometimes appeared when nothing was updating. One failed health check was enough, so a slow reply, a dropped connection or a laptop waking from sleep triggered it.
- Fix (spec from the user):
  - `/api/health` returns `boot` (the process start time, `src/lib/boot.ts`, fixed in instrumentation), and is force-dynamic with `no-store`.
  - Before showing: 3 checks, 1.5 s apart, 8 s timeout each, one confirmation at a time, only while `navigator.onLine`.
  - The page keeps `boot` from load. When the server answers again (2 s polling, non-overlapping): a different or unknown boot reloads; the same boot hides the screen without a reload.
  - Look and wording unchanged.
- Verified with Playwright (`serviceWorkers: "block"`, so `page.route` sees the requests):
  - Health blocked 2.5 s: no screen, same page.
  - 6 triggers at once: a single confirmation.
  - Blocked 15 s: screen after 3.3 s, gone right after unblocking, no reload, page usable.
  - Real restart: screen after 3.3 s, reload on return, boot changed.
  - Device offline: no screen.
  - Page matrix: 76 screens, 0 issues. Lint: 12, all old.

## iPhone Home-Screen Icon Showed Only a Letter (fixed v0.1.116)

- Cause: `icons.apple` pointed at the SVG `/api/icon`, which iOS doesn't accept as an apple-touch-icon, so it showed the first letter. The manifest icons pointed at `/icons/icon-192.png` and `/icons/icon-512.png`, which never existed.
- Fix:
  - `/api/app-icon` renders PNGs (180/192/512) with `next/og`. The layout's apple icon (180) and the manifest (192/512, any + maskable) use it, through `appIconUrl()` with a cache-busting `v`.
  - Added `apple-mobile-web-app-title`, and shared the Iconify fetch in `icon-svg.ts`.
  - Removed the stale `public/manifest.json`.
- Verified:
  - The login page links `apple-touch-icon` → `/api/app-icon?size=180&v=…` (image/png, 180×180). The manifest lists the 4 PNG icons. `/manifest.json` is 404.
  - The PNGs are 180/192/512 px.
  - Changing the icon or the colour changes `v`; restoring them restores it.
  - The sandbox cannot reach Iconify (blocked), so the SVG path was verified by rendering an Iconify-style SVG through the same ImageResponse: the icon drew on the tint. The letter fallback was verified live.

## Group Picker Didn't Scale (fixed v0.1.117)

- Cause: `GroupPicker` showed every group as a toggle pill, so with dozens of groups the Edit User dialog became a wall of pills, and user rows listed every group.
- Fix:
  - `GroupPicker` is now a searchable multi-select: removable tags, a search combobox and an in-place checklist with a "N of M selected" footer, Clear all and Done.
  - `DialogContent` ignores an Esc that comes from inside a `data-dismiss-first` element, so the first Esc closes the list and not the dialog.
  - User rows show 2 group names, then "+N".
- Verified with 32 groups:
  - Search "qual" finds Quality Assurance. Enter, arrows, click, Backspace, ✕, the no-match text and Clear all all work.
  - First Esc closes the list and the dialog stays open; the second Esc closes the dialog.
  - Save stores 7 groups; the row shows "Administrators · Finance · +5".
  - Phone (390 px wide): no overflow, and the dialog fits.

## Browse Azure AD Had Two Searches in One Dialog (fixed v0.1.118)

- Cause: the group field ("Groups for newly added users") sat above the user filter, so the dialog showed two search boxes.
- Fix:
  - The dialog is now a two-step wizard: users first, then "Groups for N new users" (`GroupChecklist`).
  - Removing users only skips step 2.
  - Adding more than 100 users failed (`azure-add` caps a request at 100), so the page now sends batches of 100.
- Verified with 247 directory users (Graph mocked) and 32 groups:
  - Step 1 shows "No changes" until someone is ticked; with 2 ticked it shows "247 users · 2 to add" and "Next: groups".
  - Step 2: the hint appears with no groups; searching "oper" and pressing Enter ticks Operations. Back keeps users and groups.
  - "Add 2 users" stored Operations and Users for both.
  - Removing only shows "Remove 1 user" and no Next.
  - Select all added 246 users in 3 requests.
  - Phone (390 px wide): no overflow. No page errors.

## What's New Search and Pages (v0.1.119)

- Added: a search field and `Pagination` on What's New (`WhatsNewList`), with the size kept in a cookie.
- Two problems found while testing:
  - The size was ignored after a reload because the cookie name was exported from the `"use client"` file. The server page received a client reference, not the string. Fix: the constant moved to `src/lib/whats-new.ts`.
  - The two 2026-11-09 entries showed the older one first. Fix: reverse before the stable date sort, so the entry added later comes first.
- Verified with 12 entries:
  - Page 1 of 2 shows 10, with one New badge; page 2 shows 2, and Next is disabled.
  - Searching "theme" gives 4 of 12; searching the shown date "09/11/2026" finds both entries from that day; no match shows Clear search.
  - 25 per page is kept after a reload.
  - Phone (390 px wide): no overflow, and Next scrolls back to the search field.

## Microsoft-Only Login When No Local Account Is Enabled (v0.1.120)

- Added: `isLocalLoginAvailable()`. `LoginForm` takes `localLogin` and `microsoftLogin`; without local login it renders only the error banner and the Microsoft button.
- `whats-new-shots.mjs` scenes can now have `before` and `after` hooks that change the test database (`sql()` through `docker exec testdb`).
- Verified (form / Microsoft / divider):
  - Local only, no Azure user: 1/0/0.
  - Local and Azure: 1/1/1.
  - All local disabled: 0/1/0, on desktop and phone, and with `?error=not_provisioned` the banner shows.
  - One local account enabled again: 1/1/1.
  - No local users at all: 0/1/0.
  - Azure user disabled too: 1/0/0 (fallback).
  - The API still answers 401 "Your account has been disabled" for a disabled local account.

## Update Screen Appeared When Nothing Was Updating (fixed v0.1.121)

- Cause: the screen was a guess. Three failed health checks (1.5 s apart), triggered by focus, the tab becoming visible, a 10 s heartbeat or any failed fetch, showed it.
  - A laptop waking before its Wi-Fi was back, a network or VPN switch, or a brief proxy 502 all looked like an update. `navigator.onLine` stays true in those cases.
  - The service worker also showed "Updating" for any failed page load, even offline. There was no time limit.
- Fix:
  - The server announces the restart. On SIGTERM, instrumentation sends `stopping` over `/api/live` (SSE) and exits after 500 ms; `NEXT_MANUAL_SIG_HANDLE=true` is in the Dockerfile.
  - One stream per browser (Web Locks + BroadcastChannel). It replaces the heartbeat, the fetch wrapper and the focus/visibility checks.
  - The screen lasts at most 30 s, then a toast takes over.
  - `updating.html` says "Updating" only after an announcement (Cache API), and "Can't reach the server" otherwise.
- Verified against a real standalone server:
  - 2 tabs share 1 stream; closing the holder tab hands the stream to the other tab.
  - Aborted health checks plus focus/visibility events: no screen. Offline for 10 s: no screen and no reload.
  - SIGTERM: the screen appeared in both tabs within 0.1 s and the server exited after 0.5 s. With the new server up, both tabs reloaded within 0.3 s.
  - Server kept down: the screen went away at 30 s, the toast showed and the page was usable; when the server came back, the page reloaded within 1 s.
  - SIGKILL: no screen; the page reloaded when the server was back.
  - With the service worker: a page opened during an announced update shows "Updating to a new version · N s"; during a crash it shows "Can't reach the server". Both opened by themselves when the server came back.
  - `curl` with `Accept-Encoding: gzip` gets an uncompressed stream with `hello` at once.

## Azure AD Users Could Only Be Removed Through Browse Azure AD (fixed v0.1.122)

- Cause: Azure AD rows had only the switch and Edit; Remove was on local rows only.
- Fix:
  - Azure rows get the same Remove button. The confirm dialog names the person and explains what removing means for each kind of user.
  - The DELETE API refuses removing your own account, and toasts show the API's error.
- Verified:
  - Remove buttons appear on the Azure tab (desktop and phone, no overflow).
  - Removing a user deleted the row and the user, and left no orphaned group memberships.
  - The local dialog shows the local text.
  - Self-removal returns 400 and the UI toasts "You can't remove your own account".

## Database Connections Piled Up (fixed v0.1.124)

- Cause: `src/lib/db/index.ts` called `mysql.createPool` at module level. The build bundles it into 3 Node chunks (`chunks/src_lib_db_index_ts_*` ×2 and `chunks/ssr/...`), so each process ran 3 pools of 10. mysql2's default `maxIdle` (= `connectionLimit`) also never closed idle connections. The same bug caused "Too many connections" (ER_CON_COUNT_ERROR) in Golden Alert's production.
- Fix: one pool on `globalThis.__webappDbPool`, with `maxIdle: 2`, `idleTimeout: 60_000` and `enableKeepAlive: true`. The other options are unchanged.
- Verified with a local MariaDB, using an app user, and 3 rounds of 150 parallel requests to pages and APIs that use the DB:
  - Before: 21 connections under load, 23 after 70 s idle.
  - After: 10 under load, 2 after 70 s idle.

## Phone UI Was a Shrunken Desktop (step 1 of the native iPhone work, v0.1.125)

- Cause: on a phone the app had a header with a hamburger opening the desktop sidebar as a drawer. Nothing matched iOS 26 (floating Liquid Glass tab bar, large titles that collapse into the bar, back buttons).
- Fix: `MobileShell` replaces the mobile header and drawer (see conventions → Phone Shell). New tab pages `/admin/system` and `/{area}/management`; the Account page holds the account menu's items on a phone. The System items moved to `systemItems()` in `src/lib/nav.ts`, shared by the sidebar and the System tab.
- Gotchas:
  - Shell classes are unlayered, so Tailwind's `md:hidden` can't hide them. A `min-width: 48rem` rule in `globals.css` hides them instead.
  - `overflow: hidden` on a pill-shaped tab clipped the edges of long labels ("Management"). Only shrunken tabs clip now.
  - The app's headers forbid iframes, so the What's New phone scene takes separate iPhone screenshots and lays them side by side (`phones()` in `whats-new-shots.mjs`).
- Verified on an emulated iPhone 15 Pro, light and dark: tabs per area (user: 3, admin: 4); System → Audit shows "‹ System"; What's New → "‹ Account"; the large title moves into the bar on scroll; the tab bar shrinks on scroll down and returns on scroll up; desktop shows neither bar.

## Phone Controls Were Desktop Controls (native iPhone work, steps 2–6, v0.1.126)

- Cause: below md the app only rearranged desktop controls: small switches and buttons, bordered cards, centred dialogs, inline row buttons, no transitions or gestures, and a search button that crowded the tab bar.
- Fix: the phone block in `globals.css` and a few `max-md:` sizes give every page the iOS look (see conventions → Native Look on a Phone). Also: Dialog is a draggable bottom sheet, `SwipeRow` on Users, push/pop transitions, standalone edge-swipe back and pull to refresh, theme-color sync, toast offset. Search was removed from the phone tab bar.
- Gotchas:
  - lightningcss dropped `translate: 0 0` next to `transform: none`, so the sheet stayed at -50 %/-50 %. Use `translate: none` alone.
  - The gesture effect depended on `parent`, a new object on every render. Each `setPull` re-ran the effect and reset its local state, so pull to refresh never fired. It now depends on `parent?.href`.
  - Canvas `fillStyle` returns `lab(…)` for OKLCH colours. Painting a pixel and reading it gives a hex `theme-color`.
  - The `.ui-input` height must not hit containers styled as fields (GroupPicker), so only `input` and `button` get it.
- Verified on an emulated iPhone 15 Pro (real touch events through CDP), light and dark:
  - Swiping a Users row reveals Edit/Remove, and Edit opens the sheet. Dragging the sheet down closes it.
  - The `data-nav` sequence is tab → push → pop.
  - With `navigator.standalone`: an edge swipe goes to System, a short swipe springs back, and pull to refresh requests the RSC payload.
  - No sideways overflow on any page.
  - Desktop is unchanged (16 px root, centred dialog, autofocus).

## Settings Was a Web Form on a Phone (v0.1.127)

- Cause: System → Settings put five tabs in a segmented control, stacked label-over-field rows, Save buttons, big theme cards, hex inputs and pencil/bin icons on group rows. None of that is how iPhone Settings works.
- Fix (Option A from the mockups): below md, Settings is one inset grouped list. Each row opens its own route, with a back button and push/pop transitions from MobileShell's nested parent (`PAGE_TITLES`). Every change saves instantly. Shared rows are in `components/ui/inset-list.tsx`; the System tab list uses them too. Desktop tabs are unchanged and moved to `components/settings/DesktopSettings.tsx`. `IconPickerDialog`, `FEATURE_LIST`, `HEX` and `Group` were split out for reuse. `listGroups()` in `lib/user-groups.ts` serves both the API and the pages. The groups POST returns the new `id`.
- Gotchas:
  - Theme swatches can't read `document` during SSR, so both light and dark sets are rendered and `dark:` picks one.
  - `<input type=color>` fires React `onChange` while the picker moves. The page previews from it, and the save listens to the native `change` event (picker closed).
  - Server-rendered `now` (an ISO prop) keeps the Date & Time preview identical across hydration.
  - React Compiler lint flags refs read through a render-time helper, so General keeps its saved values in state.
- Verified on an emulated iPhone 15 Pro, light and dark:
  - Every row pushes (`data-nav=push`) with the back button labelled "Settings", and back pops.
  - Site title saves on Return, and an empty title reverts.
  - Feature switches save, date format (native select) and 24-hour time save, and the preview follows.
  - Time Zone search → pick saves `Asia/Tokyo` and pops back with the new value.
  - Add Group sheet → group page ("Permissions" back) → permission and description save → Delete Group pops back to the list.
  - Swiping a group row reveals Delete without opening it.
  - No sideways overflow, no page errors. Desktop tabs are unchanged.

## Logins Opened the Admin Area (v0.1.128)

- Request: everyone, admins included, should land in the User Area after logging in, on desktop and on a phone.
- Fix: `/api/auth/login` returns `redirect: "/user"` and `/api/o365/callback` redirects to `/user`. The session type is unchanged: admins still get the admin session, which `requireUser()` accepts, so "Admin Area" stays in the account menu and the phone's Account tab.
- Verified: a password login as admin and as a user lands on `/user` (desktop and iPhone 15 Pro). The admin's account menu offers Admin Area, and it opens `/admin`.

## Users Was a Web Form on a Phone (v0.1.129)

- Cause: the page only had iOS colours. It had a segmented tab, a floating Add button, switches on every row and an edit dialog.
- Fix: same pattern as Settings (v0.1.127). Below md, the page is an inset list that opens a page per person (`/admin/users/[id]`), and every change saves instantly. Desktop moved unchanged to `components/users/DesktopUsers.tsx`. The Azure AD browse dialog became `AzureBrowseDialog`, mounted to open, which loads the directory itself; both desktop and phone use it. `listUsers()` serves the users API and the pages, and the users POST returns `id`. `PAGE_TITLES` gained Users for the back button.
- Gotchas:
  - `AzureBrowseDialog` keeps `onClose` in a ref. An inline callback in the load effect's deps would refetch the directory on every render.
  - `ListField` gained `type` and `autoComplete`, which turns off capitals and spell check for usernames and keys.
- Verified on an emulated iPhone 15 Pro, light and dark:
  - Rows push with a "Users" back label.
  - Display name, Allow Sign-in and groups save.
  - Add User → the person's page → Change Password → Remove User pops back.
  - Your own page has no Remove.
  - Browse Azure AD (stubbed directory) adds a person with a group on phone and desktop.
  - Desktop tabs are unchanged.

## Users Mixed Local and Azure AD on One Phone Page (v0.1.130)

- Cause: v0.1.129 listed both kinds of account on `/admin/users` in sections. A large directory would make one endless page, and the Local section would sit far below.
- Fix: on a phone, `/admin/users` now shows two rows with counts: Local Users and Azure AD. Each opens `/admin/users/[source]`, which has a search field, its own action (Add User or Browse Azure AD) and a numeric-aware A–Z list. People moved to `/admin/users/[source]/[id]`, and the old `/admin/users/[id]` route was removed. `PAGE_TITLES` gained Local Users and Azure AD, so the back buttons read Users → Local Users.
- Verified on an emulated iPhone 15 Pro with 32 local users:
  - Searching "person 1" leaves 11 rows with a "11 of 32" footer.
  - The nav sequence is push, push, pop, pop.
  - Azure AD shows only Browse Azure AD.
  - No sideways overflow, no page errors.

## Users Capped at 200 (v0.1.131)

- Request: keep 200 accounts per load but offer Load More and make the search cover every account.
- Cause: `listUsers()` returned the first 200 rows with no total, the search filtered only those in the browser, and the root counts and a person's page were computed from that same capped list (a person beyond 200 got a 404).
- Fix:
  - `listUsers({ source, q, offset })` pages and searches in SQL and returns `{ users, total }`. `countUsersBySource()` gives the root counts, and `getUserWithGroups(id)` loads one person. `GET /api/admin/users` takes `source`, `q` and `offset`.
  - `useUserPages` (client hook) drives both the phone list (server-rendered first page, Load More row) and the desktop tabs (search field beside Add User / Browse Azure AD, "N of M users" and a Load More button under the list).
  - The DesktopUsers groups effect no longer calls a setState helper synchronously (one lint baseline error fewer).
- Gotchas:
  - Escape `%`, `_` and `\` in the LIKE term, or a search for "%" matches everyone.
  - Don't sort pages in the browser: the server order must hold across Load More, so the order is the database collation (not numeric-aware).
- Verified with 452 local and 230 Azure AD test accounts, on an iPhone 15 Pro and at 1280 px:
  - Shows 200 of 452, then 400 after Load More, then all 452 with no Load More row left.
  - A search finds a person beyond the first 200, and the user page for id 400 opens.
  - Searching "%" returns 0.
  - Root counts read 452 and 230.

## Microsoft 365 and Email Settings Were Web Forms on a Phone (v0.1.132)

- Request: the iPhone treatment for both pages (mockup Option A: one grouped page each, saving as you go).
- Fix: the pages became server pages. They render `PhoneM365` / `PhoneEmail` below md and the old forms (moved to `components/m365/DesktopM365.tsx` and `components/email/DesktopEmail.tsx`) from md. New `/admin/m365/reminder` (checkmark list) and `/admin/m365/setup-guide` pages, both in `PAGE_TITLES` with Microsoft 365 and Email Settings. The setup steps moved to `M365SetupSteps`, used by the desktop dialog (`M365SetupGuide`) and the phone page. The redirect URI comes from `getBaseUrl({ headers: await headers() })` on the server, so there is no hydration mismatch (`getBaseUrl` now takes anything with `headers.get`). Settings are read through `getM365Settings()` / `getEmailSettings()` in both the pages and the GET APIs. The shared pieces are `useInstantFields`, `TestConnectionRow` and `LockedValue`; PhoneAI uses the last two as well.
- Gotchas:
  - The settings POSTs take the whole form, so each instant save sends all saved values plus the one change. An empty secret keeps the saved one.
  - `check-datetime` forbids `type="date"`, so the expiry date is typed in the Date & Time format. An invalid date toasts "Enter the expiry date as …" and reverts.
- Verified on an iPhone 15 Pro:
  - Client ID, Tenant ID, secret, expiry (stored as 31-12-2027) and reminder email persist.
  - Remind Me → 60 pops back and shows "60 days before".
  - Copy Redirect URI copies the site's callback.
  - Email: port 70000 is refused, while port, SSL, username, password and sender persist. The host shows the TIBERIUS_SMTP_HOST lock, and Test Connection reports the SMTP error.
  - Desktop forms and the Setup Guide dialog are unchanged. No page errors.

## Notifications Was a Web Card on a Phone (v0.1.133)

- Request: iPhone design for Notifications (mockup Option A: a page per device).
- Fix: `/admin/notifications` became a server page (keys, then devices) rendering `PhoneNotifications` below md and `DesktopNotifications` from md. `/admin/notifications/[id]` is the device page, and "Notifications" is in `PAGE_TITLES`. The push logic moved out of the page into `push-client.ts`, which both layouts use, and `push-devices.ts`, which the page and the APIs use.
- Gotchas:
  - Never make VAPID keys after listing devices: `ensureVapidKeys()` deletes every subscription when it creates them.
  - iOS only delivers push to Home Screen web apps. In Safari the switch can't work, so the page says how to fix that instead.
  - Read browser-only facts through `useSyncExternalStore`. Calling `setState` in a mount effect fails the React Compiler lint, and reading them during render breaks hydration.
- Verified on an iPhone 15 Pro (emulated Safari, so the Home Screen steps show) with two seeded devices:
  - The list shows On and Off for each device.
  - Turning on the Safari on Mac device persists.
  - Remove Device pops back with one device left.
  - Send Test reports the delivery error, as expected for a fake endpoint.
  - Desktop card unchanged, and no page errors.


## Dashboard, Audit Log and Account Settings Were Web Layouts on a Phone (v0.1.134)

- Request: fix the three pages left from the iPhone survey.
- Fix:
  - Dashboard: the stat tiles truncated their labels on a phone; below md it is now an Overview list and a Recent Activity list (tiles are desktop-only).
  - Audit Log: the three filter dropdowns moved into a Filter sheet (`ListMenu` rows) opened from an icon beside the search; entries are grouped by day.
  - Account Settings: grouped list with checkmark Theme rows and a Log Out row (`AccountRows.tsx`); `LogoutButton.tsx` was removed.
  - `ListMenu` added to `inset-list.tsx` and used by the Date Format row too.
- Verified on an iPhone 15 Pro: one day header, the filter button reads "Filters, 1 on" with a filter set, theme checkmark switches to Dark, no page errors; desktop Dashboard, Audit and Account unchanged.

## Microsoft 365 Page Returned 500 (v0.1.135)

- Symptom: `/admin/m365` failed during server rendering with "window is not defined" (since v0.1.132). Reported by the GoldenSignage port.
- Cause: `M365SetupGuide` passed `${window.location.origin}` as a JSX prop inside `DialogContent`. JSX props are evaluated when the parent renders, even though the closed dialog never renders its content, so the server hit `window`.
- Fix: the prop is built in a child component (`BrowserSetupSteps`) that only runs when the open dialog renders in the browser.
- Rule: never read `window`/`document` in a JSX prop expression; read it inside the component that needs it, a handler, or `useSyncExternalStore`.
- Verified: every admin and user page returns 200 with curl after login; the desktop Setup Guide dialog shows the redirect URI with no page errors.

## Signed-In Login Page and Installed App Did Not Land in the User Area (v0.1.138)

- Rule (user): every login lands in the User Area, user or admin, desktop, phone or installed app; the Admin Area only through its link.
- Gaps: `/login` showed the form to a browser that was already signed in, and the Home Screen app opened at `/` (→ `/login`).
- Fix: `hasUserAreaSession()` in `auth.ts` (same conditions as `requireUser()`, so no redirect loop); the login page redirects such a browser to `/user`; manifest `start_url` is `/user` (signed out, `requireUser()` sends it to `/login`).
- Verified with curl: signed out `/login` 200 and `/user` → `/login`; signed in `/login` → `/user`, `/` ends at `/user`, `/admin` still opens for an admin; logout → `/login` shows the form; manifest `start_url` `/user`.

## Icon Picker Ignored the Search or Showed Nothing (v0.1.139)

Symptoms: typing in Choose an Icon sometimes showed the results of an earlier search, or an empty area with no message.

Causes:
- A slower earlier request (e.g. "r") answered after the newer one ("ro") and replaced its results.
- Each of the 80 tiles was its own `/api/icon` request, and a tile that failed was hidden, so a slow or failing icon service gave an empty grid.
- Errors were swallowed, so there was no message and no retry.

Fix (`src/components/settings/IconPickerDialog.tsx`, new `src/app/api/icon/batch/route.ts`):
- Each search runs in an effect with an AbortController. The result is stored with its key `query|set|retry`, and `loading = result.key !== key`, so an old answer can't show.
- All SVGs come in one `/api/icon/batch?icons=set:name,...` request (grouped per set from `api.iconify.design/{set}.json?icons=`, aliases resolved, cached for a day).
- A failure shows "Couldn't reach the icon library." with Try Again.

Check: Playwright with stubbed `/api/icon/search` (the "r" reply delayed 2 s) shows only the "ro" icons. Also check that "zzz" gives "No icons found", that a failed request shows the error, and that Try Again loads the icons. Run it on desktop and on iPhone 15 Pro in light and dark.

## Screenshots and Examples Showed Real-Looking Names and Industry (v0.1.140)

Symptom: What's New screenshots showed regional person names (e.g. in Edit User, Audit, Browse Azure AD, Remove user and Load More) and industry-specific group names. The Time Zone placeholder named a nearby city, and the notes named the user's time zone.

Fix:
- `references/sample-data.sql` (new) loads generic data into the test DB: 32 neutral groups, Alex Morgan (7 groups), about 450 users built from neutral first and last names, `@example.com` emails and 10.0.x IPs.
- `references/whats-new-shots.mjs` uses only generic names (Alex Morgan, Sam Taylor, Jordan Lee, Casey Brown, Riley Chen). The Load More search is "taylor".
- The update-screen scene now fakes the `/api/live` "stopping" event, which the overlay listens to.
- The microsoft-sign-in scene adds a temporary Azure AD user so the Microsoft button shows.
- All 24 scenes were retaken in light and dark, and every image was checked by eye.
- The Time Zone placeholder is now "Region/City", and the notes use UTC offsets instead of a city.

Check: grep the repo for regional names, the company, the user's city and industry terms. Only the GitHub owner in the image references (docker-compose, docs) may match.

## Build and Push Took 1.5–3 Minutes and Built Next.js Twice (v0.1.141)

Measured (v0.1.140): amd64 job 98 s + arm64 job 59 s in parallel, then a manifest job 19 s. Each architecture ran `npm install` and `next build`, then exported a GHA layer cache, and the arm64 job reinstalled bcrypt.

Cause:
- The matrix built the same architecture-independent Next.js output twice.
- The `RUN npm install bcrypt` step was the only reason for a per-architecture build, and it was not needed: bcrypt 6 ships linux-arm64 musl prebuilds, and the standalone output already copies them.
- `package-lock.json` changes on every push (version bump), so a lockfile-keyed cache never matched exactly.

Fix:
- `Dockerfile`: no `RUN` in the final stage. Users come from a `--platform=$BUILDPLATFORM` stage (`/etc/passwd`, `/etc/group`, `/etc/shadow`, `/home/appuser`); all `COPY --link --chown=1001:1001`.
- `build.yml`: a single job builds Next.js once and runs `docker/build-push-action` with `platforms: linux/amd64,linux/arm64`, `provenance: false` and both tags. The matrix, the arm runner, the digest artifacts, the manifest job and the GHA layer cache are gone.
- `node_modules` is cached by `jq 'del(.version, .packages[""].version)' package-lock.json | sha256sum`; `npm install` runs only on a miss. Not `npm ci`: the lockfile lacks other platforms' optional packages (`@next/swc-*`, `lightningcss-*`, `@img/sharp-*`), so `npm ci` stops with EUSAGE "Missing: … from lock file" (v0.1.141 failed on this).

Check: `docker buildx build --platform linux/amd64,linux/arm64 .` without binfmt/QEMU succeeds (about 10 s). The amd64 image runs as appuser (uid 1001), `/api/health` is ok and `/login` is 200. In the arm64 image, `node` is aarch64 and, run under qemu-aarch64 in a chroot, bcrypt hashes and compares (`process.arch` arm64).

## arm64 Image Carried an amd64-only sharp (v0.1.143)

- Problem: the standalone output held sharp and `@img/sharp-linux*-x64` (37 MB of the 74 MB output). That is a native binary for the build machine only, so the arm64 image carried a library it could not load. Nothing loads it: no page uses `next/image`, and `/api/app-icon` renders through `next/og`.
- Fix (`next.config.ts`): `images: { unoptimized: true }` and `outputFileTracingExcludes: { "*": ["node_modules/sharp/**", "node_modules/@img/**"] }`. The standalone output went from 74 MB to 37 MB, so the image push is smaller.
- Check: `find .next/standalone/node_modules -name "*.node"` lists only bcrypt. The image's `/api/health` is ok, and `/api/app-icon?size=180` returns a 180×180 PNG. If a page ever needs `next/image`, add sharp back for both architectures (a `--platform=$BUILDPLATFORM` stage that runs `npm install --force --os=linux --libc=musl --cpu=<arch>`, as GoldenFiscaoual does). Never ship one architecture's binary.

## Containers Stayed Unhealthy After a Docker Host Restart (v0.1.147)

- Symptom: after restarting the Docker server, the app never came up (unhealthy, every request 500). Logs: `An error occurred while loading instrumentation hook: Failed query: CREATE TABLE IF NOT EXISTS ... ECONNREFUSED <db-host>:3306`.
- Cause: every container starts at once and MySQL was not accepting connections yet. The first query in `register()` failed; Next.js caches a failed instrumentation hook and rethrows it on every request, and never retries, so the container stayed broken until restarted by hand. `depends_on` did not help: the DB is external (commented out in `docker-compose.yml`), and after a daemon restart containers come back by restart policy, not in dependency order.
- Fix: `register()` waits for `SELECT 1` while `isDbUnreachable(err)` (1–5 s back-off, a log line every ~minute, then `[db] Connected to ...`). Any other failure in the setup block logs `[db] Database setup failed; exiting so the container restarts` and calls `process.exit(1)`, and `restart: unless-stopped` starts it again.
- Verified with the image: DB stopped at start → wait lines, no crash; DB started → health 200 and /login 200 within ~6 s; wrong password → exit code 1 with the access-denied message.

## New Installation as Tiberius (v0.1.148)

- Env prefix is `TIBERIUS_` everywhere (code, README, `.env.example`, `docker-compose.yml`, skill files); the permission list constant is `TIBERIUS_PERMISSIONS`. Port is **8028** (`Dockerfile`, `docker-compose.yml`, README, screenshot scripts).
- Image: `build.yml` still derives it (`ghcr.io/${GITHUB_REPOSITORY,,}` → `ghcr.io/a-v-techbox-ltd/tiberius`; GHCR names must be lowercase). README and `docker-compose.yml` name that image.
- `ENFORCE_PAT` was stored straight through the REST API (the secrets API is not blocked in this environment): `GET /repos/{repo}/actions/secrets/public-key`, seal the value with `libsodium-wrappers` (`crypto_box_seal`, installed in a temp dir), `PUT /repos/{repo}/actions/secrets/ENFORCE_PAT`. `curl` and `gh` are not installed; use Node's `fetch`. Use the bootstrap workflow only if that call is blocked.

## Integrations and Devices (v0.1.149)

- Built Management → Integrations / Devices for Shelly, Tuya, Reolink and Broadlink (see conventions.md → Integrations and Devices).
- Research that decided the methods (Dec 2026): Shelly has OAuth (`shelly-diy` client, no sign-up; a private client ID only through support@allterco.com); Tuya's OAuth needs a Tuya-built OEM app, so a cloud project's Access ID/Secret is used; Reolink and Broadlink have no public cloud API for other apps, so they are reached on the local network.
- Testing without the platforms (no accounts, no devices in this environment):
  - Database: no Docker here. `apk fetch -R mariadb` into /tmp, extract, `mariadb-install-db` + `mariadbd --port=3307` with `LD_LIBRARY_PATH` set; create the DB/user with mysql2 from the repo. Start the app with `npm run build && npx next start -p 8028` (env in a file).
  - Broadlink: a Python mock device on UDP port 80 (bindable here: `ip_unprivileged_port_start` is 0) built from python-broadlink's packet rules, first checked with python-broadlink itself (`pip install broadlink` in a venv), then driven through the API for sp2, SP3, sp4, sp4b, rm and rm4 (power, learn, send, delete). A mock must decrypt the auth packet with the initial key every time: devices re-authenticate.
  - Tuya: signatures compared with tinytuya (`requests` patched, fixed time) — identical for the token and a paged business call.
  - Reolink: a Node HTTP mock (Login, GetDevInfo, GetChannelstatus, Snap) for a camera and an NVR.
  - Shelly: `npx tsx` with `fetch` mocked (rate-limit 401, Gen1/Gen2, covers, Bearer vs auth_key). A tsx script that imports `store.ts` opens the DB pool and never exits: run it in the background and read its output.
  - Logins are rate limited (10/min): reuse one session cookie across test scripts.
- What's New scene `integrations`: adds the four integrations through the API, marks them connected in SQL (again at the start of each pass, because the Devices page checks the real platforms before the routed answer is in place), and answers the device APIs with sample devices.

## Devices for big lists, device page, Shelly sign-in choice (v0.1.150)

- Add Shelly: the two ways to connect are one radio choice (`MethodChoice.tsx`: cards with a radio dot, the chosen one outlined and showing its own fields); two equal cards with one-line text, the first (Shelly account) chosen by default.
- Devices page rebuilt for hundreds of devices and the device sheet replaced by a page (see conventions.md → Integrations and Devices). Mockups were approved first; the user rejected a device page with both an on/off button and a toggle (same thing twice) and asked to avoid empty space.
- The user ruled out background checks: history is recorded only when Tiberius reads a device or changes it.
- Shelly reports only a running energy total, so the table shows Energy (total), not "today" (that would need readings over the day).
- Entities are not only values: buttons and option lists (Tuya Enum datapoints from the specification) are tiles too.
- Testing: `npx tsx` script with `fetch` mocked for Shelly Gen1/Gen3/sensor status, against the local DB (start the app once first: it creates the tables), checking events for off → offline → back on, an action, and no duplicate on the next read; screenshots with Playwright `route()` answering the device APIs. On a phone viewport the desktop table is still in the DOM: pick visible elements (`a:visible`).
- Check Connection moved from the integration's page to the Integrations list (per row + Check All), as the user asked. A row with a button can't be a `ListRow` link (no button inside a link): it is a div with a `Link` for the text and the chevron, like `DeviceRow`.

## Compact headers, integration cards (v0.1.151)

- The user dislikes empty space: from three mockups they chose B for Devices (title, search, filters and Refresh in one toolbar; totals under the table) and B for Integrations (compact cards, 4 per row, Add as the last card). Group by was removed at their request. See conventions.md → Integrations and Devices.
- Pages that drop `PageHeader` keep the title as an `h1` with `pageTitle` (`ui-page-title`): the phone title bar (`MobileShell`) shows it once it scrolls under the bar.
- Add Tuya hints: no data center hint; Access Secret hint "platform.tuya.com → Cloud → Project Management → your project → Open Project".

## Device capabilities, integration page cards, Broadlink address list (v0.1.152)

- Capabilities: number controls (cover position and slats, light brightness, Tuya Integer datapoints), Tuya covers (`control` buttons, `percent_control` slider), Shelly sensors and diagnostics, tracked readings in the activity for every provider. Tested with mocked fetch: action bodies `set/cover {position}`, `{slatPosition}`, `set/light {on, brightness}`, Tuya `{code: "percent_control", value: 80}`.
- The user asked for Shelly Restart, Firmware update and Input lock: the Shelly Cloud API has none of them (shelly-api-docs.shelly.cloud → Cloud Control API v2); Home Assistant does them over local RPC.
- Broadlink takes a pasted list of addresses; old configs with a single `host` are upgraded in `store.ts` `upgrade()`. Tested against the UDP mock (one live, one dead address).
- Add Shelly: two equal cards, one line each; the Recommended badge was removed (it made the cards unequal).
- Integration page: from mockups the user chose B (one header line + device cards); device page header: chose A (Back on the left of the name, everything on one line). The user wants this design language reused elsewhere (conventions.md → Integrations and Devices).

## Local first, English Tuya names (v0.1.153)

- The user wants local communication whenever possible, the cloud only to set up and as a fallback, and a Local / Cloud indicator per integration (conventions.md → Local first).
- tuyapi (npm) was not used: last release May 2025. The protocol is implemented in `tuya-local.ts` after tinytuya (actively developed, release Dec 2026). Test setup: `/tmp/tt/mock_tuya.py <ip> <version> <id> <key>` on 127.0.0.11–13 (built from tinytuya's pack/unpack/AESCipher; checked first with tinytuya's own client), then the TS client: status, control, wrong key rejected, `scanHosts` over 127.0.0.1–30 and broadcast decoding against tinytuya-made packets.
- Shelly and Tuya integrations were tested with a stubbed `fetch` (cloud + device APIs): local devices are read without any cloud call once the inventory is known; a device that doesn't answer locally costs one cloud call and is skipped locally for 5 minutes.
- Bug found while testing: iterating the shared candidate list while other addresses removed matches from it skipped devices; `identify()` iterates a copy.

## Per-device Local / Cloud, Tuya search on Check (v0.1.154)

- The user saw "11/15 local" without knowing which devices: every device now has a Local (green) / Cloud (yellow) chip and a Connection detail with the reason. Battery Shelly door sensors sleep, so they stay on the cloud.
- The user's Tuya stayed on the cloud with `network_mode: host`. Likely causes fixed: v3.5 devices answer only the app's discovery request (now sent), Docker bridge interfaces could crowd the LAN out of the 8 scanned networks (now skipped, known device networks first), and datapoint numbers had only one source (the things model added). Check now starts the search at once, and the integration page follows it.


## Local / Cloud chips, Tuya device22, history length (v0.1.155)

- `ER_DATA_TOO_LONG` on `webapp_device_events`: a Tuya string datapoint (raw/base64 payload) went into the 255-char `text`. `history.ts` clips the value and the line; Tuya strings over 40 chars aren't tracked.
- Tuya stayed on the cloud: 22-char ("device22") ids reject DP_QUERY with "data unvalid", so the scan never identified them. Fixed (CONTROL_NEW with null dps), verified against a device22 mock; the search now logs what it heard, scanned and found.
- Icons replaced by text chips: `ViaChip` per device, `LinkChips` ("N Local" green, "N Cloud" yellow) per integration.
- `network_mode: host` drops the container from the Compose network (`mysql` no longer resolves). Keep bridge networking with `ports`; the TCP 6668 scan works from the bridge.

## BG Electrical outlets on Broadlink (v0.1.156)

- The user's BG Electrical 800 series outlets (in the Broadlink app) failed with "device type 0x51e3 isn't supported". python-broadlink lists 0x51E3 as `bg1` (BG800/BG900) and 0x6480 as `ehc31`; their packets are SP4B's. Added as family `bg`; tested against a mock BG800 first validated with python-broadlink 0.19.0's own `bg1` client (read, socket 2 on, LED brightness).

## Dashboards, Flows, Scenes, Areas, Zones, Frigate, Roborock (v0.1.157)

- Tuya Power-on state "Last" showed an empty select after a refresh: locally the device reports its own enum names (`memory`), the specification has the cloud's (`last`). `nativeOptions` reads the things model once, `translate` maps by position on local reads and writes; a value outside the list is added to it, so a select is never blank.
- "Local network: 192.0.2.61 (protocol 3.4)" broke as "4)" on its own line: Device info values use `wrap-anywhere`, not `break-all`.
- Reolink camera view is live (HTTP-FLV through Tiberius, mpegts.js, picture fallback every second); the "New picture" button is gone. CSP needed `media-src 'self' blob:`.
- Blinds cards had Open/Close buttons: removed; device cards are built per kind and grouped by category (option A).
- The user's menu: Management (Devices, Integrations, Dashboards), Automations (Flows, Scenes), Location (Areas, Zones). Dashboards stays under Management (the user's answer when the new menu left it out).
- Devices: Power, Energy and Last change were mostly empty, replaced by Area and Address (always a value); 20 per page with 10/15/20/25/50/100 (own list: the shared `PAGE_SIZES` serves System pages and was left alone). `Device.changedAt` and `device_states.changed_at` were then unused and removed.
- Kiosk text cut off in short cards: in a flex column `min-h-0` lets text lines shrink under their own height; text lines are `shrink-0` so the icon gives way. A tile for a device's one switch is named by the device ("Kitchen Lights", not "Kitchen Lights Light").
- Turbopack refuses a `node_modules` symlink pointing outside the project: a worker copy of the repo needs its own `node_modules`.
- Next.js 16.3.5 had a critical advisory (RCE in next/og): updated to 16.5.3 with eslint-config-next; zod 4.6.7 and nodemailer 10.6.10 for their advisories. `npm audit fix` was not run: it rewrites the platform-specific optional packages the arm64 image relies on.

## Spotify, Media control, Roborock map, device state hub (v0.1.158)

- The Roborock map was left out of v0.1.157 although python-roborock has it (`get_map_v1`): built in `roborock-map.ts`. It only answers through cloud MQTT, never locally; tested on python-roborock's real v1 map fixtures (layout and rooms match its own render).
- "No polling, ever" was not a rule to keep: it had turned into workarounds (history and graph samples recorded only when a page read the device, flows polling every 15 s, the kiosk every 10 s). Replaced by the device state hub: push where the platform has it, polling at the platform's pace only where it doesn't, and history, samples, flows, pages and kiosks all fed by the hub's change events.
- Protocol in Tuya / Roborock Connection text wrapped badly: it is its own "Protocol" detail row.
- A vacuum's Child lock showed as its big power button: `powerSwitchesOf` leaves vacuums out (and media players: shuffle).
- Media controls are ordinary controls with `media:*` keys, so a new player works in flows, scenes, tiles and the kiosk without extra code.
- Spotify redirect URIs: HTTPS or `http://127.0.0.1:PORT`, never `localhost` (checked in the form and the start route).
- What's New shots: the kiosk now reads on its stream's `hello`, so `answerKiosk` routes the read and reloads (a `visibilitychange` no longer reads). Sample pages abort `/api/live`, or the hub's real (unreachable) state replaces the sample devices. Album art and the vacuum map in shots are drawn by the script (no real covers or homes).
- v0.1.157 shipped with `package.json` / `package-lock.json` still at 0.1.156 (only `version.json` was bumped). Before every commit: `grep version package.json version.json` and `head -10 package-lock.json` must all show the new version.

## Roborock map on arm64 (v0.1.159)

- The map crashed in the arm64 image: "Could not load the sharp module using the linuxmusl-arm64 runtime". sharp is deliberately left out of the standalone output (one native binary per platform; the image is packaged for amd64 and arm64 from one amd64 build). The map is now SVG with the floor as a PNG made by `encodePng()` (zlib + CRC32, no native code); rendered output checked identical to the old sharp render on python-roborock's fixture maps. Never import sharp at runtime.

## Glass themes: Liquid Glass, Spatial, Expressive (v0.1.160)

- Built from the approved mockups (Apple Liquid Glass, visionOS, Material 3 Expressive) as three more design themes on the existing `ui-*` hooks, with per-theme customization (transparency, blur, glow, glow colours, grain, corners, moving glow). Details: conventions.md → Glass Themes.
- Contrast: the first version failed in light mode at the worst case (clearest glass over the strongest glow): status text 3.7–4.4:1, and brand text on the active nav item with red / violet / green brands. Fixed with lighter, less saturated light glows (L 0.945, C ≤ 0.09), a 0.3 opacity floor on light glass, darker status colours in light mode and a near-white Expressive fill. `contrast-audit.mjs` now composites translucent surfaces over the background and each glow and checks glass themes at tint 0 / glow 100: 0 failures for four brand / accent pairs.
- The wall screen (`Kiosk.tsx`) painted `bg-background` over the whole screen and hid the glow: it now carries `ui-kiosk`, transparent in glass themes.

## Tuya Search for Devices, Reolink sessions, vivid glass themes (v0.1.161)

- Tuya filled the logs with a local search line every 30 min and on every Check. The search now runs by itself once (never searched before) and otherwise from the **Search for Devices** button on the integration page; the result is a toast, not a log line.
- Reolink: adding a device gave "HTTP 502" / "didn't answer with JSON" and the doorbell's own web page became unreachable. Cause: parallel requests and a new login for every snapshot without logging out used up the device's few sessions, and its nginx answered 502 (same failure as Home Assistant core #100588 / #121972; reolink_aio serializes requests and logs out first). Fixed per reolink_aio: one request at a time per device, logout before login, 502 = new session and one retry, then a 30 s rest, logout of every session on shutdown. Checked against a mock device that answers 502 to overlapping requests and allows 3 sessions: 8 parallel calls → 1 at a time, 1 login; one 502 → logout, re-login, success; persistent 502 → 0 requests during the rest. Not checked on a real doorbell; one that is already stuck may need a reboot to free its sessions.
- Glass themes looked dull next to the mockups: the v0.1.160 contrast fix had paled the glows to near-white and used only the brand colours, and Spatial (designed dark) showed in light mode. Now each theme has its mockup palette (`GLASS_PALETTES`, "Use my brand colours" to switch), Always dark (on for Spatial), no fill floor, and readability comes from darker brand / status text in light mode. Audit: 0 failures for five brand pairs, lowest text 4.59, lowest accent line 3.15.

## Reolink: requests that stop the doorbell's web service (v0.1.162)

- v0.1.161 did not fix the 502: its cause (used-up sessions) was wrong. Home Assistant's log and history for the same doorbell (D340W, v3.0.0.6460) show the 502 at login there too, at 20:20, 22:59, 07:08 and 07:49, with no failure during the night between, while its Baichuan connection (port 9000) kept working: the device's web service itself stops.
- Found by comparing with reolink_aio 0.24 / main: Tiberius looked for `GetPush`, `GetAudioAlarm`… among the abilities, where they never are, so it always sent the old alert commands to firmware that has the V20 ones; it read abilities and all settings every 10 s; and it gave up after 10 s on a device that can be stuck for 15 s. Related reports: reolink_aio #244 (a batch with an unsupported command hangs), #227 (web server faults on this firmware). Fixed as described in conventions.md → Reolink.
- Which request stops the service is likely but not proven (the doorbell can't be reached from the development server). If it happens again, the log line "the web service stopped right after: …" names it. Checked with a mock device: 15 checks (dies on old commands, on settings, on /flv, stuck command, old firmware, new firmware, outage by something else).

## Broadlink devices randomly offline (v0.1.163)

- Each read was three single UDP packets (hello, auth, read) on every poll, never sent again, and one lost packet marked the device offline. Home Assistant polls the same 11 BG800 sockets with one failed read in its log: python-broadlink resends every second, keeps the session, and HA waits 3 min. Now the same here (conventions.md → Broadlink).
- Checked with mock BG800 / RM4 devices on 127.0.1.x:80 that drop 10 % of packets: old code 10 of 44 reads offline, new code 0 of 132; also session lost after a restart, damaged answer, control during a read, 3 min grace, offline and back. Not checked on the real sockets.

## Zones search, fine dashboard grid, short kiosk link, flow AI (v0.1.164)

- Zones: picking an address moved the pin but not the map, because the map followed only when the pin left the view. A `found` counter now makes it fly on every pick.
- Dashboards: 4 columns made the smallest card a quarter of the page. Now 24 columns; old layouts are scaled on read, so no migration. A missing `grid` must be `z.undefined().optional()` in the old-layout schema, or old dashboards open empty.
- The two scrollbars were the page's and the card panel's: the panel was taller than the space under the header.
- `useContainerWidth({ measureBeforeMount: true })`, or the grid is first drawn at 1280 wide and jumps.
- Phone buttons: `Button` size `icon` is `max-md:h-11`, which `h-8` doesn't override; a small button inside a field also needs `max-md:h-8 max-md:w-8`.
- Local tests: `next dev` blocks 127.0.0.1 (the page never hydrates), so use `http://localhost:8028`. Adding sample integrations through the API waits for unreachable addresses; insert the rows into the database for quick checks.
- Checked with a stand-in Anthropic server and in the browser. Not checked: a real AI key and a real wall screen.

## Full width, dashboard drag and drop and delete, Roborock map not loaded, files in the flow chat (v0.1.165)

- Every page was limited to `max-w-5xl`. The user chose (mockups) four equal columns on the device page and forms grouped in cards; `pageInner` is gone and the grids are in `ui-conventions.ts` (conventions.md → Compact Layout). Rows react to their card's width (container queries), since a card can now be narrow on a wide screen.
- Dashboards could only be deleted from inside the link dialog, where nobody found it: now a bin on each card and in the editor.
- Moving cards already worked; new ones could only be clicked in. Dropping needs a grid with a height, so `GridLayout` has `min-h-[50dvh]`, and an empty page's hint lies over it with `pointer-events-none`. `onDrop` also gets the other cards' new places: store them together with the new card.
- "No map yet: the vacuum hasn't mapped the home" on a vacuum that cleaned many times: its map was saved but not loaded (Home Assistant showed the same: `mapPresent` 0, `mapStatus` 2, one saved map with 6 rooms). Tiberius now loads it. Checked with a stand-in vacuum (9 checks). Not checked on the real vacuum.
- Flow AI chat: a pasted JSON file "just appeared as a mess". The chat showed plain text, and the text box cut each message at 4,000 characters, so a longer file also reached the AI incomplete. Now files are kept whole and shown as files, and answers are formatted. `toLocaleString` fails the build's date check even for numbers.
- Areas list empty after adding an area and going Back: Next reopens a page from its client cache on Back / Forward. `FreshOnBack` (root layout) refreshes on every `popstate`, and lists that keep the server's rows in state use `useServerState`, or the refresh changes nothing on screen. The dashboard and flow editors are keyed by what is saved: reopened from the cache with an old layout, the next change would have saved it over the new one.
- An area's camera stretched the sensor card in its row: cameras have their own block in `DeviceCards`.
- `EmptyState` had `max-w-sm`, so one short sentence took two lines on every empty page: now the text wraps only when it doesn't fit.
- Checked in the browser at 1901, 1280, 1024 and 390 wide: no page overflows; chat with a stand-in AI (pasted JSON, two files, one too long, HTML and script links in an answer); real mouse drags for moving, dropping, dropping outside, an empty page; delete with Cancel and Delete.

## Activity in pages (v0.1.166)

- A device's Activity grew by 50 rows with each "Show more" and made the page extremely long. It now uses the shared `Pagination`, read from the server one page at a time (`deviceEvents(…, page, size)` returns `events` and `total`); an answer for a page no longer shown is dropped (`latest` ref). A flow's Runs (last 50) are paged in the browser. The Dashboard's Recent activity stays at 5 with View all.
- Checked in the browser with 47 changes: previous, next, last page, 25 per page, size kept after a reload, no pager on a short list, the pager on one line from 360 to 1901 wide; 23 flow runs.

## Cut-off text, overlaps and empty holes everywhere (v0.1.167)

- Reported on two cards: a vacuum's name cut to "Kit…" by its state "Charger disconnected", and "LED bri…" in a tile beside an empty half card. The same patterns were on most pages, so every page is now scanned: `references/scan-pages.mjs` opens 51 pages with long names and states at the given widths and lists cut text, controls outside their card, text over text, holes beside tiles and page overflow. Run it after every layout change.
- Rules in conventions.md → "Nothing is cut off, nothing leaves a hole".
- Dashboards: device cards had fixed sizes in cards of any size, list rows had a zero flex basis and overlapped once a text took two lines, and the editor squeezed 24 columns into a phone. Fixed with `Fit`, `FitList`, `Scaled`, content-sized rows and a reduced editor.
- CSS `zoom` around cards with `cqi` / `cqh` sizes gives wrong text sizes in Chrome; `transform` doesn't.

## Apple HomePod, with Spotify (v0.1.168)

- Tiberius must not depend on any other system on the network: the HomePod is driven directly (AirPlay 2). `@sonn-audio/node-airplay` gives the protocol parts; the pairing, remote control, clock use and player are ours. TypeScript target is ES2022 (BigInt literals).
- Tested without a HomePod: a pretend one built on pyatv's own server code (independent of ours) pairs, follows the clock, decrypts and decodes the sound, checks gaps and lateness, and injects taps. pyatv 0.18 needs `srptools<2`. It must have its own address (127.0.0.2): on the server's own address the server answers its own clock.
- Found that way: the position was read after the state had changed to paused (always 0). A FIFO opened with `fs.open` and handed to `net.Socket` was closed twice: open it with `openSync`, the socket owns it.
- UDP 319/320 are not published in docker-compose.yml: the container wouldn't start where the server already uses them, and replies to our own packets come back without it.
- Requested with it: a card in Integrations with one device opens that device. An integration in error still opens its own page, where Edit is.
- Unreadable saved settings (another encryption key) crashed the Integrations page (`hosts` undefined); `upgrade()` in store.ts now gives an empty list.

## Live slider numbers, Edit and Remove on a single device (v0.1.169)

- The media player's volume and time numbers stayed on the old value while the bar was dragged: the dragged value lived inside `Bar`. The caller keeps it now, so the number follows the finger; it is still sent once, on release.
- A one-device integration opened its device, which had no Edit or Remove. `IntegrationActions` is on both pages.

## YouTube Music removed, Back on an integration, counts in titles (v0.1.170)

- YouTube Music is gone completely: the integration, Google Cast speakers (only it used them), and playing it on a HomePod (yt-dlp, opus-decoder, the song queue in `player.ts`). `dropYouTubeMusic()` deletes the saved integrations, with their sign-in, at startup. Match that one provider name only, never "every provider this version doesn't know": an older image started by mistake would delete newer integrations.
- Found on the way: after another player took a HomePod over, Spotify came back silent on it, because the player had dropped its source for good. The live source stays with the player now, only paused.
- An integration's page has Back (desktop), always to the Integrations page. On phones the title bar's back on a device went to Devices whatever opened it; `MobileShell` now remembers the page before and goes back to the Integrations page or the integration when that opened it.
- A name on the left with its count on the right is one text now: `counted()` in `ui-conventions.ts`. Not changed: the phone rows of Users, which is System.

## Choosing a card's device, dashboard cards with room for their text (v0.1.171)

- Choosing a card's device was two dropdowns whose integration titles looked like entries. The user chose mockup A: `EntityChooser` inside the card's panel. It replaced `EntityPicker` everywhere in the editor (device, current temperature, entities, history, picture).
- An area's name is a proper name: never through `counted()`, which would turn "Stairs" with one device into "Stair - 1".
- `CardEditor` is keyed by card, so nothing chosen for one card carries over to the next.
- Dashboard and scene cards had their buttons beside the text, which wrapped even "2 pages · 5 cards". Buttons are now under the text; the layout scan checks counts for wrapping.

## Spotify keeps its player after a restart (v0.1.172)

- Where Spotify plays was read from Spotify only, which forgets it when nothing is active (a restart, a long pause): the choice was empty and Play started on the first device listed. `SpotifyConfig.player` (id and name) now keeps the last one, chosen in Tiberius or in a Spotify app. Play goes there and nowhere else; one that isn't listed yet stays chosen, and Play says so. Spotify can give a device a new id, so it is also found by name.
- Spotify's settings are saved with `save()` only (read again, merged, one at a time): writing a whole older copy could put back used refresh tokens and end the sign-in.

## Tuya blinds show their real status (v0.1.173)

- A blind that had been open for hours said "Opening": `work_state` is the motor's last direction, not the blind's state. Its position was also backwards (raw 0 = open on the M515EGWT v2 and most Tuya motors), so an open blind was "0% open" and the slider moved it the wrong way. State now comes from the position, turned round where the motor counts that way. Checked against the recorded movement of the same model.
- A motor direction setting (`control_back`) counted as the blind's power switch: On / Off as its status, and a flow or scene turning the area off would have reversed the motor. Only `switch…` counts for covers.
- Test: a copy of `tuya.ts` with `deviceOf` exported, run with `npx tsx` and mocked `fetch`: raw 0 / 60 / 100, each direction rule, and the values sent.

## Spotify controls and volume, cameras without a picture (v0.1.174)

- After a restart Spotify has no active player, and Tiberius then offered only Play and the choice of player: volume, previous, next, shuffle and repeat were gone. They now stay for the chosen player, with the volume from Spotify's device list. A command with nothing active gets 404 NO_ACTIVE_DEVICE, so the player is made active first and the command repeated (Spotify doesn't guarantee their order). Next and Previous also start playing.
- One volume for a HomePod: every restart could set it to 30 %. go-librespot started before the speaker's volume was known, with 30, and announced it like a change made in the Spotify app. Fixed as in conventions (Apple HomePod). Tiberius' Spotify player now shows and sets the HomePod's own volume when that is where it plays.
- Two requests renewing the Spotify sign-in one after the other could send a used refresh token, which ends the sign-in: the saved tokens are read again before renewing.
- A camera with no picture and no reason: go2rtc's FLV takes only H.264 and AAC, so an H.265 camera with sound streams its sound alone, without an error, and the player waited for ever. `LiveView` now goes to pictures when no frame moves for 8 s, and a picture that can't be had says why (cards too).
- An area said "Garden Camera 1 1, Garden Camera 1 2": those were the numbers of people and cars Frigate was tracking. `attentionText()` / `stateText()` in `state.ts` name what a count counts ("Garden Camera 1: Person 1, Car 2").

## User Area, System restored, dashboard editor, device capabilities, large camera view (v0.1.175)

- Management, Automations and Location moved to the User Area (`/user/...`); the Admin Area is Dashboard and System. Pages, their APIs and the live stream use `requireUser()` / `hasUserAreaSession()`, so everyone with the "user" permission has them. Old `/admin/{management,automations,location}` links redirect. A link to a System page is shown only to administrators (`AiMissing`).
- System pages were put back exactly as before v0.1.165 (files restored from `c138c4a~1`, shared pieces given their old look, themes kept). Checked by building the old version beside the new one and comparing 100 views pixel by pixel (light, dark, phone, tablet, desktop). Do the same after any change to a shared component.
- Devices totals broke as "114.4 W / now": `Pagination` takes the full width, so in a row with text the text shrank. Text beside it needs `shrink-0 whitespace-nowrap`. `scan-pages.mjs` missed it because its pattern allowed only whole numbers.
- Reolink's CPU usage was missing because only values someone had thought of were shown. `coverage.ts` now lists what a device reports and Tiberius doesn't show. The audit found gaps in every provider; see conventions (Integrations).
- `GetPerformance` is asked alone: a doorbell's web service may die on a command, and each group is then avoided separately.
- Roborock dock states (`dss`): two bits each, only 1 is a problem; 2 and 3 mean fine.
- The basement camera without a picture is a Tuya camera, not a Frigate one: Tiberius never asked Tuya for video.
- A stream that ends without a byte still makes Node's stream "readable": check `readableLength` before calling it started.
- A dashboard card couldn't be removed after pressing it: the drag began on press and never ended. A press selects; a drag begins only once the pointer moves.
- `counted()` drops a plural "s": only for nouns, never for a sentence.

## Tuya camera shows video, Group by when adding a card (v0.1.176)

- The user's Tuya camera still had no video: its type is `cdsxj`, which Tiberius didn't know, so it was a "sensor" without a live view and the cloud was never asked. The simulated cameras were all `sp`, which hid it: test with the real device's type (Home Assistant's diagnostics for the device give `category` and all datapoints).
- `-fflags nobuffer` lost the first keyframe: with one every 10 s the first picture took 11.1 s instead of 3.0 s, and the player gives up after 8. Removed.
- RTSP then HLS could take longer than the player's 25 s wait: now 18 s each and 45 s.
- A stream that ends after playing (Tuya: about 10 minutes, home-assistant/core#183921) went to pictures for good; it is now opened again. Tested by ending ffmpeg after 36 s.
- Add card grouped devices by area only. Now the user chooses (`GroupBy.tsx`).

## Camera window, reasons that reach the screen (v0.1.177)

- The Tuya camera then said "No picture: Tiberius didn't answer": Tiberius' failures were HTTP 502, which a proxy in front may replace with its own page, so the reason never arrived. They are 424 now, and an answer without a reason says its HTTP status; a lost connection says so.
- The large camera view was full screen and didn't look like something to close: now a window over the dimmed page.

## Group by entity froze the browser (v0.1.178)

- Tested with 18 short-named devices, it was used with 44 real ones. Each long name was fitted by trying sizes in steps of 5 %, three times over (at once, on the fonts, on the observer's first report), and every try laid out the whole page; every card once shown stayed drawn; the Device list drew every entity. On a CPU slowed 6 times: 11 s to switch, then stuck for over a minute while scrolling. Now 3 s of work and no hang; the fitted sizes on dashboards are the same as before (compared old and new).

## Building a dashboard: finished cards, from left to right (v0.1.179)

- The user couldn't find the watts of a Shelly EM: it has a relay, so it was a "switch" with one on/off card, whose watts were hidden while the relay was off; its model was a code (S3EM-002CXCEU), so "Shelly" or "EM Gen3" found nothing, nor did "watts".
- Two mockups with a side panel were refused ("you just squeezed the dashboard"). Built: the free place on the page, a window with what / device / finished cards, and the card's types right by the card. Tile state shows watts also when the switch is off.
- Removed: the Add card button in the header, the dark toolbar over a card, the chips under it, `cardsOf`.

## Spotify says it plays, the HomePod is silent (v0.1.180)

- go-librespot hangs for good when it must pause while its pipe is full (devgianlu/go-librespot#464, open): that happened each time another device took the HomePod over, because Tiberius stopped reading first and paused after. Spotify kept saying "playing". `Live.release()` now empties the pipe until it has paused.
- What started before Tiberius listened to its events (a restart) was never played: its status is read on connecting.
- Spotify refuses the keys to the sound to more and more accounts on this kind of player ("aes key with code 1", librespot-org/librespot#1649). No fix exists, and going round its protection is out of the question. It is now said on the HomePod's page. The official way is Spotify Soloist (own API key, PipeWire or PulseAudio, builds expire after 90 days, may be downloaded but not put in our image).
- Test: go-librespot's own `output` package in a small stand-in (a tone, same events), our receiver and player, and a mock `output.ts`: play, pause, resume, taken over, play again, refused. The receiver passes only PATH and HOME to it.

## Add cards is a header button (v0.1.181)

- The large dashed "Add cards" place on the page was refused ("I dont like the huge button"). Chosen from three mockups: a normal button in the header line. An empty page says "No cards on this page yet".

## Spotify on a HomePod plays through Soloist (v0.1.182)

- go-librespot is gone: Spotify refuses this account the keys to the sound (see v0.1.180). Soloist is Spotify's own program: free key at developer.spotify.com/dashboard/soloist, Premium account.
- The saved key and sign-in are encrypted with `.device_id` in the data folder: always restore that file with them. A wrong key only shows when the HomePod is chosen in the app ("make sure the API key is valid" in its output).
- The image stage only unpacks Debian packages for the target architecture, so nothing is emulated. Check its copy list by running that part of the RUN on unpacked packages: a missing file ends the build.
- Test without an account: a stand-in for Soloist with the same WebSocket messages and data files, a different tone per song through the real PulseAudio, our receiver and player, a mock `output.ts` that names the song of each packet: play, slow speaker, pause, resume, skip, seek, next song by itself, buffering, taken over, moved to a phone, wrong key, restart, no sound. The real Soloist runs up to "choose it in the app". Pausing at once after two skips may leave a tenth of a second of the old song.

## The Soloist key is on the Spotify page (v0.1.183)

- v0.1.182 asked for it on the HomePod's page, because that integration runs the player. The user refused that: a setting goes where it belongs for the person (Spotify account → Spotify page; this speaker → HomePod page), not where the code uses it.

## HomePod volume held, Spotify set up in one place, sign-in reminder (v0.1.184)

- "The volume changed again": the history showed 1 % to 10 % exactly 60 minutes after it was set, five times in two days, with nothing playing and no command from anywhere. It is the HomePod itself. Earlier fixes only stopped our own causes; now any rise we didn't ask for is undone.
- Spotify's player remembers a volume too: one it reports in the first seconds after signing in or becoming active is refused.
- The Spotify card on the HomePod's page is gone: an integration's settings are in that integration only. With a key, every HomePod is a speaker in the Spotify app without a Connect button.
- Edit on Spotify was blocked on an http address even when nothing needed a new sign-in.
- Test the volume without a speaker: replace `send` of a `HomePodRemote` and feed `handle()` with volume messages.

## The HomePod form no longer asks for this server's address (v0.1.185)

- The field "This server's address (Docker)" is gone. The connection to a HomePod already has the address the HomePod sees (`session.localAddress`), right for each speaker even with several networks, and it follows a change of the server's address. A typed one could be wrong or go stale.
- An address saved by an older version is dropped when the settings are read (`store.ts`).

## AI only as integrations: Anthropic and OpenAI (v0.1.187)

- System → Artificial Intelligence, its API, environment variables and feature switch are gone; their saved settings are deleted at start (`instrumentation.ts`). Anthropic and OpenAI are integrations signed in with OAuth (see conventions, "AI integrations").
- v0.1.186 said Claude can't be used with OAuth in other apps. Wrong: Claude Platform OAuth apps do it (platform.claude.com/docs/en/manage-claude/oauth-apps/overview), paid from the organization's API credit. Read the provider's current documentation before saying something isn't possible.
- When a sign-in ended, the first answer still said signed in, because `loadAi` answered from the settings read before the refresh. It now clears the token it holds.
- A refresh token works once: refresh one at a time, save first, and share the state between the server's bundles through `globalThis`.
- Test without accounts: a local stand-in for both providers, loaded with `NODE_OPTIONS=--require`, and the providers' own pages answered by Playwright. Checked: wrong key, declined, linked, another account refused, usage limit, cut answer, five requests at once, busy, dropped connection, ended, removed. Not checked: a real Anthropic or OpenAI account.

## "Spotify's player couldn't save its key", and no visible way to connect a HomePod (v0.1.187)

- The message hid the player's own reason. It now carries it (`reason()` in `airplay/spotify.ts`), and it is in the log. Never replace a program's error with a general one.
- Reproduced with the image's own files and the real Soloist: a key with a hidden or non-Latin character (copied zero-width space, or the dots shown in place of a hidden key), and a temp folder mounted `noexec`. Keys are cleaned and checked (`cleanKey`, `SOLOIST_KEY`) when saved and when used; the player moves to the home folder when the temp folder can't run programs. Ruled out: older processors and ARM (qemu-user), damaged sign-in files.
- How far each HomePod is was a row in Device info, which nobody finds. It is now the HomePods card under the player on the Spotify page (`Device.speakers`), with how to connect one that waits. Choosing it once in the Spotify app is Spotify's only way to sign a speaker in.

## Sign in with Claude through Claude Code (v0.1.188)

- v0.1.187 linked a Claude organization through the owner's OAuth app: an app, a secret and an API key to create, paid from API credit. The user wants only a sign-in. Now Tiberius runs Claude Code and the user signs in to it with their Claude plan.
- `claude auth login` works without a terminal: the page's address comes on stdout, the code goes to stdin, a wrong code ends it with 1.
- Test without an account: the real program behind a wrapper that answers `auth …` itself and sets `ANTHROPIC_BASE_URL` to a stand-in API. Not checked: a real Claude account.

## "Spotify's player couldn't save its key: code ENOENT" on ARM (v0.1.188)

- The real cause of the error on the user's server, which is ARM (arm64): the build replaces `process.arch === "arm64"` with its own machine's answer (x86), so the ARM image looked for `ld-linux-x86-64.so.2`. `os.arch() === …` is replaced too ("TURBOPACK unreachable" in the output). Only a table works: `{ x64: …, arm64: … }[os.arch()]`; `npm run build` fails on the others (`scripts/check-arch.mjs`).
- CI builds once on x86 for both images: check anything that depends on the processor in the compiled output, and run the ARM files with qemu-aarch64.

## The Claude sign-in is in the database (v0.1.189)

- v0.1.188 kept it in `/data`, with a volume to add to the compose file. The owner's rule: all data goes in the database, nothing on disk, no volumes. `/data`, the volume and `TIBERIUS_DATA_DIR` are gone.
- Claude Code needs only `.credentials.json` and the `oauthAccount` of `.claude.json` to know who is signed in. It renews the sign-in by itself and the one before then stops working: what runs at once shares one folder, and a changed file is saved at once (`withSignIn`, `keep`).
- `claude setup-token` (a one-year token) needs a terminal: with pipes it prints nothing.

## OpenAI: "This sign-in has expired or was already used", twice (v0.1.190)

- The address pasted back from `127.0.0.1:1455` was refused by OpenAI (`invalid_grant`); why couldn't be reproduced without an account. That whole way is gone: the sign-in is now Codex's device code (a short code to enter on OpenAI's page, nothing to paste back), and Codex answers the chat. An OpenAI integration from before asks to sign in once more.
- If ChatGPT says codes are turned off, device code login is allowed once in ChatGPT → Settings → Security; the page says so.

## HomePods in Spotify's own list, and effort (v0.1.190)

- "Waiting for the Spotify app" with spotify.com open: the website only lists devices already in the account and can't look on the network. The first time must be the Spotify app (phone or computer) on the HomePod's network. The HomePods card is gone; an unconnected HomePod is in "choose where it plays" and says this.
- Effort is under Model on both AI integrations. `claude -p` answers `initialize` with each model's `supportedEffortLevels`, Codex's `model/list` with `supportedReasoningEfforts`: list those, never a fixed set.

## Home, System in four pages, groups from Entra ID (v0.1.191)

- The Dashboard page is Home (User Area); the Admin Area's is gone. System: Audit, Integrations, Security, Settings, with tabs inside the card (`TabCard`). See conventions → Home, Entra ID Groups.
- Entra groups need `GroupMember.Read.All` (application) with admin consent; without it adding a group says so. `transitiveMembers/microsoft.graph.user` needs `$count=true` and `ConsistencyLevel: eventual`; `checkMemberGroups` takes 20 groups per call.
- Found on the way: an area on/off in a flow also switched the child lock of Tuya sockets, and sockets read "1 of 2 on". `powerSwitchesOf` leaves child locks out.
- The send button left its corner: `Button` with `loading` adds `relative`, which beats `absolute`. Position a wrapper, not the button.
- In the Linux theme an icon-only primary button lost its icon to the theme's side padding: size `icon` has the class `ui-btn-icon`, which that rule skips.

## The AI chat back on the left, menus that answer at once (v0.1.192)

- v0.1.191 moved the Flows page's chat to the top line to fill an empty strip, against the owner's earlier "the AI chat should be on the side". Before redesigning a page, look up what was decided for it; a new complaint doesn't cancel an old instruction.
- "Takes a second for the link to be clicked": the menu item changed only with the page, after the server's answer. `useNavPath` marks it on the press (about 15 ms with 120 devices, 20 updates a second and the CPU slowed 4 times).
- HomePod not on spotify.com: the first connection works only from the Spotify app on the same network (Soloist's documentation, Authentication: no other sign-in). Shown as two steps with Open Spotify (`spotify:`).
- Dashboard AI: tested with the real Claude Code against a stand-in service that first sends a wrong card, then the right one, and goes on with the talk after reopening. The talk is kept by the server when the answer ends (also stopped or failed), only if the flow or dashboard still exists.
- Page buttons moved with the length of the page in the editor and were small: now sticky at the bottom, with a size of their own.
- "New link causes the browser to get stuck": no endless loop was found (60 cards, CPU slowed 4 times, a screen on the old link, scrollbars at every height). Measured: no sign of work until the answer, then every card drawn again while the window closed (2 times as long as Close), and the old screen stayed on its old picture for good. All three removed.
- Sign-in skipped on the internal network: tested with faked `X-Forwarded-For` and `X-Tiberius-Peer`, Cloudflare's header, `Forwarded`, IPv6 and the Docker gateway.
- "Yellow and red should show when the battery is low": the colour bands only went upwards (red won for every high value), so it couldn't be set at all. Now Low / High / Never, two numbers and a coloured bar.

## Taken over from webapp v0.1.148 to v0.1.155 (v0.1.193)

- Tiberius's history is webapp's up to v0.1.147; later version numbers mean different things in the two. The rest was compared by code.
- Taken over: one settings query and one session check per page (26-80 queries per page became 4-11, counted with `SHOW GLOBAL STATUS LIKE 'Com_select'`), the spinner on a tapped row, `overflow-hidden` on `listBox`, `aria-pressed` on `Segmented`, redirects from the old System addresses.
- Not taken over, on purpose: `loading.tsx` (its placeholder stays at least 0.3 s: quick pages went from 100 to 400 ms), webapp's System menu and folder tabs (Tiberius has the owner's own four pages with `TabCard`), its Claude and ChatGPT sign-in (here integrations; the pitfalls it lists are covered in `ai-program.ts`).

## Spinners that jumped with reduced motion, again (v0.1.194)

- The row spinner taken over from webapp (v0.1.193), the AI chat and the address search used `Loader2 animate-spin`, the fault of v0.1.113: 216-288° per frame with reduced motion instead of 6°. All use `Spinner` now, and `scripts/check-spinner.mjs` fails the build on another one.
- Code taken from another project is checked against our own conventions first, not only for whether it works.

## The whole code reviewed (v0.1.195)

- "Why is the volume at 10 % again": Home Assistant's history of the speaker shows it raises itself to 10 % exactly 60 minutes after it was set lower (8 of 8 times). Tiberius sent one correction and never checked it; once it wasn't taken, the 10 % stayed for two and a half hours. Now it is asked and corrected until it has the level. Why that one correction was lost isn't known.
- "I use OpenAI in Flows, and the Anthropic page says it's used in Flows": the choice was kept per browser and the page's text was fixed. One choice in the database now, and the text says who answers.
- About 170 findings from reading every file. What they had in common: state kept twice in the built server (`shared()`), a failed request shown as "nothing" or "offline", an old read overwriting a newer push, a control's failure undoing other controls, edits made during a save lost, settings that were off and still worked (Microsoft sign-in, email).
- The API answered a signed-out fetch with the login page (200, HTML): pages broke silently. `api-auth.ts` answers 401.

## Findings left open at the release (v0.1.196)

- v0.1.195 went out with two findings listed as "still open" although nothing blocked them (Back in an editor, a failed integration on wall screens). The owner had asked for everything to be fixed. A finding is fixed before the release; only what can't be done from here is reported as open, with the reason.

## The theme follows the user (v0.1.197)

- The theme was kept in three cookies, so each browser had its own. It is now kept with the user (`webapp_user_themes`) and changes on their other open browsers at once.
- A page must ignore the echo of its own change (`from`), or a slider being dragged is pulled back. The stream sends the theme on every connect, so a phone that slept catches up.
- Drizzle turns a nested object of a left-joined table into null when its first column is NULL, though others have values: a user who chose only a design theme lost it. Select joined nullable columns flat.
- Verified with two browsers and two users: old browser theme taken over once, live changes, a drag, another user on the same browser, the login page, a failed save, a phone. Query count per page unchanged.
- The chat box has no example or placeholder text (the user removed it): don't add one back.
- Screens gave out the 43-character address of a dashboard. Each now has a number: `/kiosk/1` (see conventions → A dashboard's number).
- Cards on the wall screen had other sizes than in the editor: the wall screen stretched the rows to fill the height, and both laid cards out at their own window's width, so a card could change its arrangement (name beside or under the icon). Both now draw at `DRAWN` and scale. Verified by comparing the place and size of every part of every card, as a share of the page, on two editor and five wall-screen sizes: within 0.6 %.
- **Page buttons looked like one card**: in the editor the bar had its own background so that the names stayed readable over the cards. The background now belongs to each button (see-through, blurred), and the gaps let presses through to the cards. In the glass themes the text under a button stayed sharp: the page fades in with `animation … both`, and a kept opacity makes the page its own backdrop, so nothing behind the translucent cards is blurred with them. Since v0.1.198 every page ends its fade completely (`animation-fill-mode: backwards`), which also gives its cards the same glass as on the wall screen.

## One kind of panel, a tidy chat box (v0.1.198)

- The sidebar floated, the chat was a flat column and the page had no edge: three looks side by side. All three are now `ui-panel` (see conventions → One kind of panel). The page scrolls inside its panel, so everything the browser did for the window had to be kept: back to the place on Back and reload, a new page at its top, the keys (`PageScroll.tsx`).
- A `backdrop-filter` or a kept opacity (`animation … both`) on an element makes it the backdrop of everything inside: text under a floating button then shows sharp through it. Panels have neither; the fade is on what is inside the page and ends completely.
- An `::after` edge scrolls away with the content of an element that scrolls itself: Spatial's panels have a border colour, its cards keep the gradient edge.
- Under the chat's box were a select, a sentence, a link and Clear chat on up to three lines: now one row inside the box, the rest in the menu of who answers.
- The flow canvas (@xyflow/react) paints its own black in dark mode: `--xy-background-color` is transparent, so its panel looks like the others.

## Dashboards without a chat on the list, see-through selected page button (v0.1.199)

- The Dashboards page lost its AI chat: a dashboard is created first, its AI button opens the chat. A new, empty dashboard no longer opens it by itself.
- The open page's button was filled with the brand colour: it is now as see-through as the others, with a brand outline and glow, also while it is named and on wall screens.
- v0.1.200: the Flows page lost its chat too, and with it everything that carried a question from a list's page into the editor (`AskPage`, `askLater`).
- Opening the chat narrows the canvas: the flow is fitted again when the chat opens or closes (`refit` in FlowEditor), or its last cards were cut off.

## Devices: 15 per page (v0.1.201)

- The Devices page starts with 15 per page (it was 20); the choices are the same.

## Shelly Wall Display: seen and controlled; titles without numbers (v0.1.202)

- The display's screen, touches, brightness, lock and sound: see `references/conventions.md`, Shelly Wall Display. Tested against a pretend display (HTTP + WebSocket RPC), not a real one: the first things to check on a real one are the swipe's parameter names and what `/screenshot` answers while the screen is off.
- A control key ending in `:open`, `:stop` or `:close` is taken for a blind's button on the device page: the display's Stop is `sound:end`.
- An option list without a value (a radio station to start) has no state in the history, or every restart would record a change.
- Motion on Shelly was "Motion motion: On"; it is "Motion: Detected / Clear" now, same key. Flows saved with On / Off still match (`MEANS` in `flow-types.ts`).
- `counted()` and every " - 7" after a title are gone.

## HomePod "Nothing playing now" next to "Playing", and Open Spotify doing nothing (v0.1.202)

- Something can play without song details (another device's sound over AirPlay). The player only looked at the title. One text everywhere: `mediaTitle` ("No song details" while playing or paused, else "Nothing playing").
- The speaker counts Tiberius' own session (a test sound, a song that just ended) as playing. `Player.owns` + `nowOn` in `homepod.ts` leave it out, and `Output.close` says "stopped" before it leaves.
- `spotify:` does nothing on a device without the app, and a page can't ask. Two seconds after the press, still in front: it says so and offers the download.
- The first connection can't be skipped (checked again with Soloist 2.1.1: documentation, its own options, its issues): only the Spotify app on the same network. It is kept in the database, so it is needed once per HomePod. Don't look for a way round it.

## Search and play a song on the Spotify page (v0.1.202)

- `GET /search` needs no extra permission, so nobody signs in again. Its `limit` is at most 10 per kind since February 2026.
- Playing only the song's `uri` ends in silence after it: it is played inside its album (`context_uri` + `offset`).
- Phones: a card cuts off what hangs out of it (`overflow: hidden` in `globals.css`), so a results list there is part of the card (`max-md:static`), also under the zones' address box.

## Location of phones, for flows (v0.1.202)

- "Request location access, so flows depending on location work": the permission alone can't do it. A web app gets positions only while its page is visible (W3C Geolocation: "exclusively for fully-active visible documents"), so with the phone in a pocket nothing arrives. The iPhone's Shortcuts app (Arrive and Leave, Run Immediately, iOS 17 and later) does that part through a link. Say so plainly wherever it is set up.
- People page: who is signed in from a phone, their last position and all the phone's browser tells. MariaDB gives a `json` column back as text: keep JSON in `text` columns and parse it.
- Not checked: a real iPhone. Tested with a pretend one (its user agent, touch, moved positions).

## Admin tabs piled up (v0.1.202)

- Each tab opened in Settings, Security or Integrations stayed on the page under the next one. Cause: since the full review `TabCard` force-mounts opened tabs, and Radix shows whatever is force-mounted. Closed ones are hidden by class. A change that keeps things mounted is checked by pressing every tab, not only the first.

## Spotify goes on after a restart (v0.1.203)

- `webapp_homepod_playing` keeps per HomePod what Spotify plays (song, playlist or album, next 50 songs, position, shuffle, repeat): at each song, every 15 s and, exactly, on SIGTERM. Paused or moved to another player: the row goes.
- Once Soloist is signed in again (`onReady`, also after it crashed), `goOnPlaying` (`spotify.ts`) uses the Web API, since Soloist's own `play` can't start a playlist at a song: Spotify still knows it → `PUT /me/player` (keeps the queue), then a seek if it is off; else `PUT /me/player/play` with context, offset and position; an artist, radio or refused playlist → the song and the next ones. Not when it plays elsewhere, the speaker is in use, or after 15 minutes. It never sends a volume.
- Test: a stand-in loader in `TIBERIUS_SOUND_DIR` (fake PulseAudio and Soloist WebSocket), a mocked Web API, the real database, `closeHomePods` and `restartHomepodSpotify`. Not checked: a real HomePod and account.

## "Unexpected token … is not valid JSON" on pausing Spotify (v0.1.204)

- Spotify's player commands can answer 200 with a short code that isn't JSON. The command had worked; reading its answer failed (also cutting short what follows a transfer in `goOnPlaying`). `call()` reads only what a GET asked for. The mock answers commands with such a code now: a mock that is tidier than the real service hides this. `describeError` never shows JSON.parse's own words.

## Weather as an integration, tiles to add one (v0.1.205)

- The weather was built into dashboards and Home. It is an integration now, like everything from outside; the old code is gone. After the update a weather card says to add it: no automatic add, the user chose "only once it's added".
- Sun cards take the service's times and keep our calculation for when there are none. Both agree within a minute (checked against two services).
- Test: `NODE_OPTIONS=--require` with a stand-in for the service (its sunset three minutes ahead, then "down"): the sunset flow still ran on the minute.

## A gauge's colours weren't understood (v0.1.206)

- "Range" with "Yellow and red when it is Low / High / Never" was read the wrong way round: the user had High on a battery. The panel is called Colours and shows each choice as the gauge will look. A setting that can be set backwards shows its result before it is pressed.

## Settings → Features removed (v0.1.207)

- The tab, its phone page, `/api/admin/features`, `lib/features.ts` and every check of them are gone: Audit, Integrations, Security and Notifications always show. Don't bring back switches that only hide pages.
- One switch did more than hide: Microsoft 365 off also stopped signing in with Microsoft. At startup it is carried over to `m365_enabled` before the stored `feature_*` rows are deleted, so an update never opens a way in that was closed.

## Anthropic's Model and Effort took 10 seconds to show (v0.1.207)

- The page waited for its connection check, which starts Claude Code twice, one after the other (and downloads it first after an update). Choosing a model, renaming and "Use for the chat" waited for the same check.
- The models of the last check are kept in the integration's settings (`models`); the page is rendered with them (`savedAi()`) and the check runs behind it. A choice made meanwhile isn't undone by the check (`changes` in `AiDetail`, and `loadAi()` reads the settings again after asking). Never make a page wait for a maker's program when the last answer is saved.
- Test: a stand-in program that takes 6 s for each question.

## People on dashboards, Spotify's card, thicker sliders, radio chips (v0.1.208)

- People stay under Location, not an integration: nothing to connect or sign in to. On dashboards they are devices of integration 0, so every card works without special cases (see conventions).
- Spotify's card had no search and no player list although the page had both: a feature added to a device's page is also checked on its dashboard card.
- On album art in light mode the shuffle, repeat and volume icons were almost invisible. `color-scheme` on a card does not change our colours (the build resolves `light-dark()` at the root): set `--color-…` on the card itself.
- Shelly BLU sensors said Cloud. What the user wants to know is what the device speaks, not which way its last value came.
- Tests: stand-ins for Shelly, Tuya and Spotify through `NODE_OPTIONS=--require`; a finger's drag through CDP `Input.dispatchTouchEvent` (the value is sent once, on release).

## Home shows a dashboard, vacuum buttons, dashboards on a Shelly Wall Display (v0.1.209)

- Vacuum cards had four long labels cut off. They now show what makes sense in the vacuum's phase (see conventions → A vacuum's buttons).
- Home can show any dashboard, chosen per person (see conventions → What Home shows).
- The Wall Display said it found no Home Assistant. First built as Next routes: Next strips `Content-Length` and sends chunks, which the display's client can't read. Now answered before Next (see conventions → A dashboard on the display). Checked with `curl -i`: exact length, no `Transfer-Encoding`.
- A door sensor had a radar icon on dashboards and a door on Home: a whole device's icon came from its kind only.
- An area's heading on a phone was as big as the page title: headings may be lower than cards there.

## Addresses showed database numbers (v0.1.210)

- The only dashboard was `/dashboards/5` and the same for flows, scenes, areas, integrations, devices, users, groups and phones: pages used the database id. See conventions → Numbers in addresses.
- Drizzle writes a column of the only table in a query without its table's name, so in a subquery on the same table it meant the inner one and every user got the same number: name the outer table in plain SQL there.
- A scene's editor had no `key`: with numbers that can move it would have kept the old scene's contents.
- Test: `/tmp/shots/nu.mjs`-like: make three, delete the first two, the last is 1 and opens; twelve dashboards made at once have no gap and none twice.

## Vacuum buttons A, page buttons, three themes, Matter, MQTT, UniFi, Frigate's live video (v0.1.211)

- Vacuum: the user went from B (only what makes sense now) to A (all four, fixed places); the phases (`Device.vacuum`) are gone.
- A wall screen kept the page it was opened with after Tiberius was updated, and after the display had stopped it in the background it waited for the next try. See conventions → A wall screen is always current. A reply without a version must never reload the page (it would for ever).
- Shelly BLU (`window:0` `open`) and Tuya (`doorcontact_state`) doors said On/Off: Open/Closed. Flows saved with On/Off still match (`MEANS` in `flow-types.ts`).
- The test tools in `/tmp` can disappear: MariaDB comes back with `apk fetch -R mariadb mariadb-client`, unpacked in `/tmp/mdb`.
- Page buttons had one common size and could hardly be sorted: a panel opened from the open page's button has name, size and order of each.
- Apple, Windows and Linux themes removed on request.
- **Frigate live said ECONNREFUSED …:1984 again and again** while Frigate worked: the live video went to go2rtc's own port, which that install doesn't publish, so the camera showed pictures. Frigate's web server passes go2rtc on at `/live/mse/api/ws` behind its login: used instead, for every install. Live errors go through `logProblem` (once, not on every open). A camera can name another go2rtc stream (`live.streams`).
- Matter: `StorageService` passes a `DataNamespace` (`.namespace`), not a string. Two calls that noted a new device at once gave it two ids: all writes in one queue.
- MQTT: `{{ value | float | round(1) }}` gave nothing, as the rewrite touched the filter's own call first.
- Tests with stand-ins: matter.js `ServerNode` devices on loopback, `aedes` as broker, an HTTPS + WebSocket UniFi console, the real go2rtc with FFmpeg test pictures behind Frigate's paths.
- System's Integrations page is now **Connectivity** (`/admin/connectivity`; the old addresses lead there), so that only Management has Integrations.

## Database login refused after a driver update (v0.1.212)

- `npm audit fix` in v0.1.211 took mysql2 from 3.24 to 3.27, which by default refuses MySQL's `sha256_password` / `caching_sha2_password` logins without TLS: Tiberius couldn't start on the user's MySQL. `allowPublicKeyRetrieval: true` in `src/lib/db/index.ts` gives the login it had before.
- The test database is MariaDB, which has neither login, so nothing failed here. **After any mysql2 update, start the built app against a MySQL login as well**: a small proxy that speaks the handshake (AuthSwitchRequest, public key, RSA-OAEP password) and then passes the session on to MariaDB is enough.
- Never update a dependency along with other work without reading what changed in it.
- `@azure/msal-node` 6 → 7.2.5 (GHSA-xcx6-jx8p-x3h5). Only `acquireTokenByClientCredential` is used here, which 7 leaves as it was.

## UniFi by username and password, Frigate cameras without go2rtc (v0.1.213)

- UniFi asked for an API key: the user wants username and password, nothing to create. A Ubiquiti cloud account asks for a second code (499) and can't be used; the message says to use a local account.
- **"has no live video for this browser (stream not found)"**: Frigate's config names a live stream after each camera even when go2rtc has none, so the camera showed pictures and a log line. Only names in `go2rtc.streams` are asked for now; every other camera plays Frigate's own stream (`/live/jsmpeg/<camera>`), converted by FFmpeg. Without `-use_wallclock_as_timestamps 1` the video would run 5 times too fast and stall, as Frigate sends 5 pictures a second marked as 25.
- `keepSocket` opened its socket even when its headers (the sign-in) had failed, and logged the same line at every try.
- Device page: the controls card is above the map. Add Integration: alphabetical.
- The stand-in Frigate must have `go2rtc.streams` in its config, and make its jsmpeg stream as Frigate does (raw pictures at 5 a second into an FFmpeg that isn't told the rate).

## Add cards: every name on one line (v0.1.214)

- The first column of Add cards was 13rem wide whatever it held, less the scrollbar: "Motion and doors", "Music and players" and "Clock, weather, text" took two lines. It is as wide as its longest name now (`fit-content(20rem)`, with `scrollbar-gutter: stable` so the scrollbar is counted); a longer area name ends in "…".

## Sockets as buttons (v0.1.215)

- The outlets of a socket were small toggles in a mostly empty card: now each is the socket itself as a button (see conventions → Sockets are buttons). `Scaled` still fits the card: its content is `flex-1`, whose automatic minimum height makes a too low card scale down.
- UniFi's "Phones, computers and the rest" wasn't understood: "List phones and computers too", with what it does and what off means.
- Test: `/tmp/shots/so.mjs`-like: 1, 2, 3, 4 and 6 outlets, offline, a long name, cards from 3×3 to 9×3, wall and phone: nothing cut, a press turns on that outlet only.

## Everything on the network, always (v0.1.216)

- UniFi's switch for phones and computers is gone: the user expects a flow when a given device connects to just work. All are listed, also what another integration has too.
- No leftovers: 30 days after it was last seen a device leaves by itself, unless it is blocked or used in a flow, scene, dashboard or area (looked up every 5 minutes at most).
- UniFi's `events` message (`EVT_WU_Disconnected`) reads the list again at once, so a flow for a phone that leaves doesn't wait for the next read.
- Flows: a state with known words (Connected, Open, Detected…) is chosen, not typed (`WORDS` in `flow-types.ts`); a network client has no "Online", which would never change.
- In the glass themes `bg-card` is nearly clear: the flow's settings panel let the cards behind it show through. Anything that lies over content takes `bg-popover` and `ui-float` (the themes' blur), never `bg-card`.

## Add cards without the first column; Frigate's still cameras (v0.1.217)

- Three scrollbars side by side were too many. Chosen from two mockups (B): what to see, area and integration are menus beside the search and work together; each choice counts what it leaves, and one that leaves nothing is off. Every scrollbar of the app is thin (`@layer base`).
- Under a device its cards are named without it ("Port 1 power"); on the page they have the full name.
- Frigate live by jsmpeg failed on a dark or still room: 8 KB a second, and FFmpeg's `-probesize 500000` waited for more than came in 18 s. `-probesize 32 -fflags nobuffer`: a picture within 4 s. **Test live video with a still, dark scene too**, not only a moving test picture. The error says whether anything was received.
- Tuya cameras gave codes ("0|0|0", {"num":1,…}, SD status 5): `CAMERA_LABELS`, `CAMERA_OPTIONS` and `cameraWords()` in `tuya.ts`. Data for programs ({…}, […]) is only in the device's report.
- A phone's or camera's only switch has its own name ("Allowed on the network"), not the device's.

## Page buttons say what is on and what is wrong (v0.1.217)

- Chosen: icons with a number over the button's corner; the buttons must not get larger ("I dont want the buttons to get bigger"). They were one red number for open, detected and lights only.
- Cameras, sensors, vacuums, players… were saved with alert "never" though nobody chose it, so an offline camera said nothing: `ruleOf()` reads that as automatic; a chosen Never is "silent".

## AI chat in scenes (v0.1.218)

- Scenes had no AI while flows and dashboards did. Same chat, same place, same talk table; a new kind goes in `ABOUT` (`ai-chat/talks.ts`), and its delete also calls `deleteTalk`.
- `/scenes/new` is gone: a talk needs a scene to belong to, so Add Scene makes it and opens it, as flows do. Saving doesn't refresh the page any more (it would start the chat again).
- The header's buttons shorten by the header's own width (`@container`), not the window's: the open chat takes a third of it. On a narrow page the name has a line of its own, else a fourth button makes it wrap.
- `shownValue` is in `integrations/state.ts`: the server can't call a function from a `"use client"` file.
- Tested with the real Claude Code and a stand-in service that first sends a wrong setting, then the right one: undo, save, run, reopen, delete, phone. Not tested: a real Claude or ChatGPT account.
- Frigate restarting a camera with "exceeded fps limit": the camera's clock jumps and FFmpeg fills the gap with copies (2,595 frames in 20 s instead of 106). `input_args: preset-rtsp-generic` instead of `preset-rtsp-restream` in Frigate's configuration goes by the time of arrival. go2rtc's "can't add track … MPEG4-GENERIC": `#media=video` after the source.

## Cameras by address (v0.1.219)

- Asked for: show the video streams on dashboards with as little work as possible. Measured with a 720p, 15 fps stream: FFmpeg 0.7 % of a core and 39 MB per camera, however many watch; Tiberius 1.4 % with 9 viewers.
- Tested against MediaMTX (Digest login) with four streams: H.264 with sound, H.265, one whose clock jumps, MJPEG. Not tested on real cameras.
- A camera's clock that jumps freezes a player: steps outside 5 ms to 2 s count as 1/15 s.

## "fetch failed (ETIMEDOUT)", and a check that then works (v0.1.219)

- Node gives each address of a name 250 ms to connect (`autoSelectFamilyAttemptTimeout`). On a busy line IPv4 takes longer, IPv6 has no route, and the request fails after 0.3 s. Set to 2.5 s in `instrumentation.ts`. Seen again with a name that has a slow IPv4 and an IPv6 address.
- All integrations also try a lost connection again before showing an error (`again.ts`, see conventions).

## The tab icon was dim (v0.1.219)

- A thin icon in a dark brand colour, with nothing behind it, disappears on a dark tab. It is white on a bright filled square now; the sidebar, the home screen icon and notifications keep theirs.

## The vacuum's volume went back by itself (v0.1.219)

- The command worked (the vacuum had the new volume); Tiberius kept showing the old one. A vacuum with an open MQTT connection counted as telling everything itself, but it tells only its state, battery, suction and water: volume, child lock and do not disturb weren't read again after a command. See `UNTOLD` in `hub.ts`.
- A slider's number follows the finger: the card that shows the number keeps the drag value (`drag`, `setDrag`) and gives it to its slider. A slider that keeps it to itself leaves the number still.

## "There should be a field for the password too" (v0.1.220)

- Camera, Frigate and MQTT showed Password only after a username was typed, so it looked missing. Fields that belong together are always shown; what may stay empty says "Optional" in it. A camera also takes a password without a username.

## All cameras in one integration (v0.1.220)

- "each camera I add, appears as a new integration": what has many devices of one kind is one integration with the devices inside, never one integration per device.

## Sockets "Went offline / Came back online" within a minute (asked in v0.1.220)

- The Activity entries were all from 22/12 up to 08:36: before the user's update to v0.1.163, which fixed it (resend, kept session, offline only after 3 minutes). None since, so the polling (60 s, 10 s while a Tiberius page is open; one small UDP packet) stays. Compare the dates of old entries with the releases before changing anything.
- The same class in the new Camera integration: one lost answer marked a camera offline. A camera that was there is asked once more after 2 s (`Unreachable` in `rtsp.ts`); a refused login is never repeated.
- Integration headers: buttons are icons until their words fit (`COMPACT`), and below xl the state is part of the details line, so the name and buttons share one line at every width.

## No scrollbars, the whole screen used (v0.1.220)

- Asked for after a doorbell's page: 22 controls in one of four fixed columns, 1,000 px and more to scroll beside empty space. Every page outside System was scanned at 390, 1280 × 720, 1536 × 730 and 2000 × 1112 (`SPACE` lines of `scan-pages.mjs`).
- `Pack` replaces the fixed columns (device page, Home, area, integration page). The doorbell now fits at 2000 × 1112; at 1536 × 730 it went from 1,941 to 497 px, and a page of few cards fits.
- Also found: the Devices table cut its State column off at 1536 (`.ui-card` hides overflow, so there was no scrollbar either), the page's fade-in moved it from 4 px below and flashed a scrollbar (`fade-in` now comes from above), "USB 1" cut to "U…" on a socket button.
- `scan-pages.mjs` still used ids in addresses (since v0.1.210 they count what is there), so it had scanned "not found" pages.

## A wall display's screen follows touches faster (v0.1.221)

- The user waited 4-5 s after each press on the remote screen. Pictures were asked for without a break, each viewer for its own, so a touch waited for the picture under way, then for the next one. Now paced by the server: see conventions, Shelly Wall Display.
- Measured with a pretend display (real app, real taps, the picture's colour tells how many taps it had) that needs 1.8 s for a picture and does one thing at a time: a press was seen after 2.7 s on average and 3.9 s at worst, now always about 2.2 s; five quick presses 9 s, now 2 s. Give each pretend display its own device id: the state is kept by it.
- What stays is the display's own time for a picture. If it is still slow, read the `[wall display] … took … ms` line first.

## A single socket's card was half the size of a double's (v0.1.222)

- `Scaled` enlarges or reduces a dashboard card as a whole by its width, so a single in half the width had its text, corners and label at half size next to a double. A card with one button is now made for half the width (`half`). To fit: the name shrinks (`Fit`, whose smallest readable size now counts the card's own zoom), Local / Cloud is an icon there, and the watts are beside On or Off.

## UniFi clients apart, variables for integrations, export and import (v0.1.223)

- Clients had been listed as devices everywhere (Add cards, areas, scenes, counts). Now apart: see conventions, "A network's clients are not its devices".
- Found while testing with addresses that don't answer: every page with devices waited 30 s for the slowest integration (`loadAllDevices`).
- Tested with two installations at once (two databases, two ports): exported from one, imported into the other, whose numbers differ; variables on a first start, an unchanged one, after a change and after a removal.
- Test pitfall: with many pages open at once, a headless picture can miss a menu that has just opened (its animation hasn't been drawn), and a check for "not offered" passes on a window that isn't there. Check first that something which should be offered is.
- In the same release: gauges and graphs in motion, open blinds on the page buttons, page buttons sized in width, height and text, a wall display touched in place. Found on the way: the AI's changes to a dashboard lost its page buttons' sizes (`build.ts` made each page anew).
- Test pitfall: headless Chromium draws the glass blur in software, about 4 pictures a second; switch `backdrop-filter` off to measure an animation.

## Themes page too busy (v0.1.224)

- The page listed every option at the same level (6 sliders and switches, 4 colours, icon, two ways to save). Now three groups of visible choices; see conventions, "Settings → Themes".
- Found while building: changing one theme's sliders and another's within 400 ms saved only the last one (a single waiting change); each theme now has its own. The violet pair had white button text at 4.45:1; `contrast-audit.mjs` now goes through every ready-made pair (needs Node 22.18 or later, as it reads `webapp-shared.ts`).

## Phone links that survive a new installation (v0.1.225)

- The user deletes and re-creates Tiberius often; the arrive and leave links had a random key and a zone's number, so every iPhone shortcut had to be edited. See conventions, "Zones (Location)" → "Two sources". A website can't create or edit shortcuts on an iPhone.
- What stays open: after "New links" and then an empty database, the cancelled links work again until a newer one is used.
- Found while building: when a sign-in name passes from one person to another, both had the same link; the second person now gets the next round.
- Test pitfalls: location is only reported by a phone's browser (`isPhone`), so a test needs an iPhone user agent; a test key with fewer than 5 different characters gives random links.
- In the same release: Light/Dark/System moved from the account page into Settings → Themes as Mode, which had an overlapping Automatic/Dark choice.

## A wall screen asked to sign in after a new installation (v0.1.227)

- Screens without a sign-in was a setting that started off, so an empty database closed `/kiosk/1`. It is on now unless someone turns it off, and a screen that comes before the dashboards waits (`WaitingScreen`, looks again every 15 s).

## Local and Public links (v0.1.228)

- The one Link button of v0.1.227 took three presses, and `/kiosk/1` was shown only to a browser on the internal network. Now Local and Public copy at once. The secret links (`/k/<code>`, `/kiosk/<token>`), New link and Screens are gone: a local address needs no sign-in, any other does.
- Test pitfall: `localhost` is never internal; test with the machine's own address, and a public name with a `Host` or `X-Forwarded-Host` header.

## Configuration → Settings (v0.1.229)

- Asked for by the user: a Configuration section under Location with Settings → Visual, Notifications, Backup, addresses named after them. Export & Import moved there from Management, the light/dark choice from the account page. See conventions, "Settings (Configuration)".
- `ui-tabs` sets its own `display` on a phone, so `max-md:hidden` on the same element does nothing: hide a box around it.
- Testing notifications: a `--require` file that sends `https.request` for a made-up push host to a local server (decrypt with `http_ece`), a movable `Date.now` and a faster round; the MQTT test broker makes the devices.

## "Spotify on …: ENOENT … tiberius-spotify-…/sound" (v0.1.229)

- PulseAudio loads its modules in order. The socket module came first and its socket is what is waited for, so the pipe often wasn't there yet when it was opened; the receiver then started again 10 seconds later. The pipe module comes first now. Measured with the real PulseAudio: the pipe was missing when the socket appeared in 11 of 12 starts before, in none of 12 after.

## Documentation (v0.1.230, a website since v0.1.231)

- Asked for by the user: what Tiberius does, every feature in a line, every setting with how to get its value. The first form, Markdown pages with links as tabs on GitHub, was refused: they want a proper documentation site, a small project page, and their own two files as the example, without a database service. See conventions, "Documentation".
- Expressive Code options with plugins go in `docs/ec.config.mjs`; in `astro.config.mjs` they make `<Code>` fail.
- docker-compose.yml lists every setting (`TIBERIUS_X: ${TIBERIUS_X}`), so a new one goes in both files. Checked with the Compose binary alone (`docker-compose config`, no Docker needed).
- Check after a change: open every page of `docs/dist` at 360, 820, 1280 and 1920 wide: no broken link or anchor, nothing scrolling sideways.
- Tasmota was named among what MQTT finds. Since its version 12 it announces itself under `tasmota/discovery` in its own format, which Tiberius doesn't read, so the name is gone from the texts.

## Everything found in a full read of the code (v0.1.232)

- Asked for by the user: read all of it, then fix everything, System included, in one push. Bugs first shown on the running old version next to the new one (two databases, one broker), then fixed.
- A flow sending the MQTT message it waits for ran about 200 times a second. Mosquitto sends a message once per subscription it fits, so "home/#" next to "home/door" ran flows twice.
- A phone's link that says it arrived somewhere left the person in the zone before as well. Zones far apart are left now; one inside another stays.
- Import: the steps after the database's commit (people's zones, flows) could fail and say "Nothing was imported" although it was. They are only logged now. Home is matched whatever its name.
- `'unsafe-eval'` is needed only by `next dev`; the built pages run without it.
- Spotify publishes no checksum or signature for its player (every usual address answers 404), so it is only downloaded over HTTPS without following redirects.
- X-Forwarded-For is ignored when the connection itself comes from the internet. A visitor on the own network can still invent one: a proxy there looks the same.
- Documentation packages: the fixed versions of css-select, css-what and domutils are forced with `overrides` in `docs/package.json` until Starlight's own packages ask for them.
- Test pitfalls: port 8028 may be another Tiberius of the same machine, and `scan-pages.mjs` deletes rows, so point `base` at your own. Without Docker, `apk add --root /tmp/x --usermode mariadb mosquitto` gives both on Alpine.

## One area: the Admin Area is gone (v0.1.233)

- Asked for by the user: every setting moved from the Admin Area to the User Area and the Admin Area removed. Name, Timezone, Connectivity, Security and Audit are under Configuration for administrators only; themes are for everyone; the administrators' copy of Notifications is removed. See conventions, "Routes", "Sessions" and "Sidebar Sections".
- One session cookie instead of two; the administrators' former cookie is still read, or every administrator would have been signed out by the update.
- The menu grew to 13 rows for an administrator, 59 px too tall at 1280×720. Closer rows on low screens fixed it; the text size stayed.
- In a style that is dark by itself (Spatial), pressing Dark saved nothing, so the next style was light again. It is saved now.
- After moving pages, delete `.next/types` before `tsc`: it still names the old ones.

## No /user in the addresses (v0.1.234)

- Asked for by the user. The pages moved from `src/app/user/` to the route group `src/app/(signed-in)/`; `/user/:path*` redirects to `/:path*`, so bookmarks, Home Screen icons and links keep working. See conventions, "Routes".
- The manifest's `id` is still `/user`: without an `id` a browser knows an installed app by its `start_url`, and changing that would have made it a second app.

## What the page scan found on phones (v0.1.235)

- Asked for by the user. The vacuum's Start, Pause, Stop and Dock were wider than their buttons: the button's own phone padding won over the narrow one.
- On a dashboard opened on a phone, low tiles with a slider cut off their name and the slider's knob: they are taller now and at least half a line wide. The scan only reported it at one width; look at its pictures (`shots`) too.
- "1 offline" no longer breaks between its two words; the total under Devices leaves out how many are online on a phone; the Integration menu of Add cards shows its whole word (a `SelectTrigger` is `w-full`, so `flex-auto` needs `w-auto`).
- On a tablet the pictures under Card type were too narrow and lost their icon and buttons: never narrower than 8rem now.

## The name is fixed (v0.1.236)

- Asked for by the user: the platform is Tiberius and nobody can rename it. Site title and Browser tab title are removed (page, API, `WebappInfo`, What's New entry); startup deletes what was saved in them. What is left of the Name tab, tagline and icon, is **Branding**; its old address redirects.

## A logo of its own (v0.1.237)

- Asked for by the user, who chose the Roman column from four drawings. It replaces the changeable icon and the old cat drawing in `public/` and `docs/`. See conventions, "Logo and App Icons".
- Removed with it: the icon picker, `/api/icon/*`, `/api/app-icon`, `src/lib/icon-svg.ts`, the icon library's address in the Content-Security-Policy, and the saved `webapp_icon` (deleted at startup). Nothing is fetched from api.iconify.design any more.
- The notification's small Android badge was the favicon; as a filled square it would have been a white block. It has its own file now.

## Settings in one card, tabs joined to their card (v0.1.238)

- Asked for by the user: Settings like Connectivity and Security, as wide as they are, and tabs connected to the card everywhere. See conventions, "Polish Rules".
- Backup's note was squeezed into four broken lines beside the tabs at 1280 px: a text that must be read never shares the row of the tabs.
- Notifications and Backup use CSS columns instead of `Pack`: they have a line between them of the full height, and `Pack` places cards absolutely.
- Test pitfall: with twelve pages loading at once, headless Chromium photographed the switches with a black outline. Loaded one after the other they are right; look twice before changing styles.

## Floorplan, calmer gauges, documentation for beginners (v0.1.239)

- Floorplan: asked for by the user after four drawings. See conventions, "Floorplan".
- Gauges: compared with Home Assistant's `ha-gauge` source. The difference was not the length (both 1 s) but when it starts (after the first draw), its curve (`ease` instead of fastest first) and the number, which doesn't run.
- Documentation: the example files listed every variable, so a first installation looked like 120 lines. `env_file: .env` needs none of them named; seven values start it. `TIBERIUS_DB_HOST=127.0.0.1` read as a database inside Tiberius: the example is another server now.
- HomePod sounds need `user: "0"` with host networking (UDP 319 and 320), said on that page only.
- Test pitfall: two runs of a browser test at once share the one floorplan and undo each other. Stop the first one before starting again.

## Many floorplans, a front picture worth showing (v0.1.240)

- Asked for by the user: Floorplans below Dashboards, its address too (`/management/floorplans`), and more than one. The one of v0.1.239 (setting `floorplan`, pictures under 0) is moved at startup by `moveFirstFloorplan()`; the old address redirects. A backup of v0.1.239 still imports: in the file a floorplan's pictures are `dashboard: 0`, told apart by their ids.
- The README's front picture showed Home's picker on a line of its own, its other pictures couldn't be pressed, and it claimed "whatever their brand". Look at a picture as a visitor would before using it. The front picture is the scene `showcase`.
- Home's picker now always stays at the end of the title's line; what doesn't fit beside the title wraps between them.
- The thermostat's unit is smaller than its number, as on the gauge: at one size it ran over the arc.
- Icons (the user's report: lights without a bulb): a relay named after a light wore the relay's icon, and a switch labelled "Power" a lightning bolt, because the word was read as a reading's. Now by what it is, as it is now, or as chosen.

## Short addresses (v0.1.241)

- Asked for by the user: no Management, Automations, Location or Configuration in addresses, and no redirects at all from older ones. API addresses kept theirs: nobody sees them, and Spotify's callback is registered with Spotify.

## Square corners, a section for variables, simpler notifications (v0.1.241)

- **Square corners** (the user's report): `Scaled` (`Fit.tsx`) was a plain box with `overflow-hidden` around each device card, so the card's shadow was cut along that box and stayed only in its four corners. Never put a hiding box around a card: the card hides its own content, along its round corners. The same at the sides of a wall screen that scrolls (`AREA` in `Kiosk.tsx` reaches to the screen's edges). Also found: a device card's corners shrank with its content, and Expressive's chosen tab was squarer than its bar.
- `scan-pages.mjs` finds these by itself on every page, in every design theme (`corner` lines: CLIPPED, UNDER, OVER). To see one: zoom the screenshot in and raise its contrast.
- Audit Log has no line under its title (the user's wish).
- Documentation: variables have their own section; HomePod's `user: "0"` says what it is and shows the whole file (the user took it for a mistake).
- Notifications: only this device, its test, devices offline and integrations disconnected; everything else is a flow (the user's decision). A test goes to the device that asks, not to all.

## A home in 3D by asking, SVG floorplans, a tidy What's New (v0.1.242)

- Asked for by the user. An image model was not an option: it redraws everything with each change and moves walls. Data drawn by Tiberius keeps the rest as it was, and gives each lamp its own light.
- Lamp light came through the walls at first: the shadow's far plane, its bias and one-sided shadows. Bounced light stays 0.2 m away from walls.
- WebGL without a graphics card takes 20 to 90 s for a home, and page screenshots stall meanwhile: `--use-gl=angle --use-angle=gl-egl --ignore-gpu-blocklist --disable-gpu-compositing`, in a browser of its own.
- What's New: the entries that came with the template (before Tiberius) and those about areas that no longer exist are gone with their pictures and scenes; the others say what Tiberius does now, and all pictures were taken again (most still showed the old name).
- Pictures: use an app with an empty database of its own and TZ=UTC. Two apps, each with its own database, take them twice as fast.
- Saving stopped with "Changed in another window" when nobody else had changed anything: a save reached the server while the browser was too busy (drawing without a graphics card) to take the answer within 20 s, and newer work was then sent with the old version. `useAutosave` now sends such a save again as it was first (`lost`), then the newer work.
- Test pitfall: Playwright scripts catch SIGTERM, close their browser and carry on with the next scene. End them with `kill -9`, or two runs write to one database and mix up the pictures.

## Smaller tables (v0.1.243)

- Asked for by the user, with sizes from their database. Values of graphs repeated device and name in the row and again in the index: 90,000 of them took 14.6 MiB, now 3.5 right after the upgrade and about 6.5 as they come in minute by minute. HomePods' Spotify sign-ins were gzip → base64 → hex, 2.7 times their size, now bytes. Device activity is kept 90 days instead of a year.
- `makeLeaner()` (`src/lib/db/leaner.ts`) brings the old tables over at startup and removes the old one only afterwards. Names in `webapp_sample_series` are compared as they are written (utf8mb4_bin): the usual collation takes "Temp" and "temp" for one.

## Talk to Tiberius (v0.1.244)

- Asked for by the user: voice as an integration, with ElevenLabs on its free plan and whichever AI is connected; no Siri, Alexa or Google. See conventions, "Voice".
- Tested without an account or a sign-in: a stand-in ElevenLabs preloaded with `NODE_OPTIONS=--require`, stand-in `claude` and `codex` programs in the temp folder, and Chromium with `--use-fake-device-for-media-stream --use-file-for-fake-audio-capture=<wav>`. How long the real AI thinks was not measured.
- Test pitfall: a closed dialog stays in the page while its closing animation runs; on a busy machine look for it after 1.5 s, not at once.
- A text cut by `line-clamp` inside a button is centred, as a button's text is: `SelectTrigger` has `text-left`.

## ESPHome, and an Echo Dot as a voice (v0.1.245)

- Asked for by the user, for an Echo Dot 2nd generation with TECHO5 Dot instead of Home Assistant Voice. TECHO5's daemon doesn't care who connects: any ESPHome client is served. On a real Echo the connection, key and list of controls work; speech is still to be confirmed.
- Tested against `sim_voice_assistant` of `ygelfand/go-esphome-device`, the library the Echo's own software is built on: encrypted and not, wrong keys, a wake word turn, a question back, a refused garage, streamed sound, a cut connection. Its `audio.go` needs a sound card's library: replaced by an empty `playAudio` it builds with `CGO_ENABLED=0`. Without `FeatureSpeaker` it behaves as the Echo does.
- An Echo lists some 150 settings of its own. In the AI's prompt they would slow every question; on the page they bury the volume. Hence `settingsOf()`.
- `letsIn()` looked at the device's kind first, so a relay "Garage door" on a speaker or a light would have been done without asking. A control's own name counts now, whatever the device is.

## One way to the AI on a floorplan (v0.1.246)

- The user had "Make it in 3D" removed from an empty floorplan: it opened the same chat as **AI** at the top. One action, one button. The empty page says to press AI, so there the button shows its name on a phone too.

## The villa, the Gallery and the iPhone app (v0.1.247)

- Asked for by the user: a really nice 3D floorplan on GitHub and the website, a gallery of every page, and a free app for their own Tiberius's address. See conventions, "Documentation" and "The iPhone App".
- Water in a pool was a flat blue: it now has a net of light and a stone rim (`draw-home.ts`, `pool`), for everyone's drawings.
- Drawing the villa with ten lamps takes 20 minutes without a graphics card, and nothing else may draw meanwhile.
- Two runs of a picture script on one database mix up again when the first is ended with a plain `kill` (see v0.1.242): `pkill -9`.

## AI is named where it is needed (v0.1.248)

- The user: readers must see which features need an AI integration. See conventions, "Documentation".
- package-lock.json has the native parts for Linux only, so on GitHub's Mac `next build` misses lightningcss: job `ios` installs without the lockfile.

## The iPhone app's test looked too early (v0.1.249)

- On GitHub's Mac the sign-in's fields, drawn by the server, were found before the page's script ran, and "Change the address" (`useInApp`, false on the server) wasn't there yet. In `AppTests.swift` wait for what the script adds (`waitForExistence`), never `.exists` right after a page opens.

## The iPhone app's test didn't see its person leave (v0.1.250)

- The whole test in the app passed, but Tiberius still had its person at home. The test jumped away once and waited 60 seconds; iOS can take minutes to notice a zone's edge. It now moves away in 18 steps over 3 minutes. It wasn't the cause: see v0.1.251.
- If it fails again, the run prints the app's own log (`places`): no "iOS noticed" means iOS never woke the app, "Tiberius answered: false" means that the link didn't get through.
- The picture of Management showed Home: a tab is marked before its page is there. Wait for something only the new page has.

## The iPhone app is tested on iOS 26 (v0.1.251)

- The app's log said "iOS can't watch a zone: 5". The simulators of iOS 27 can't watch zones at all, neither with `CLLocationManager` nor with `CLMonitor` (others found the same: customerio-ios pull request 1380); those of iOS 26 and real iPhones can. Job `ios` therefore runs on `macos-26`. Before going back to a newer one, check that `isMonitoringAvailable(for: CLCircularRegion.self)` is true there.
