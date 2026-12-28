# Time and Picture Effects

Nine effects in Effects > Hyperjumper Style. Each has a Strength from 0 (the picture stays exactly as it was) to 100, keyframes on every number, a Seed where chance is involved, and three ready-made looks above its settings.

| Effect | What it does | Needs |
| --- | --- | --- |
| Time Cathedral | Earlier and later versions of the person stand in a 3D nave | other moments, a person |
| Liquid Portrait | Part of the person runs like thick liquid, the rest stays still | a person (or dark parts, bright parts, a spot) |
| Shadow Rebellion | The person's shadow moves late, backwards or by itself | other moments (not By itself), a person |
| Perspective Theft | Pulls the person or one object out and makes it huge | a person, or a spot you set |
| Time Slits | Cuts the person into strips that show other moments | other moments, a person (or Everything) |
| Wet Fresco | The picture soaks into wet plaster | nothing |
| Chemical Bloom | Photo chemicals develop, dissolve and recolor the picture | nothing |
| Elastic Horizon | Stretches the scene, the person keeps their shape | a person, a spot, or nothing |
| Sound Fossils | Loud hits become stone rings around the person | the sound (button), a person to pass behind |

## How it works

- `packages/core/src/video/lab-effects.ts` has the settings, the looks and the CPU version, `lab-effect-shaders.ts` the same maths in GLSL. Change the two together.
- `lab-pictures.ts` collects what the picture at hand does not have (other moments, the person cut-out, the scene without the person) into one sheet that both versions read. It also cleans the cut-out: small specks go, small holes close.
- Other moments are decoded like Echo does it (`applyLabStack` in `video-engine.ts`), in preview and export alike.
- **Listen to the sound** (Sound Fossils) hears the clip and everything that plays with it, and stores the hits in the effect as text. They do not follow by themselves when the clip is moved or trimmed: press Listen again. Before that the rings follow a steady beat from the seed.

## Limits

- Somebody smaller than 1% of the picture counts as nobody: the finder sees small "people" in patterns.
- When nobody is found, an effect that needs a person leaves the picture as it was and says so in its settings. Time Cathedral shows whole pictures instead.
- The person finder takes everyone in the picture as one, and can take a nearby thing for part of a person.
- Holes in the cut-out are closed. The space between an arm on a hip and the body looks the same to it, so that is closed too.
- The place behind the person is filled softly from what is around it. It is not a rebuilt background.
- Time Cathedral and Time Slits decode and search several moments for every frame, so they are slow to play. Render the preview, or export.
- Only one effect per clip can use other moments, and not below an Echo.

## Check

`packages/core/src/video/lab-effects.test.ts`, `apps/web/e2e/lab-effects.spec.ts` for the canvas against the GPU version, and `apps/web/e2e/lab-effects-app.spec.ts` for the settings and an exported file against the preview. A shader that does not compile falls back to the canvas version without a message, so run it after changing GLSL.
