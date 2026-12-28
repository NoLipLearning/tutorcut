# The timeline

On the simple screen the timeline follows Camtasia. The full screen keeps the professional behaviour it had.

| To do this | Do this | Windows | Mac |
| --- | --- | --- | --- |
| Split at the playhead | Toolbar or menu | S | Cmd+T |
| Hold the last frame | Alt-drag the end of a clip | | |
| Hold the frame under the playhead | Right-click > Extend Frame | Shift+E | Shift+E |
| Trim and close the gap | Shift-drag an edge | | |
| Keep a track free of gaps | The magnet on the track | | |
| Make split pieces one clip again | Right-click > Stitch | Ctrl+Alt+I | Cmd+Option+I |
| Put clips in one group | Right-click > Group | Ctrl+G | Cmd+G |
| Open a group in its own tab | Double-click it | | |
| Take a group apart | Right-click > Ungroup | Ctrl+U | Cmd+U |
| Copy the look, size, position and sound of a clip | Right-click > Copy Properties | Ctrl+Shift+C | Cmd+Shift+C |
| Replace a clip, keeping its place and look | Drop new media on it | | |
| Zoom in as far as it goes | | Ctrl+Shift+9 | Cmd+Shift+9 |
| Make every track taller or shorter | | Alt+= / Alt+- | Option+= / Option+- |
| Mark a chapter | Shift+M; it is written into the exported MP4 or MOV | Shift+M | Shift+M |

Every shortcut can be changed in Settings. One undo takes back one of these steps.

## How it is built

- `clip.holdTail` is the time a clip's last frame is held. It is part of `clip.duration`, silent, and absent on
  clips without a hold. Everything that needs to know where the footage ends asks `editing/clip-hold.ts`.
- A magnetic track is `track.magnetic`. `services/magnetic-tracks.ts` closes gaps after every change and folds that
  into the same undo step.
- A group is a nested sequence (`timeline/sequences.ts`: `nestClips`, `unnestClip`).
- On the simple screen a ripple moves the clip's own track only. On the full screen it moves every sync-locked track.
