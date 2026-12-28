# Callouts, library, themes, and in and out

## Point at it

**Callouts > Shapes > Point at it** has nine callouts: arrow, speech bubble, box, circle, highlight, spotlight, blur,
pixelate and magnifier. One click puts it at the playhead. Each is an ordinary clip: it can be moved, turned, faded,
animated and made to follow a track.

- An arrow has a dot at each end. Drag a dot to where it should point. Shift keeps it straight.
- A speech bubble has a dot at its tip.
- Highlight, spotlight, blur, pixelate and magnifier change the picture below them. What they do, how strongly and how
  soft the edge is, is under **Shape Properties**. One can be turned into another.

## In the picture

Anything in the picture can be clicked to select it and dragged where it lies. Double-click a title to change its words.
Things on a locked track stay where they are.

## Library

**Library > Mine** keeps pieces for every project: an intro, a title, a sound, or several clips together. Select them and
press **Add selected clips**, or right-click and choose **Add to Library**. Click a piece to put it at the playhead, or
drag it onto the timeline. It comes back with its media, effects, animations and the same order of tracks.

**Save all to a file** writes the library and the themes to one `.tutorcut-library` file. **Open a library file** adds
them on another computer.

## Themes

A theme is four colors and a title font. The one that is chosen is what new titles and callouts start with.
**Use on the whole video** changes what is already there, as one undo step. Locked tracks and captions are left alone.

## In and out

**Animations > In and out** lets the selected clips come in at the start and leave the same way at the end. The animation
stays at the ends when the clip is made longer or shorter, and comes along when it is moved.

## For developers

- `packages/core/src/graphics/draw-shape.ts` is the only drawing of 2D shapes; preview and export both use it. Sizes of
  lines, corners and shadows are pixels of a 1080-line frame. `graphics/lens.ts` changes the picture under a callout.
- `packages/core/src/editing/library-asset.ts` takes clips out of a project and puts them into another.
  `apply-theme.ts` recolors one. `one-click-keys.ts` moves one-click animations along with their clip.
- `apps/web/src/services/my-library.ts` keeps the library in the browser's storage; `library-file.ts` is the file.
- `apps/web/src/components/editor/preview/item-at-point.ts` finds what lies on top under the pointer.
- `e2e/callouts-library.spec.ts` compares every callout in the preview with the export, and carries an intro and a theme
  from one project to another.
