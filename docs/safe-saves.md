# Safe saves and exports

- **Automatic saves:** a few seconds after an edit, and at least every 5 seconds while you keep editing.
- **Second copy (desktop app):** each project is also saved in `Documents/TutorCut Backups`, at most once a minute. The 5 newest copies are kept, plus the last one of each day for 14 days. The folder can be changed, or this turned off, in Settings > General.
- **After a crash:** the app opens with "We saved your work" and one button, "Open my project". Older copies are in a list below it. If the app's own storage is lost, the copies in Documents are offered.
- **Before an export:** the app checks that there is room on the disk and that every file in the project can be read.
- **After an export:** the finished file is opened and checked (length, picture, sound) before it is called done.
- **Long exports:** they are made in 10-second pieces, so a crash only costs the piece it was working on. See `export-queue.md`.

The tests that force-close the real desktop app are in `apps/desktop/test/crash-electron.test.ts`.
