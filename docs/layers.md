# The layers window

For detailed work on one clip: layers, keys with curves, masks, linked layers, text animation, cameras, lights and 3D.

## Opening it

- Right-click a clip and choose **Open as Layers**, or use the button at the bottom of Animations.
- Double-click a 3D scene, or press **Open clip as layers** in its Properties.
- **Add empty layers clip** (Animations) puts an empty one at the playhead.

A plain clip is converted in one undo step. It looks and sounds the same: trim, speed, reverse, effects and
position stay on the clip, the footage becomes the first layer, and its sound moves to a clip of its own on an audio
track, because a layers clip has no sound. A clip that shares its layers with another gets its own copy first.
Clips with Stabilize or Remove Object on, or on a locked track, are refused with the reason.

**Done** goes back to the timeline. There is nothing to save or render: the clip on the timeline *is* the layers.

## How it is built

| Piece | Where |
| --- | --- |
| Conversion of a clip | `openClipAsLayers` in `packages/core/src/timeline/sequences.ts` |
| Opening, empty clip | `apps/web/src/services/layers/layers.ts` |
| Window and panels | `apps/web/src/motion/` (`LayersWindow.tsx`); loaded only when opened |
| Drawing, for preview and export alike | `packages/core/src/motion/motion-renderer.ts` through `VideoEngine.renderScene` |
| Controls of a 3D scene | `motion/components/inspector/StageInspector.tsx` |

The panels are OpenReel's own from before version 1.1, brought back from git history (`38c7e26c^`) and changed.

Rules to keep:

- Save changes with `editComposition` (`motion/edit-composition.ts`). While the pointer is down they are previews;
  letting go makes one undo step.
- An anchor is a share of the layer's box (0.5, 0.5 is the middle), never pixels: `getMotionAnchorOffset`.
- A composition shorter than its clip holds its last frame. A 3D scene keeps going.
- The main preview does not draw while the window is open.

## Checked

`apps/web/e2e/layers.spec.ts`: a clip opened as layers shows the same picture plain, faster, reversed, moved, cropped,
filled, tall and blurred (less than 1 of 255 apart); text shows in the preview as in the export; undo gives the plain
clip back; a dragged slider is one undo step; a 3D scene can be changed by hand and started over.

## Not there yet

- The window plays without sound.
- The restored panels are in English only; the window's frame and the scene controls are translated.
