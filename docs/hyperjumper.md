# Hyperjumper Style

A folder of effects, transitions and word looks. All of them are pure functions of the settings, the seed and the clip's own time, so preview and export agree.

- **Effects** (Effects > Hyperjumper Style): `hyper-*` in `packages/core/src/video/hyper-effects.ts` (settings and the CPU version) and `hyper-effect-shaders.ts` (the same maths in GLSL). Keep the two in step. Every effect has a Strength from 0 (nothing) to 100, and most have a Seed.
- **Ready-made versions**: `HYPER_PRESETS` in the same file.
- **Time and picture effects** (`lab-*`: Time Cathedral, Liquid Portrait, Shadow Rebellion, Perspective Theft, Time Slits, Wet Fresco, Chemical Bloom, Elastic Horizon, Sound Fossils): see `docs/time-and-picture-effects.md`.
- **Transitions**: Whip Strip, Light Burst and Torn Smear, `hyper-transitions.ts` (canvas) and `transition-gpu-shaders.ts` (WebGPU).
- **Word looks**: Type Streak, Word Swarm and Blink Card, `packages/core/src/text/text-copies.ts`.
- **Light Flicker** (`hyper-flicker`) and **Neon Outline** (`hyper-outline`) are effects too; the exports count their flashes and warn about fast ones.
- **Quick Changes** (`hyper-quick`): short bursts in which the look changes many times a second. It has no picture code of its own: `resolveQuickChanges` turns it into the look of the moment (`hyper-quick-looks.ts`), in preview and export alike, so its GLSL body is empty on purpose.
- **Flick through these** (right-click several pictures in the media bin), **sound looks** (Slowed, Blown Out, in the clip's Audio tab) and the **Hyperjumper titles** (Text panel): `apps/web/src/services/hyper-edit/quick-tools.ts`. Each is one undo.
- **One effect over everything**: put it on an adjustment layer. Moving effects run from the layer's first frame.
- **Auto-Edit** (the Hyperjumper Auto-Edit button): `packages/core/src/timeline/hyper-auto-edit.ts` plans the cuts and looks from the footage, the music and a seed; `apps/web/src/services/hyper-edit/` looks at the media and writes the sequence. The same seed gives the same video, and one undo removes it.
- **Check**: `apps/web/e2e/hyperjumper.spec.ts` compares the canvas and GPU version of every effect and runs the button. A shader that does not compile falls back to the canvas version without a message, so run it after changing GLSL.
- **3D scenes**: `motion-stage.ts` is the plain data, `motion-stage-renderer.ts` draws it, `motion-stage-surfaces.ts` makes the plaster, brick and planks from numbers, and `motion-stage-gem.ts` is the cut gem. Bright light is rolled off so drawings stay readable (`keepDrawing`). `beams` hang below `raysFrom` and grow with the distance to what the camera looks at.
