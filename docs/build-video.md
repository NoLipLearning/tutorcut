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
- `"onlyOn": "subject"` or `"background"` in any effect keeps it to the person or to what is behind them.
- `"media": ["a", "b", "c"], "every": 2` steps through pictures, a new one every 2 frames.
- `transition` on a clip joins it to the clip before it on the same track, which must end where this one starts.
- A key's `at` counts from the start of its clip. `"effects[0].amount"` is a setting of the clip's first effect. Others: `scale.x`, `scale.y`, `position.x`, `position.y`, `rotation`, `opacity`. `easing` is `linear` unless given.
- Percent settings run from 0 to 100, as in the app. The settings of every effect: `packages/core/src/video/hyper-effects.ts` and `pro-effects.ts`. Transitions: `packages/core/src/video/transition-default-params.ts`. Word looks: `packages/core/src/text/text-animation-presets.ts`.
