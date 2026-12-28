# Status

Last checked 2026-12-27, on Linux, against OpenReel Video 2.0.5 (`c9616e8`) plus the TutorCut changes.

## Checked and working

- The web app builds and opens in Chrome.
- Importing an MP4 and an MP3, adding a title, and exporting: the exported MP4 has picture, title and sound.
- The automatic tests for the editor, the engine, the desktop app and the smaller packages.

- Closing the desktop app by force 20 times while editing, saving and exporting: the project came back every
  time, with at most 5 seconds of edits lost. Losing the app's storage and unplugging a media drive were also
  recovered from (`docs/safe-saves.md`).
- A one-hour export with a forced close halfway: it carried on and the file is complete. Memory use of the desktop
  app stays flat during a long export.
- The simple screen: every tab opens, and titles can be added, split, deleted and undone from its timeline toolbar.
  Every advanced panel is under More > Show every panel (View > Simple screen goes back).
- The timeline works Camtasia's way on the simple screen, and Camtasia's shortcuts are the default (`docs/timeline.md`).
  Checked: 100 mixed edits undone and redone five times over with nothing left behind, held frames that stay still
  in the preview, during playback and in the exported file, groups, chapters, and 500 clips scrolling, zooming and
  dragging smoothly (built app, no graphics card: usually 60 frames a second, slowest frames about 1/20 second).
- The sound tools (`docs/audio.md`). Measured in finished MP3, M4A and WAV files: pitch, lowering other sound, overall
  volume, silencing and restoring a section, each within 1 dB, with the voice starting on time in every format.
  One hour of sound exported as MP3 and as M4A has no gaps, no clicks and does not drift.
- Every effect looks the same in the preview and in the export, while paused.
- The layers window (`docs/layers.md`): clips opened as layers look the same however they were edited, text added there
  exports as it is shown, and undo gives the plain clip back.
- Tracking (`docs/tracking.md`): text, pictures, a blur, a spotlight and the camera follow a person or thing, and a
  picture covers a screen. Preview and exported file are compared with the known path. Also tried on real videos of
  faces, a car, a computer screen and a fast-moving ball.
- Media made inside the app (cut-outs, layers, drawings) is saved in a `Media` folder beside the project (desktop app, on Linux):
  the project folder was moved and opened in a fresh profile, and everything was there.
- Detail Light, Living Plaster, Broken Shutter, Electric Contour, Prism Gem, solid bent letters and the projector's light:
  ten cases on a real interview look the same in the preview and in the exported file.
- Transitions work on 3D scenes and groups, and a zoomed or moved clip keeps its place during one (preview and export
  compared).

## Not checked yet

- The desktop app on Mac, and its Windows installer. On Windows 10 with an NVIDIA card the desktop app was built and tried once from source: the eleven scene effects were added, the project was saved and opened again, and a 34-second H.264 export matched the preview at 1280x720. The web version installs, type-checks, runs from source and draws on an NVIDIA card, and all its app tests pass. Of the engine's tests, 49 fail there for reasons outside the app: `xmllint` is not on Windows, Git changes the line endings of the stored sample files, the WebAssembly parts have to be built first (`pnpm build:wasm`), and three caption tests give ffmpeg a path with a drive letter, which it misreads.
- A real phone video, long projects, and large 4K files.
- The long browser test suite (about 3 hours). It is started by hand from Actions > CI.
- Exports with a real graphics card, beyond that one Windows try. The export above used software graphics.

## Known gaps

- **Exports started by an AI agent, and separate audio stems,** do not get the finished-file check yet.
- **Needs internet the first time:** the fallback video converter, face and background tools, noise removal
  and speech-to-text download their parts from the web (unpkg, jsDelivr, Hugging Face).
- **Share and Collaborate** still point at OpenReel's servers. Do not use them for private videos.
  They will be hidden or replaced.
- **Logo and icon** are still OpenReel's shape.
- **Layers window:** plays without sound, and longer explanations in its older panels are in English only (`docs/layers.md`).
- **Desktop FFmpeg** is downloaded from an OpenReel release and is a GPL build. This matters if
  installers are ever shared.
- There are no installers or automatic updates yet.
