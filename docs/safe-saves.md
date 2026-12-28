# Safe saves and exports

- **Automatic saves:** a few seconds after an edit, and at least every 5 seconds while you keep editing.
- **Second copy (desktop app):** each project is also saved in `Documents/TutorCut Backups`, at most once a minute. The 5 newest copies are kept, plus the last one of each day for 14 days. The folder can be changed, or this turned off, in Settings > General.
- **Media made in the app (desktop app):** voice recordings, cut-outs and drawings have no file of their own, so saving writes them into a `Media` folder beside the project, and beside each backup copy. Move that folder together with the project. In the browser, move a project to another computer as an `.oreelpack` package instead.
- **After a crash:** the app opens with "We saved your work" and one button, "Open my project". Older copies are in a list below it. If the app's own storage is lost, the copies in Documents are offered.
- **Before an export:** the app checks that there is room on the disk and that every file in the project can be read.
- **After an export:** the finished file is opened and checked (length, picture, sound) before it is called done.
- **Long exports:** they are made in 10-second pieces, so a crash only costs the piece it was working on. See `export-queue.md`.

The tests that force-close the real desktop app are in `apps/desktop/test/crash-electron.test.ts`.
