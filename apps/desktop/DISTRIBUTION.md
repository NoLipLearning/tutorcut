# TutorCut on Windows and Mac

## Getting the installers

The **Installers** workflow (`.github/workflows/installers.yml`) builds them on GitHub's own Windows and Mac computers,
installs the result, and tests the installed app: import, panels, an MP4 export, closing and reopening, and recovery after
a crash. It runs for pull requests that touch `apps/desktop`. The installers are attached to the run as
**TutorCut-Windows** and **TutorCut-Mac** and stay there for 30 days.

Which file to use:

| Computer | File |
|---|---|
| Windows | `TutorCut-<version>-x64.exe` |
| Mac with an Apple chip | `TutorCut-<version>-arm64.dmg` |
| Mac with an Intel chip | `TutorCut-<version>-x64.dmg` |

## Opening it the first time

TutorCut has no paid signing certificates, so both systems ask once.

- **Windows**: "Windows protected your PC". Choose **More info**, then **Run anyway**.
- **Mac**: drag TutorCut to Applications and open it. macOS refuses. Go to **System Settings, Privacy & Security**, scroll
  down and choose **Open Anyway**.

## Building on your own computer

```bash
pnpm install && pnpm build:wasm
pnpm --filter @openreel/desktop pack   # the app itself, in apps/desktop/release
pnpm --filter @openreel/desktop dist   # the installers for the computer you are on
```

`fetch:ffmpeg`, part of both, downloads the pinned FFmpeg programs, checks each against a stored SHA-256 and puts them in
`resources/bin`. For Mac installers for both processors, first run `node scripts/build-plughost.mjs --all` and
`node scripts/build-vst3host.mjs --all`.

To try the finished app the way the workflow does, set `OPENREEL_SMOKE_EXECUTABLE` to it and run
`node scripts/smoke-editor.mjs`, `node scripts/smoke-export.mjs` and `node scripts/smoke-recovery.mjs`.

## Releasing an update

1. Raise the version in the three `package.json` files (root, `apps/web`, `apps/desktop`) and commit.
2. Push a tag `vX.Y.Z`. The workflow builds and tests the installers and puts them in a **draft** release.
3. Publish the draft. From then on installed copies offer the update.

Installed copies read `latest.yml` and `latest-mac.yml` from the newest release, so a release must hold every file the
workflow attached.

What an update does on someone's computer:

- Before downloading, and again before restarting, every project is copied to `Before update to <version>` in the backup
  folder (Documents/TutorCut Backups unless changed). These copies are never cleaned up. If one can't be written, the
  update waits and says why. To go back, open a copy with **File, Open project**.
- On Windows the update installs itself. On a Mac the download page opens instead, because macOS only lets an app with a
  paid Apple certificate replace itself.

## If you buy certificates later

- **Mac** (Apple Developer Program): in `electron-builder.yml` remove `identity: null` and `notarize: false`, set
  `hardenedRuntime: true`, remove `afterPack`, and give the build `CSC_LINK`, `CSC_KEY_PASSWORD`, `APPLE_ID`,
  `APPLE_APP_SPECIFIC_PASSWORD` and `APPLE_TEAM_ID`. Then remove the Mac branch in `src/main/updater.ts`.
- **Windows** (code signing certificate): give the build `CSC_LINK` and `CSC_KEY_PASSWORD`.

## Licenses

The FFmpeg programs, and the FFmpeg core in the editor's window, are under the GPL and run apart from the app's own code.
See `LICENSES/FFMPEG.md`. The pinned Windows installer template carries a
[fix for a crash before the folder picker](https://github.com/electron-userland/electron-builder/pull/9769)
(`patches/app-builder-lib@24.13.3.patch`); keep it until electron-builder includes it.
