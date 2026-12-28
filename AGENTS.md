# AGENTS.md

Guide for anyone (human or agent) working on this repository. `CLAUDE.md` imports this file, so shared guidance belongs here.

This is **our fork of [community-scripts/ProxmoxVE-Local](https://github.com/community-scripts/ProxmoxVE-Local)**, used in our own Proxmox setup. We add our own features and keep pulling upstream changes. See [Maintaining the fork](#maintaining-the-fork).

## What it does

PVE Scripts Local is a self-hosted web UI for the Proxmox VE community helper scripts. It normally runs in a Debian LXC and lets you:

- browse the community script catalogue and download scripts to local disk;
- run them on Proxmox hosts over SSH (or locally on a PVE host) in a live browser terminal;
- track what was installed, then start, stop, update, clone, back up, restore, edit or destroy those containers and VMs.

**It runs commands as root on real hypervisors.** Treat changes to command building, auth, or destroy/restore/clone paths as high-risk.

## Read this first: traps

1. **Twin `.js`/`.ts` modules: both are live.** `server.js` (run through `tsx`) loads the `.ts` copy; the Next.js bundle (webpack) loads the `.js` copy, even for extensionless imports. `tsc` checks callers against the `.ts` types, so a missing `.js` change passes typecheck and fails at runtime. **Change both copies**:

   | Module in `src/server/` | Used for |
   | --- | --- |
   | `db` | Prisma client singleton |
   | `database-prisma` | all main data access |
   | `lib/autoSyncInit` | startup, cron and shutdown |
   | `lib/repositoryUrlValidation` | Git URL parsing |
   | `services/repositoryService` | repository rows |
   | `services/githubJsonService` | unused legacy code |

   `lib/gitProvider/index.js` only re-exports the `.ts`. Don't add new twins: write one file.
2. **"Update Now" in the UI replaces our fork with upstream.** See [Updater](#updater).
3. **Nothing migrates the database at startup or build.** Run `npx prisma migrate deploy` yourself. Without it the app starts, but every DB call fails with "table does not exist".
4. **`npm run dev` has no WebSocket endpoint**, so terminals don't work. Use `npm run dev:server`.
5. **Parts of the README are wrong or stale**: it mentions PostgreSQL, Next.js 15, Node 22 and `data/settings.db`. The code uses SQLite, Next.js 16, Node 24+ and `DATABASE_URL`. Trust the code.
6. **Some code is dead**: `src/server/api/websocket/handler.ts` (the real handler is in `server.js`) and `services/githubJsonService.*`. Don't build on them.

## Commands

Requires Node >= 24 (`engines`, CI). `.npmrc` sets `legacy-peer-deps`.

```bash
npm ci                          # install; postinstall generates the Prisma client
cp .env.example .env            # then set DATABASE_URL, e.g. "file:./data/pve-scripts.db"
npx prisma migrate deploy       # create/upgrade the database

npm run dev:server              # full app with terminals, http://localhost:3000 (PORT to change)
npm run build && NODE_ENV=production npm start   # production

npm run typecheck               # must pass
npm run test:run                # must pass (`npm test` watches when interactive)
npm run build                   # must pass
npm run lint                    # already fails, see below
npx vitest run path/to/file.test.ts    # one test file
npx prisma migrate dev --name my_change    # after editing schema.prisma
```

- `npm start` alone runs in dev mode: `server.js` checks `NODE_ENV`, and the script doesn't set it.
- The server binds to `::`, so it needs IPv6 support in the kernel.
- **Lint baseline** (at upstream `df783e6`): 58 errors, 18 warnings. Don't add to it. Don't mass-fix it either, as that creates merge conflicts. `npm run check` fails for the same reason.
- **Tests are a placeholder** (`AlwaysPass.test.tsx`), so green tests prove nothing. Add real tests for new logic, preferably pure functions such as command builders and parsers. Test files go next to the code or in `__tests__/`.
- **CI does not currently run on this fork**, so run the checks above locally. As of 2026-12, no workflows are registered (GitHub disables Actions on new forks until the owner enables them), and `.github/workflows/node.js.yml` defines `permissions:` twice, which GitHub Actions rejects as invalid. Once both are fixed, it runs `npm ci`, build and test on pushes and PRs to `main`, but not lint.
- Execution hosts need `ssh`, `sshpass` and `rsync` on the app machine, and `rsync` on the PVE host.

## Architecture

```
Browser (React, single page)
  ├─ /api/trpc/*  and  /api/{auth,servers,settings}/*
  │      └─► Next.js bundle ─► services ─► SQLite, PocketBase, Git host, SSH
  └─ /ws/script-execution
         └─► server.js ─► node-pty ─► local bash, or ssh ─► Proxmox host
```

One Node process runs everything: `server.js` hosts Next.js, the WebSocket server and the startup jobs. Because `server.js` and the Next bundle load separate module copies, **module-level state is not shared between them** (for example the auto-sync instance and lock). Share state through the DB or `.env`.

### Where things are

| Path | Contents |
| --- | --- |
| `server.js` | HTTP server, WebSocket auth, `ScriptExecutionHandler` (all interactive execution), startup jobs |
| `src/app/page.tsx` | The one page. Tabs: scripts, downloaded, installed, backups, generator |
| `src/app/_components/` | UI components; primitives in `ui/`, modal stacking in `modal/` |
| `src/app/api/` | REST routes for auth, servers and settings |
| `src/server/api/root.ts` | tRPC router registry |
| `src/server/api/routers/` | tRPC routers. `installedScripts.ts` (~3,700 lines) holds container lifecycle, LXC config and clone logic |
| `src/server/services/` | PocketBase, downloads, auto-sync, backup, restore, storage, logos, notifications |
| `src/server/ssh-execution-service.js` | Run commands/scripts over SSH in a PTY; rsync `scripts/` |
| `src/server/ssh-service.js` | Connection tests and SSH key handling |
| `src/lib/auth.ts`, `api-auth.ts` | JWT/bcrypt auth and the `requireApiAuth` guard |
| `src/env.js` | Zod-validated environment |
| `src/trpc/react.tsx` | tRPC client; slow SSH queries use a non-batched link (`SLOW_QUERY_PATHS`) |
| `prisma/` | Schema and migrations (`prisma/generated/` is generated and ignored) |
| `scripts/core/*.func` | Bash libraries vendored from upstream ProxmoxVE |
| `scripts/{ct,install,tools,vm}/` | Downloaded scripts, i.e. runtime data |
| `scripts/json/` | Legacy local metadata |

### Catalogue and downloads

1. `services/pbScripts.ts` reads script metadata from a public PocketBase (`PB_URL`), keeps scripts for platform `pve`, and caches cards for 10 minutes. This is the **only** source for the catalogue UI.
2. `services/scriptDownloader.js` derives a path from type and slug (`ct/x.sh`, `ct/alpine-x.sh`, `vm/x.sh`, `tools/pve/x.sh`, `tools/addon/x.sh`) and downloads it from `REPO_URL`/`REPO_BRANCH`. Scripts marked `is_dev` come from the `DevScripts` repo instead.
3. For `ct/` scripts it also fetches `install/<slug>-install.sh`, and rewrites the remote `source <(curl … build.func)` line to use local `scripts/core/build.func`.
4. `build.func` prefers a local `scripts/install/*.sh` and otherwise **downloads the installer from upstream GitHub**.

Consequences for custom scripts:

- Repositories added in Settings are stored, but nothing on the live path reads scripts from them. Only the unused `githubJsonService` did.
- JSON files in `scripts/json/` don't appear in the catalogue. They are only merged in for web UI port lookup.
- So supporting our own scripts means extending `getScriptCards`, `getScriptBySlug` and related routes in `routers/scripts.ts`.
- Downloading or auto-updating a script overwrites local edits to it.

### Script execution

The browser terminal (`Terminal.tsx`) sends JSON over `/ws/script-execution` with action `start`, `input`, `resize` or `stop`. The server replies with `start`, `output`, `error` and `end`. `handleMessage` picks the operation from flags:

| Flag | Operation |
| --- | --- |
| `isClone` | stop the source, clone N times, start (SSH only) |
| `isBackup` | `vzdump` (SSH only) |
| `isUpdate` | optional backup, then `pct enter` and type `update` after 4 s. **Continues even if the backup fails** |
| `isShell` | interactive container/VM shell |
| `executeInContainer` | run a script inside the guest |
| none | run the script on the host |

For SSH runs, the server looks up credentials by server id (API responses redact them), runs `rsync --delete` from `scripts/` to `/tmp/scripts/` on the host, and executes in a PTY. Output is parsed for the container ID and web UI address, which are saved on the `InstalledScript` row. Host scripts keep only the last 1,000 characters of output. **Closing the WebSocket (for example by reloading the page) kills its running executions** and marks them failed.

### Data and configuration

- **SQLite through Prisma 7** with the `better-sqlite3` adapter. Models: `InstalledScript`, `Server`, `LXCConfig`, `Backup`, `PBSStorageCredential`, `Repository`, `ScriptNote`, `ServerPreset`. Use `getDatabase()` or the shared `prisma` client. `scriptNotes` and `serverPresets` create a client per call; don't copy that.
- **Secrets on disk**: server and PBS passwords are stored unencrypted in the DB, SSH keys in `data/ssh-keys/`. Never commit or log `data/` or `.env`.
- **`.env` is also the settings store.** The UI rewrites it at runtime (auth, filters, auto-sync, GitHub token and more), so preserve unknown keys when writing it. Add new developer-facing variables to `src/env.js` and `.env.example`.
- `z.coerce.boolean()` in `env.js` turns the string `"false"` into `true`. For auth, use `getAuthConfig()`, not `env.AUTH_ENABLED`.
- **Auto-sync** (`autoSyncService.js`) is a cron job that refreshes logos, optionally downloads or updates scripts, and notifies through Apprise.

### Authentication

Optional single user: bcrypt hash and JWT secret in `.env`, token in the `auth-token` cookie. **If auth is disabled or setup is incomplete, every endpoint is open**, including the shell WebSocket. CORS is `*`. Never expose this app to the internet.

There is no global middleware. The tRPC route guards all procedures at once (hence `publicProcedure` everywhere), and `server.js` guards the WebSocket. **Each new REST route must call `requireApiAuth(request)` itself.**

### Updater

`version.executeUpdate` downloads `update.sh` from upstream and runs it. That runs `update-engine.sh`, which installs the newest upstream release, pre-releases included, over the app directory. It keeps `data/`, `.env` and `scripts/{ct,install,tools,vm}`, and **discards everything else, including our features**.

The current `VERSION` is `untagged-…`, which never equals a release tag, so the UI will keep offering an update whenever its release check succeeds.

Until this is changed, don't use "Update Now" or `update.sh` on our install. Deploy from git instead:

```bash
# in the app directory; back up data/ and .env first
systemctl stop pvescriptslocal
git pull --ff-only && npm ci && npx prisma migrate deploy && npm run build
systemctl start pvescriptslocal
```

Installs made by the helper script may not be git checkouts, and point at upstream. Check with `git remote -v`.

To make the updater fork-safe, change every upstream reference together: `routers/version.ts` (API URLs and `update.sh` URL), `update.sh`, `update-engine.sh`, `pre-release-updater.sh` and `Footer.tsx`.

## Making changes

**New tRPC feature**: add a router in `src/server/api/routers/` with Zod inputs, register it in `root.ts`, and call it through `api.<router>.<procedure>` from `~/trpc/react`. Existing procedures return `{ success, error, … }` instead of throwing, and callers check `success`. Add slow SSH queries to `SLOW_QUERY_PATHS`.

**Schema change**: edit `schema.prisma`, create a migration, commit both, and update both `database-prisma` copies. Never edit an applied migration.

**New terminal operation**: add the flag to `WebSocketMessage`, validate its inputs in `validateExecutionParams`, branch in `handleMessage`, and send it from `Terminal.tsx`.

Conventions:

- TypeScript strict mode with `noUncheckedIndexedAccess`; JS is type-checked through JSDoc. Import with `~/…`, and use inline `type` imports.
- Code reachable from `server.js` runs through `tsx`: use explicit `.js` import extensions there (`tsx` maps them to `.ts`).
- Style with Tailwind 4 and the theme tokens in `src/styles/globals.css` (`bg-background`, `text-foreground`), not fixed colours. Reuse `ui/` components and register modals with `useRegisterModal`.
- Prettier has the Tailwind plugin. Format only the lines you touch.
- `.sh` and `.func` files must keep LF endings.

Security rules:

- Validate anything that reaches a shell. IDs must match `^\d+$`; follow the patterns at the top of `server.js`. Quote free text with `quoteShellArgument` (`services/backupPath.ts`).
- Keep the check that script paths stay inside `scripts/`.
- Never return or log passwords, keys, passphrases or environment variable values. Use `logger` and `withApiLogging`, which redact.
- Never test destructive operations against a real Proxmox host without the owner's explicit approval.

## Maintaining the fork

One-time setup: `git remote add upstream https://github.com/community-scripts/ProxmoxVE-Local.git`

```bash
git fetch upstream
git switch -c sync/upstream-YYYY-MM-DD origin/main
git merge upstream/main        # merge, don't rebase published history
npm ci && npm run typecheck && npm run test:run && npm run build
```

After a sync, check for: new migrations, changes to only one copy of a twin module, updater changes, and new unauthenticated REST routes.

To keep merges easy:

- Put our features in new files, with small hooks into upstream files. The files most likely to conflict are `server.js`, `installedScripts.ts`, `GeneralSettingsModal.tsx`, `InstalledScriptsTab.tsx` and `page.tsx`.
- Don't reformat, rename or tidy upstream code along the way.
- Don't edit `scripts/core/*.func` unless necessary. They are vendored and change often.
- Keep our migrations separate from upstream's, and don't change upstream's.
- List our changes below.

Pull requests: ours target **this fork's `main`**. Fill in `.github/pull_request_template.md`. Its rule that PRs must target the development branch applies only to contributions sent upstream; send those only when the owner asks. The release workflows and `CODEOWNERS` also come from upstream: once Actions is enabled, `release-drafter` runs on every push to `main`, and "Publish draft release" pushes a version bump and a tag.

### Fork changes

Add a line for each difference from upstream: what, why, and the main files.

- Added `AGENTS.md` and `CLAUDE.md`.
