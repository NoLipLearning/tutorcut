# Building a video from a file, without clicking

`apps/web/scripts/build-video.mjs` opens the real app, builds a project from a JSON file and exports it with the app's own Export button. Use it to test looks and to compare a rebuilt video with another one.

```
pnpm install
cd apps/web
node scripts/build-video.mjs video.json out.mp4 [--frames folder]
```

It starts its own copy of the app on port 5590. To reuse one, start `VITE_OPENREEL_E2E=1 pnpm exec vite --port 5490` once and set `TUTORCUT_URL=http://localhost:5490/`. `TUTORCUT_CHROME` picks the browser. Anything the app refused is printed as `NOT DONE:` and the exit code is 1. `--frames` also saves the preview of every frame listed in `"frames"`.

Times are in frames, unless `"unit": "seconds"`.

```json
{
  "fps": 30, "width": 1280, "height": 720,
  "media": { "face": "clips/face.mp4", "moon": "pictures/moon.jpg", "song": "song.mp3" },
  "tracks": ["main", "over", "words"],
  "clips": [
    { "media": "face", "at": 0, "for": 30, "from": 90, "effects": [{ "type": "hyper-melt", "amount": 100, "seed": 3 }] },
    { "media": "moon", "at": 30, "for": 20, "transition": { "type": "stripWhip", "for": 8, "direction": "left" },
      "keys": [{ "at": 0, "property": "scale.x", "value": 1 }, { "at": 20, "property": "scale.x", "value": 1.4 }] },
    { "media": "face", "track": "over", "at": 10, "for": 5, "blend": "screen", "transform": { "opacity": 0.5 } }
  ],
  "texts": [
    { "text": "THEY ARRIVE", "at": 0, "for": 30, "style": { "fontSize": 110 },
      "animation": { "preset": "type-streak", "in": 7, "stagger": 5, "unit": "word" } }
  ],
  "over": [{ "at": 12, "for": 18, "effects": [{ "type": "hyper-flicker", "amount": 80, "seed": 5 }] }],
  "sounds": [{ "media": "song", "at": 0, "for": 50, "volume": 1 }],
  "frames": [0, 12, 31]
}
```

- `tracks` lists tracks from the bottom up. Left out, clips go under texts.
- `over` puts effects on everything below: every track, or the tracks under the one named in `track` (add that name to `tracks` where it belongs). It takes `opacity` and `blend` too.
- `keys` on an `over` move its effects' settings, `"effects[0].amount"` for example, counted from its own start.
- A text with `"title3d": { "look": "gold", "move": "slam" }` is drawn in 3D. Looks: gold, chrome, copper, steel, glass, neon, plastic, stone, wood, lava. Moves: still, sway, push, orbit, fly-in, stand-up, spin, slam, fly-through.
- A clip can be a ready-made 3D scene instead of media: `{ "scene": "projector-stage", "cast": ["face"], "pictures": ["moon", "sun"], "at": 0, "for": 60 }`. It takes effects, keys, transitions, `blend` and `transform` like any clip. See below.
- `"onlyOn": "subject"` or `"background"` in any effect keeps it to the person or to what is behind them.
- `"media": ["a", "b", "c"], "every": 2` steps through pictures, a new one every 2 frames.
- `path` on a clip, a scene or a text moves it as a camera would, frame by frame. See "Camera paths".
- `transition` on a clip joins it to the clip before it on the same track, which must end where this one starts.
- A key's `at` counts from the start of its clip. `"effects[0].amount"` is a setting of the clip's first effect. Others: `scale.x`, `scale.y`, `position.x`, `position.y`, `rotation`, `opacity`. `easing` is `linear` unless given.
- Effects that follow the light of the picture first even out dark, pale or flat clips. `"fit": false` on an effect leaves the clip as it is, which is what you want for pictures that were drawn for that effect.
- Percent settings run from 0 to 100, as in the app. The settings of every effect: `packages/core/src/video/hyper-effects.ts` and `pro-effects.ts`. Transitions: `packages/core/src/video/transition-default-params.ts`. Word looks: `packages/core/src/text/text-animation-presets.ts`.

## Camera paths

A camera move that was read off another video can be put on anything:

```json
"paths": [{ "at": 0, "for": 33, "tracks": ["main", "words"], "from": 0, "fps": 24,
            "steps": { "1": { "zoom": 1.04, "x": 0.0025, "y": 0.0209, "turn": -1.37 }, "2": { "zoom": 1.13 } },
            "start": { "zoom": 1.2 }, "amount": 1 }]
```

- `paths` moves everything on `tracks` (all of them when left out) between `at` and `for` together, words too. `path` on one clip, scene or text takes the same settings without `at`, `for` and `tracks`, and counts from its own start.
- `steps` says how the picture changed from the frame before: `zoom` is a factor, `x` and `y` are shares of the frame to the right and down, `turn` is degrees clockwise. Everything turns and grows around the middle of the frame. `from` is the number of the first frame, `fps` the speed of the video it was read from.
- Frames missing from `steps` go on at the pace of the frames around them when four or fewer are missing; `"gaps": "still"` stands still instead.
- `start` is where the move begins. Give it some `zoom` when a flat picture would otherwise show its edges. 3D scenes never show an edge: there the camera itself moves.
- With `"keys": [{ "at": 0 }, { "at": 10, "zoom": 1.5, "turn": 20 }]` you write down where the picture is instead of how it changes. `path` also takes that list directly.
- A clip must lie whole inside a path; cut it where the path starts and ends. A path takes the place of `position`, `scale` and `rotation` keys, and works on top of `transform`.

## Light of another video

For rebuilding a shot you have a reference of. `scripts/match-light.mjs` changes a finished video frame by frame until light and color lie where they do in the reference:

