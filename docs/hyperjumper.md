# Hyperjumper Style

A folder of effects, transitions and word looks. All of them are pure functions of the settings, the seed and the clip's own time, so preview and export agree.

- **Effects** (Effects > Hyperjumper Style): `hyper-*` in `packages/core/src/video/hyper-effects.ts` (settings and the CPU version) and `hyper-effect-shaders.ts` (the same maths in GLSL). Keep the two in step. Every effect has a Strength from 0 (nothing) to 100, and most have a Seed.
- **Ready-made versions**: `HYPER_PRESETS` in the same file.
- **Transitions**: Whip Strip and Light Burst, `hyper-transitions.ts` (canvas) and `transition-gpu-shaders.ts` (WebGPU).
- **Word looks**: Type Streak, Word Swarm and Blink Card, `packages/core/src/text/text-copies.ts`.
