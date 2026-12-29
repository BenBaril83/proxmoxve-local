# Plan: update checks and notifications

Status: proposal, nothing implemented yet.
Reference: [Arcane](https://github.com/getarcaneapp/arcane) at `9f11ec2`.

## Goal

Check on a schedule whether installed apps have updates, and send configurable
notifications to several services, following Arcane's design.

## What "image update" means here

Arcane compares Docker image digests with a registry. This app manages Proxmox
LXCs created by community scripts, so there is no image to compare. The closest
equivalent is **the version of the app installed in each container**:

| | Arcane | Here |
|---|---|---|
| Installed version | Local image digest | `/root/.<app>`, written by `tools.func` on install and update |
| Latest version | Registry digest | GitHub release or tag |
| What to compare | Image reference | `check_for_gh_release "<app>" "<owner/repo>"` in the app's `ct/*.sh` |

Upstream `ct/*.sh` at `dab5516`: 544 of 753 scripts call a `check_for_*` helper,
and all 599 calls pass the app and repo as literal strings, so they can be parsed.
The other 209 (mostly apt-based or OS-only, such as `docker.sh`) show as
"not supported" in v1.

Docker images running *inside* an LXC are out of scope; Arcane already covers them.

## What we take from Arcane

| Arcane behaviour | Source | Here |
|---|---|---|
| One settings row per provider: `enabled` plus JSON config | `internal/notification/model.go` | Same |
| Per-provider event switches; a missing key uses the event's default | `isEventEnabled` | Same |
| Secrets encrypted at rest, blanked in responses; blank on save keeps the old one | `encryptNotificationConfigCredentials` | Same |
| Changing a provider's host requires re-entering its secret | `notificationTargetFieldByProvider` | Same |
| Each sender gets the text format it supports | `pkg/notifications/deliver.go` | Same |
| Up to 4 parallel sends; one failure does not stop the rest | `notifyEnabledProviders` | Same |
| One batched message per scan | `SendBatchUpdateNotifications` | Same |
| `notification_sent` resets only when the latest version changes | `savePreparedUpdateResultWithTx` | Same |
| Marked sent once any provider delivers; if none do, retry next scan | `SendBatchUpdateNotifications` | Same |
| A failed check keeps the last good result | `savePreparedUpdateResultWithTx` | Same |
| Test button per provider, warning if disabled or unsubscribed | `TestNotification` | Same |
| Webhook URLs stripped from delivery errors | `Deliver` | Same |
| Cron polling, hourly by default | `pollingInterval` | Every 6 hours, because of GitHub limits |
| Shoutrrr (Go) for transport | `*_sender.go` | Small `fetch` senders, `nodemailer` for email |

Left out: agents and environments, mobile push, vulnerability, prune, auto-heal
and metrics events, and custom email templates.

A consequence of the "any provider" rule: if Discord succeeds and email fails,
that email is not retried. The failure is recorded in the delivery log.

## Design

### Database (Prisma)

- `NotificationProvider`: `provider` (unique), `enabled`, `config` (JSON), timestamps.
- `AppUpdate`: `installed_script_id` + `app` (unique together, as 47 scripts have
  several checks), `source_repo`, `current_version`, `latest_version`,
  `has_update`, `release_url`, `checked_at`, `latest_seen_at`, `last_error`,
  `notification_sent`. Deleted with its installed script.
- `NotificationLog`: provider, event, summary, status, error, time. Pruned to the last 500.
- `AppSetting`: key/value for `updateCheckEnabled` and `updateCheckCron`.

New settings go in the database, not `.env`. The one exception is
`NOTIFICATION_ENCRYPTION_KEY` (AES-256-GCM), generated into `.env` on first use.
It is separate from `JWT_SECRET` so that rotating logins does not break stored secrets.

### Update check: `src/server/services/updateCheck/`

1. **Find the script.** Read `/usr/bin/update` in the container, as
   `autoDetectWebUI` already does. This also covers auto-detected and cloned
   containers, whose `script_path` is only a placeholder.
2. **Parse the current upstream `ct/<slug>.sh`**, not the local copy, because
   that is what `update` runs. Extract app, repo, pinned version and tag prefix,
   resolving simple variables such as `RELEASE="v0.27.4"`. Never execute it.
3. **Read versions** with one SSH command per server, looping `pct exec` over
   running containers. Marker names come from downloaded text, so require
   `^[a-z0-9._-]+$` before they reach a shell. Enforce a timeout that kills the process.
4. **Look up releases** once per repo, using `GITHUB_TOKEN` when set. Stop the
   lookups on a rate limit and keep earlier results.
5. **Compare as `check_for_gh_release` does**: strip a leading `v` before a digit,
   respect pins and prefixes, then test for inequality. We only notify when
   pressing Update would do something. Difference: a missing marker is
   "unknown", not an update.
6. **Save, then send** one batch of everything unsent.

Stopped containers keep their last result and are never started for a check.

### Notifications: `src/server/services/notifications/`

- `types.ts`: Zod schema, secret fields and host field for each provider
- `events.ts`: event names and defaults
- `crypto.ts`, `messages.ts`, `service.ts`, `senders/<provider>.ts`

| Event | Default | Phase |
|---|---|---|
| `app_update_available` | on | 2 |
| `sync_failed`, `sync_completed` | on | 3 |
| `self_update_available` (this app) | on | 3 |
| `container_updated`, `container_update_failed` | on | 5 |

Providers, first group: Discord, Telegram, ntfy, Gotify, email, generic webhook, Apprise.
Second group: Slack, Pushover, Matrix, Signal, Google Chat.

Arcane has no Apprise provider. We keep one so existing setups continue to work.

### Scheduler

Start it from `server.js` beside auto-sync, and keep the single instance on
`globalThis`. `server.js` and the Next.js bundle load separate copies of a module,
so a module-level singleton (as in `autoSyncInit`) exists twice. Saving settings
must reschedule the one running job, and "Check now" must share its lock.

### API and UI

- tRPC routers `notifications` (list, save, delete, test, log) and `updateCheck`
  (settings, status, run now). Both sit behind the existing API auth.
- A **Notifications** tab in General Settings: schedule, provider cards with event
  switches, Save and Test, recent deliveries. Build it as its own component;
  `GeneralSettingsModal.tsx` is already 2,033 lines.
- An "update available: 1.2 → 1.3" badge in the Installed Scripts tab.

## Existing problems to fix along the way

Found by reading the code, not by reproducing them:

1. **Changing the auto-sync interval probably leaves the old job running** until
   restart, because of the duplicate module instances above. Phase 3.
2. **Secrets reach the logs.** `autoSyncInit` prints all settings, including
   Apprise URLs, and `appriseService` logs the full URL on failure. Phase 1.
3. **Sync messages list every script as updated.** `loadScript` rewrites files and
   reports success even when nothing changed. Compare content first. Phase 3.

## Phases

Each is a separate pull request.

1. **Notification core**: tables, encryption, service, first provider group,
   router, settings tab, test button.
2. **Update check**: parser, SSH reader, release lookup, scheduler, badge,
   `app_update_available`. *The requested feature works from here.*
3. **Move auto-sync over**: import `APPRISE_URLS` as an Apprise provider, send sync
   events through the new service, remove the old settings, fix 1 and 3.
4. **Second provider group.**
5. **Later**: update result events, Codeberg/GitLab sources, apt-based apps,
   per-container mute.

## Tests

The repo has only a placeholder test, so these set the pattern (Vitest):

- Parser against real scripts: `sonarr` (prefix), `affine` (pin through a
  variable), `immich` (several checks), `docker` (none).
- Version comparison against the `check_for_gh_release` rules.
- Resending: same version stays silent, new version sends, a failed check changes
  nothing, no delivery retries.
- Secrets: never returned, blank keeps, host change requires re-entry.
- Each sender against a local HTTP server.
- By hand on a real Proxmox host: the SSH reader.

## Open questions

1. **Is "app version inside the LXC" the right meaning of "image update"?**
   This plan assumes yes. Docker images inside LXCs would need a different phase 2.
2. **Is every 6 hours a good default?** Without a token GitHub allows 60 requests
   an hour, so hourly checks are only safe for small setups.
3. **Where should this land?** The PR template asks for a `development` branch,
   which this fork does not have, so the plan targets `main`.