```bash
node scripts/match-light.mjs read reference.mp4 light.json --from 12.5 --for 3
node scripts/match-light.mjs apply mine.mp4 light.json out.mp4 --strength 0.8 --at 0
```

- `light.json` holds numbers only: 16 x 9 tiles of color, 17 tone points for each color and four amounts of drawing from fine to rough, for every frame. No picture of the reference is kept.
- `--at` is where in your video the reference begins, in seconds. Frames outside it stay as they are, and so does the sound.
- `--strength` ends at 0.8. More leaves soft patches of color on large white areas. `--field`, `--tone` and `--texture` (0 to 1) turn down one of the three.
- It copies light, not drawing. Get the picture right first, with the same things in the same places. To give any other clip a look, use the effect Match a Look (`look-match`): it measures a clip once and never pumps.

## 3D scenes

Scenes: `projector-stage`, `giant-and-watcher`, `word-canyon`, `disco-title`, `bent-words`, `deep-collage`, `glass-gem`, `light-tunnel`, `reality-accordion`, `frame-anatomy`, `gravity-collapse`, `impossible-room`, `memory-carousel`, `magnetic-alphabet`, `letter-flight`, `mirror-stage`.
- Any item in `stage.items` can take `depth` (thickness), `edge` (colors of that thickness, front to back), `bend` (degrees it curves around the viewer), `arch` and `wave` (in item heights).

- `cast`: cut-outs with nothing around them (PNG or WebP), the most important first. `pictures`: whole pictures or video, for thrown light, backdrops and inside letters. Neither is sorted or cut out here; the app's own button does that.
- `words`, `color` (`"#ff2a14"`), `every` (a new picture every so many frames), `seed` (another arrangement).
- `light`, `blur`, `shake`: 1 is as designed, 0 is none.
- `add` puts more things next to the scene's own: `[{ "gem": { "spin": 0.2, "clear": 0.5, "glints": 0.8 }, "color": "#17b56c", "position": [0, 1.2, 1], "rotation": [10, 0, 8], "height": 0.9 }]`. A thing has `words`, `assets`, a `gem`, or none of them (a board or wall, with `surface` `plaster`, `brick` or `planks` and `relief` 0 to 1).
- `look` is another way the scene can look: `attic`, `cinema`, `heaven`, `dream`, `haunted` for `projector-stage`; `emerald`, `smooth`, `crystal`, `diamond`, `prison` for `glass-gem`; `inscription`, `sermon`, `scripture` for `bent-words`. `detail` (`plaster`, `museum`, `cathedral`, `interrogation`) is strong light that keeps drawings readable, in any scene; `projector-stage` has `plaster` unless another is asked for. `"opening": true` starts the scene with the light coming on.
- `wash` (0 to 1) fills a scene with soft light and haze: shadows and lamp edges get soft and the far parts turn pale. The haze gathers around the main lamp and the far corners stay dark. It takes the color of that lamp and gets brighter with `light`. Around 0.4 is a hazy room, 1 is nearly white.
- An item of your own `stage` with `"look": "light"` is drawn as light: black is see-through and the rest is added to what is behind it, without edges or a shadow. Use a soft white spot on black. Every picture that `stage` names must be in `media`; the ones that are missing are named in the error.
- `bent-words` also takes `letters` (their color) and `lines` (how many lines the words make, 0 is automatic).
- `pieces` (how many panels, layers, shards, rooms or photos; 1 is as designed) works in `reality-accordion`, `frame-anatomy`, `gravity-collapse`, `impossible-room` and `memory-carousel`; `moment` (0 to 1, when it happens) in those and `magnetic-alphabet`, but not in `impossible-room`. `gravity-collapse` also takes `pointX` and `pointY`, the point everything falls into, from 0 (left, top) to 1.
- `magnetic-alphabet` turns one phrase into another when `words` has a slash: `"LISTEN / SILENT"`.
- `letter-flight` shows one word after another and shoots through each of them; `pictures` play inside the letters, one for every word. `mirror-stage` stands `words` on a black mirror and gives the room another color at every hit.
- `camera` replaces the scene's own camera: `wide-tilt`, `beat-tilt`, `low-arc` or `crash-in`. Scenes that are a journey keep their own unless you ask. `tempo` is the seconds between two hits, for `mirror-stage` and `beat-tilt`; without it they use the beats of the timeline, or twice a second.
- In your own `stage`, `"hits": { "colors": ["#ff1f6b", "#16d5ff"], "times": [0.5, 1, 1.5] }` (or `"every": 0.5`) colors the lights, the haze and flat words anew at every hit.
- An item can also follow `keys` (`time`, `position`, `rotation`, `size`), `orbit` a point, or fill the frame during `visits`; the types are in `packages/core/src/motion/motion-stage-acts.ts`.
- `stage` replaces whole parts of the finished scene: `camera`, `items`, `lights`, `debris`, `floor`, `mist`, `glow`, `rays`, `rainbow` and the rest of `MotionStage` in `packages/core/src/motion/motion-stage.ts`. Its times are in **seconds** from the start of the scene, whatever `unit` says, and `items` and `lights` name their pictures in `assets` like everything else in the file. One person is about 2 tall, the floor is at y = 0, and the camera looks towards -z.

```json
{ "scene": "light-tunnel", "cast": ["face"], "at": 0, "for": 48,
  "stage": { "camera": [{ "time": 0, "position": [0, 0, 4], "target": [0, 0, -30], "fov": 60 }, { "time": 2, "position": [0, 0, 2], "target": [0, 0, -30], "fov": 90, "roll": 40, "ease": "in" }] } }
```

The build stops with a message when the app loads again in the middle, when the page crashes, or after an hour. `--minutes 120` gives it longer.
