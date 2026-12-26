# CLAUDE.md — webapp

## Rules (non-negotiable)

- **Never touch the administrators' pages unless the user explicitly asks for that exact change.** They are the entries marked `admin` in `src/lib/nav.ts`, all under Configuration: Audit, Connectivity (Microsoft 365, Email Settings), Security (Users, Groups), and Branding and Timezone in Settings, plus their APIs (`src/app/api/configuration/`). New features go in other menus (e.g. Management): no new pages, tabs, settings or fields there. There is one area for everyone (the user removed the Admin Area), with no `/user`, `/admin` or menu heading in its addresses (`/devices`, `/settings/visual`), and no redirects from older ones
- **Never assign tasks to the user.** When something is unclear or missing, investigate — read the code, trace the data, check the logs, look it up. The user is here to be helped, not to do the work. If a blocker is genuinely unresolvable without a decision only the user can make, ask a single precise question — never a list of tasks.
- **Don't ask permission to get access you need for a task the user gave.** If the work needs an environment change (an allowed host, a setup script, a package, a tool), a repository (`add_repo`), a credential form or any other access, do it straight away: call the tool, don't ask in chat first or wait for a "yes". Tools that always show the user an approval card (environment changes, credential forms) are the permission: say in one line what it's for, call it, and carry on. Never stop mid-task to ask "should I proceed?"
- Always lint (`npm run lint`), test (`npm test`) and build after changes; run GitHub Actions after every push
- **Push only when the user has nothing new waiting.** The user often sends a new message while you are still working. Before every `git push`, ask: "has the user sent anything since I started this work?" If yes, do NOT push. Finish the change you are on (build, verify, commit locally), then do the new request, then ask the question again. Push only when every request the user has sent is done and verified: one push for all of them, however many messages came in. Example: you are on request A, the user sends B, then C. Finish A (no push), do B (no push), do C, then push A+B+C once. Never push to try one feature in CI. The only extra push allowed is a fix for that push's failed CI
- `main` is the only branch: any feature branch you push is moved onto `main` (after its newest commit, never with force; if both changed the same lines the run fails and the branch stays), deleted, and built by **Enforce Main Branch** → **Build and Push**, every time. At session start, verify `git ls-remote --heads origin` lists only `main`; if another branch exists, find out why Enforce Main did not handle it and fix the cause
- **Mobile-first always** — no hardcoded pixel dimensions anywhere
- **No scrollbars where they can be avoided, vertical or horizontal, and no empty space beside content that scrolls.** Use the width of the screen before its height: cards go through `Pack` (`src/components/Pack.tsx`), long lists and dialogs take more columns, headers stay on one line. Never at the cost of readability: no smaller text, no cut-off words, what is used most stays on top. After every layout change run `references/scan-pages.mjs`: its `SPACE` lines say how far each page scrolls and how much of the screen is used. (The administrators' pages keep their layout)
- **The name is Tiberius, fixed** (`APP_NAME` in `src/lib/webapp-shared.ts`): never a setting, an environment variable or a field, also not for the browser tab only. **So is its logo** (every file comes from `references/logo.mjs`)
- Modern, intuitive, elegant UI — no over-engineering
- **Complete removal** when deleting anything — no dead code, orphaned files, stale references
- Absolute visual and behavioural consistency — enforced via `ui-conventions.ts`
- Version shown only as the hint on `WebappBrandText` (hover/focus the webapp name, or tap it on a phone) in the sidebar and the phone title bar. It never takes space next to the name, and appears nowhere else
- Version bumped with every push; commit message format: `v{version} - short description`
- At the start of every session, verify `version.json` matches `package.json`; every version bump must update both files together in the same commit
- Never push the same change twice — use `git push` only, never `mcp__github__push_files` for code changes
- Each push must produce exactly 2 workflow runs: **Enforce Main Branch** and **Build and Push**. If more appear, find and fix the cause before continuing
- **This repository is public**: code, commit messages, pictures and Actions logs. Never commit or print anything of the user's own: names, emails, addresses, device ids, network details, keys (see `references/conventions.md` → Public repository)
- Aggressively minimize GitHub Actions runtime: one job builds Next.js once and packages amd64 + arm64 without emulation (no `RUN` in the Dockerfile's final stage), `node_modules` and `.next/cache` caches, path filters, concurrency groups
- **Every date and time follows Settings → Timezone** (timezone, date format, time format): pages, emails, notifications, audit text, inputs — including anything built later. Use only `src/lib/datetime.ts`; `npm run build` fails otherwise (`scripts/check-datetime.mjs`)
- **Every new feature gets a What's New entry** with light and dark screenshots, newest on top (see `references/conventions.md` → Account Menu and What's New)
- **Every new or changed feature or setting updates its page in `docs/`** in the same commit (see `references/conventions.md` → Documentation)
- **After every resolved issue**: update the webapp skill (`references/steps.md` and `references/conventions.md`) so the fix is captured for future sessions

## Tech Stack

- Next.js (App Router), TypeScript, TailwindCSS, shadcn/ui
- Drizzle ORM + MySQL
- bcrypt, nodemailer
- M365: @azure/msal-node (Microsoft Graph through `fetch`)

## ENV Prefix

`TIBERIUS_` — all secrets here, never `NEXT_PUBLIC_*`

## Storing a GitHub Actions Secret

`gh secret set NAME --repo owner/repo`, with the value on standard input. Never as the input of a workflow: this repository's runs are public.

## GHCR Auth

`build.yml` pushes to `ghcr.io/<lowercased github.repository>`: the first step after checkout sets `IMAGE=ghcr.io/${GITHUB_REPOSITORY,,}`, and every image reference uses `${{ env.IMAGE }}`. Never hard-code the owner. `GITHUB_TOKEN` can only push packages for the repo's own owner, so a hard-coded owner fails in any copy or mirror with `denied: permission_denied: The requested installation does not exist`. GHCR login uses `secrets.GITHUB_TOKEN` (`packages: write`). The package is created by the repo's own workflow, so it is linked to the repo and no PAT is needed. docker-compose.yml names this repo's own image (`ghcr.io/claudeailab/tiberius`).

## Changing Workflow Files

`enforce-main.yml` checks out and pushes to `main` with `secrets.ENFORCE_PAT` (classic PAT, `repo` + `workflow` scopes), so workflow changes go through the normal feature-branch push like any other change. Never push to `main` directly. `GITHUB_TOKEN` cannot be used for that push: GitHub rejects workflow-file changes from it, and its pushes don't start other workflows. The PAT push starts **Build and Push** through its `push` event, so Enforce Main must not dispatch the build itself (that would build twice).
