# Tracking

Right-click a video clip and choose **Track something…**, or use the button in its properties.

**A person or thing.** Put the box on it and press **Track it**. The track runs from the playhead to both ends of the clip. Then pick what follows it: text, an arrow, a circle, a frame, a picture or clip that covers it, anything already on the timeline, a blur or black spot that hides it, a spotlight, or the camera.

**A screen or sign.** Drag the four corners onto its corners and press **Track it**. The picture or clip you choose is bent to fit and stays on it.

When the track slips, the panel lists the moments. Go to one, put the box or the corners back and press **Fix from here**. Everything that follows moves along, as one undo step.

## How it fits together

| Part | Where |
| --- | --- |
| The panel | `apps/web/src/components/editor/TrackPanel.tsx`, loaded when first opened |
| What can follow, and changing it | `services/track-attach.ts` |
| Hidden spot, spotlight and camera | `services/track-followers.ts`; the two spots are the effects `spot-hide` and `spot-light` in `packages/core` |
| Where a tracked point is on the canvas | `services/tracked-point.ts` |
| Moving every follower after a track changes | `moveFollowers` in `services/motion-tracking-edit.ts` |

The track itself is saved on the clip in pixels of the footage, so it stays right when the clip is moved, scaled or zoomed by the camera.

## Tests

- `e2e/track-something.spec.ts` compares the preview and the exported file with the known path of the thing: covered, followed by the camera, and hidden.
- `e2e/planar-track.spec.ts` does the same for a screen.
- Tried by hand on public test videos that are not in this repository, 28 December 2026:

| Video | Result |
| --- | --- |
| A face, moving camera, hand passing in front (OpenCV `dudek`, 20 s) | Middle of the box off by 4% of the face's width in the middle case, 15% at worst; the hand is reported as a slip |
| A walking person from dark to bright (OpenCV `david`) | Stays on the face; 19% in the middle case, 40% at worst, because the marked box and ours drift apart as the face changes size |
| A car driving out of the picture (Intel `car-detection`) | Followed until it leaves; the rest is reported as a slip |
| A ball grabbed and lifted fast (OpenCV `1920x1080`) | Followed; drifts to one side of the ball when it is turned around |
| A computer screen behind the person in `dudek` | Stays on the screen for 20 s, also while partly outside the picture |

A real sign and a phone screen have not been tried.
