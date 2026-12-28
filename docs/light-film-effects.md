# Light, film, camera and repair effects

Twenty-five effects in the Effects list, with 67 ready-made versions beside them. They work on video, pictures, titles, shapes and adjustment layers.

| Group | Effect | What it does |
| --- | --- | --- |
| Light | Flash Hit | A burst of light that fades, once or again every so many seconds. "Starts" in Properties puts it on the beat |
| Light | Star Glints | Bright spots, colored ones too, get star rays |
| Light | Light Specks | Soft round lights drift in front of the shot |
| Light | Deep Glow | Light spills out of the bright parts |
| Light | Light Leak | Warm light creeps in from the edges |
| Light | Fire, Smoke and Weather | Fire, embers, smoke, fog, snow or rain in front of the shot |
| Light | Lightning | Bolts with branches between two points, with a new shape every few frames |
| Light | Light Bars | Wide soft bars of light slide over the shot, all colors at once or one at a time |
| Light | Glow Line | A bright line draws itself in loops, as an arch, as beams or along eight points you set, with a wide glow |
| Distort | Fly Through | The shot becomes a tunnel that rushes past, stretched out from a point. Its colors stay. "Bits flying past" adds small lights at another speed |
| Distort | Shake Hit | One strength slider for a blow to the camera: shake, turn, jump closer. "How long" 0 keeps shaking; "Jump instead of glide" makes it hard jolts |
| Distort | Kaleidoscope | Kaleidoscope, mirror tiles, or an endless tunnel of the shot |
| Distort | Water and Glass | Under water, hot air, rain on glass, running water, glass blocks |
| Distort | Bendy Limb | An arm, leg or tail of a cut-out, sticker or drawing bends and reaches for a point. Drag the three dots on the picture |
| Film and TV | Film | Grain, red around lights, film colors, dust, scratches, wobble |
| Film and TV | Old TV | Curved glass, picture lines, snow, breaking up, rolling |
| Film and TV | Interference Lines | Fine bent lines in shimmering colors, broken into dashes; "How often" makes them flash for single frames |
| Film and TV | Soft Color Blocks | Blurred red, green and blue blocks that jump about, everywhere or along one side |
| Film and TV | Special Camera | Night vision, heat camera, X-ray, security camera, and the marks of a viewfinder |
| Stylize | Heat Map | Dark to bright becomes one run of glowing colors: fire, ice, toxic, violet, gold or steel |
| Stylize | Match a Look | The shot takes on the light, colors, texture and glow of a look: seven ready-made ones, or one learned from a picture or video of your project |
| Stylize | Drawn Look | Comic, pencil, painting, ink |
| Stylize | Photo | With a flash the shot becomes a printed photo on a blurred copy of itself |
| Repair | Clean Up Video | Takes noise out of dark footage and keeps edges |
| Repair | Smooth Skin | Softens skin, light or dark, and leaves eyes, hair and clothes sharp |

## Match a Look

Choose a look, or pick a picture or video of the project under "Learn a look from". Only numbers are read from it (how
light is spread, which color sits at each brightness, how fine the drawing is), never the picture itself, so the learned
look stays in the project after that file is gone. The clip is looked at too: a dark one and a bright one end up with the
same light, and a noisy one is stretched less. "Light" sets how far that goes. It works best as the first effect of a
clip. Auto-Edit uses it on calm shots and in bursts.

## Bendy Limb

Put the first dot on the shoulder, just where the arm leaves the body, and the second on the hand as it is in the picture.
Then drag the third to where the hand should go. "Wave" swings it. Set keys on "Hand goes to" to move it from place to
place. It is made for pictures with a see-through background: in an ordinary video the place where the arm was turns
see-through, and an arm can't leave the frame of its clip.

## One click

- **Freeze as Photo** (right-click a clip): the shot stops under the playhead for two seconds as a photo, and then goes on.
- **Smooth slow motion** (Speed tab): one slider; the missing pictures in between are worked out.
- **Clean up video** (in the properties of a clip): Clean Up Video on or off.
- **Camera views** (Callouts): camcorder, security camera, night vision or heat camera. The titles in them can be changed.
- **Drop and bounce** (Animations): the selected titles, shapes, stickers and pictures drop in, fall down, are thrown in or
  float around, and bounce off each other. The movement is kept as ordinary keys and replaces earlier keys for place and
  turn. "None" takes it off again.

## For developers

Each effect is one record in `packages/core/src/video/look-light.ts`, `look-camera.ts`, `look-drawn.ts`, `look-weather.ts`, `look-limb.ts`, `look-rush.ts`, `look-signal.ts` or `look-match.ts`: its settings, its processor version (`shade`) and its graphics card version (`body`), side by side. `look-effects.ts` lists them, with their groups and ready-made versions, and `hyper-effects.ts` and `hyper-effect-shaders.ts` run them.

- Match a Look keeps the look as 94 characters in `lookNumbers` and the measure of its own clip in `clipLook`; `readLook` makes both. `clip-light-service.ts` fills in the second.
- `LOOK_MOVES` names those that move the picture. They run a second time for the see-through part, where `solid` is set, so that a title or a cut-out moves as a whole. Only add light or tint when `solid` is not set.
- `e2e/hyperjumper.spec.ts` compares both versions, point by point, for every effect and every ready-made version.
- Smooth Skin finds skin by its color. A wooden table can look like skin; "What counts as skin" narrows it, and an effect mask limits it to a face.
- `packages/core/src/editing/drop-physics.ts` works out falling boxes and balls; the same start always gives the same
  movement. `apps/web/src/services/drop-and-bounce.ts` knows the sizes and turns it into keys that start with `physics-`.
- `e2e/one-click-looks.spec.ts` compares the preview with the export for everything under "One click" and for Bendy Limb.
