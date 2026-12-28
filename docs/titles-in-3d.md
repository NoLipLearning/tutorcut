# 3D titles

**Callouts > Text > 3D titles** adds a title made of real blocks: gold, chrome, copper, dark steel, glass, neon, plastic,
stone, wood or lava. Any title turns into one with **3D title** in its settings, and back with **None**.

- **Movement** moves the camera: still, sway, push in, orbit, fly in, stand up, spin, slam, fly through.
- Every font works, imported ones and other alphabets too.
- Glass, neon and plastic take the color of the text. The others have their own.
- The depth is under **Advanced text properties**.

## For developers

- `packages/core/src/text/title-3d.ts` holds the names and the movements, without any drawing. A movement is a pure
  function of the time in the clip, so the preview and the export agree.
- `video/letter-outlines.ts` reads the outline of the letters from a drawn picture of them. That is why every font works.
- `video/title-3d-render.ts` builds and draws the blocks. It loads three.js, so nothing at startup may import it.
- The pictures in `apps/web/public/title-3d` were drawn by the same code.
- `e2e/title-3d.spec.ts` compares every material and movement in the preview with the export.
