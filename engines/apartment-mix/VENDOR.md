# Vendored: Iuliia Osintseva's apartment-mix-app

| | |
|---|---|
| Repository | https://github.com/Bauhaus-InfAU/SpatialTimber_DesignExplorer, folder `apartment-mix-app/` |
| Owner | Iuliia Osintseva |
| Commit | `45bdce79a2978a1df441b1fe02cc8395c72c6a1a` ("upload layout for bugfixing") |
| Commit date | 2026-10-13 16:25 +02:00 |
| Copied | 2026-10-16, by `stc.serve.studio.vendor.extract` (H032) |
| Permission | Martin, 2026-10-16: "there is absolutely no problem with copying from iuliias point of view" (decision AP7) |

## What was copied

Every file of `apartment-mix-app/` at that commit, byte for byte from its git blob (no line-ending conversion): `src/` (generator, canvas, worker, styles), `index.html`, `package.json`, `package-lock.json`, `README.md`, `scripts/`, the TypeScript and Vite configuration. Left out: `node_modules/`, `inbox/` (bug-report zips) and `export/` (75 MB of study exports, not source). `manifest.json` lists every copied file with its sha256; `stc studio vendor-check` compares the folder with it.

## Rules

- **The files in `apartment-mix-app/` are never edited by hand.** The studio's own code sits in `studio/src/` and imports her modules through `studio/src/building/her.ts` and `herCanvas.ts`; it wraps her code instead of changing it.
- **Patches** (only if wrapping is impossible) are files `patches/*.patch`, applied by the update command to a staged copy before the checks, and listed in the manifest. There are none.
- **Updates** only through `stc studio vendor-update [--commit <sha>] [--dry-run]`: it fetches her repository into `scratch/studio_vendor/`, stages the new copy with the studio, and runs the checks (studio build, studio tests, her generator through the studio on `studio/reference/inputs.json` against `studio/reference/expected.json`, and the same inputs through the headless runner of her app, which must agree). Only when every check passes does it replace this folder and write the commit into `manifest.json` (the copy's record; `deps.lock.json` stays untouched, because the frozen briefs record its SHA256). A changed reference result is reported, never hidden; recording it (`--record-results`) is the orchestrator's decision.
- The frozen briefs B30-3S and A40-3S keep their own pinned version of her app (`deps.lock.json`, `external.subdivision_app`); this copy does not touch them.
