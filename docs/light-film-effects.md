# Light, film, camera and repair effects

Fourteen effects in the Effects list, with 30 ready-made versions beside them. They work on video, pictures, titles, shapes and adjustment layers.

| Group | Effect | What it does |
| --- | --- | --- |
| Light | Flash Hit | A burst of light that fades, once or again every so many seconds. "Starts" in Properties puts it on the beat |
| Light | Star Glints | Bright spots, colored ones too, get star rays |
| Light | Light Specks | Soft round lights drift in front of the shot |
| Light | Deep Glow | Light spills out of the bright parts |
| Light | Light Leak | Warm light creeps in from the edges |
| Distort | Shake Hit | One strength slider for a blow to the camera: shake, turn, jump closer. "How long" 0 keeps shaking |
| Distort | Kaleidoscope | Kaleidoscope, mirror tiles, or an endless tunnel of the shot |
| Distort | Water and Glass | Under water, hot air, rain on glass, running water, glass blocks |
| Film and TV | Film | Grain, red around lights, film colors, dust, scratches, wobble |
| Film and TV | Old TV | Curved glass, picture lines, snow, breaking up, rolling |
| Film and TV | Special Camera | Night vision, heat camera, X-ray, security camera |
| Stylize | Drawn Look | Comic, pencil, painting, ink |
| Repair | Clean Up Video | Takes noise out of dark footage and keeps edges |
| Repair | Smooth Skin | Softens skin, light or dark, and leaves eyes, hair and clothes sharp |

## For developers

Each effect is one record in `packages/core/src/video/look-light.ts`, `look-camera.ts` or `look-drawn.ts`: its settings, its processor version (`shade`) and its graphics card version (`body`), side by side. `look-effects.ts` lists them, with their groups and ready-made versions, and `hyper-effects.ts` and `hyper-effect-shaders.ts` run them.

- `LOOK_MOVES` names those that move the picture. They run a second time for the see-through part, where `solid` is set, so that a title or a cut-out moves as a whole. Only add light or tint when `solid` is not set.
- `e2e/hyperjumper.spec.ts` compares both versions, point by point, for every effect and every ready-made version.
- Smooth Skin finds skin by its color. A wooden table can look like skin; "What counts as skin" narrows it, and an effect mask limits it to a face.
