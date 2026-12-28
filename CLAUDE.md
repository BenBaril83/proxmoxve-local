# CLAUDE.md

@AGENTS.md

The guide above covers architecture, commands, traps and maintenance. Put shared guidance there, and only Claude-specific notes here.

## Working in this repo

- In `src/server/`, if a file has both `.js` and `.ts` versions, edit the `.ts`. The `.js` is only a re-export.
- Before calling a change done, run `npm run typecheck`, `npm run test:run` and `npm run build`. Compare lint against the baseline in `AGENTS.md`. Test coverage is minimal, so also exercise the change in the running app (`npm run dev:server`), or say that you didn't.
- There is no Proxmox host in a cloud session or CI. Say plainly when SSH, `pct`, `qm` or `vzdump` behaviour is untested.
- Don't run `update.sh`, `update-engine.sh` or `pre-release-updater.sh`. They replace the working tree with a release, and can kill processes and upgrade Node.
- Several files exceed 2,000 lines (`server.js`, `installedScripts.ts`, `InstalledScriptsTab.tsx`). Search first, then read the relevant range.
- When you add a feature, update "Changes since the original project" in `AGENTS.md`, and any section your change makes wrong.
