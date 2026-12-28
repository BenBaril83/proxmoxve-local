# CLAUDE.md

@AGENTS.md

The guide above covers architecture, commands, traps and fork policy. Put shared guidance there, and only Claude-specific notes here.

## Working in this repo

- Before editing anything in `src/server/`, check whether the file has a `.js`/`.ts` twin. If so, change both.
- Before calling a change done, run `npm run typecheck`, `npm run test:run` and `npm run build`. Compare lint against the baseline in `AGENTS.md`. The tests are a placeholder, so also exercise the change in the running app (`npm run dev:server`), or say that you didn't.
- There is no Proxmox host in a cloud session or CI. Say plainly when SSH, `pct`, `qm` or `vzdump` behaviour is untested.
- Don't run `update.sh`, `update-engine.sh` or `pre-release-updater.sh`. They replace the working tree with an upstream release.
- Several files exceed 2,000 lines (`server.js`, `installedScripts.ts`, `InstalledScriptsTab.tsx`). Search first, then read the relevant range.
- When you add a feature, update "Fork changes" in `AGENTS.md`, and any section your change makes wrong.
