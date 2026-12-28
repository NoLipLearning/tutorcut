# Sound

On the simple screen every sound tool most videos need is one control. The full screen keeps all the professional tools.

| To do this | Do this | Windows | Mac |
| --- | --- | --- | --- |
| Change the volume of a clip | Drag the line on the clip | | |
| Change the volume partway | Double-click the line to add a point, then drag it | | |
| Clean up a voice (noise out, volume even) | Audio tab > Clean up voice | | |
| Lower the other tracks while a clip plays | Lower other sound | | |
| Silence a section | Mark it on the timeline, select the clip | Shift+S | Option+S |
| Bring it back | Same section, same clip | Shift+R | Option+R |
| Raise or lower the pitch | Pitch, in semitones; the length stays the same | | |
| Set the level of the whole video | Audio > Effects > Overall volume | | |
| Show the sound as moving bars, a wave or a circle | Audio > Effects > Show the sound | | |
| Save only the sound | Export > Sound only: MP3, M4A or WAV | | |

An audio effect can be clicked (it goes on the selected clip) or dragged onto a clip.

## How it is built

- `apps/web/src/services/simple-audio.ts` holds one function per control. They write the same clip settings as the
  full tools, so a clip can move between the two screens.
- "Lower other sound" is `metadata.emphasize` on the clip; the mixer turns the other tracks down in the preview and
  in the export from the same plan.
- A visualizer is a shape with `visualizer` set (`packages/core/src/audio/visualizer.ts`). It reads the finished mix, so
  the preview and the export draw the same picture.
- Sound files are written in pieces (`packages/core/src/export/audio-file-writer.ts`), so a long export does not need
  the whole mix in memory. Long sound is also read in pieces, each decoded from a little earlier than needed, because a
  decoder that starts cold dips at the join; sound at another sample rate is converted as one piece. MP3 uses LAME through `@mediabunny/mp3-encoder` (MPL-2.0).

## Limits

- Changing pitch or speed on a clip longer than 10 minutes: the preview plays it without the pitch correction. The export is right.
- An MP3 starts about 25 ms late. Every MP3 has this lead-in; it does not grow. Use M4A or WAV when the sound must line up to the frame.
- A WAV file stops at 4 GB, about 4 hours of 24-bit stereo.
- Removing noise downloads its model from the internet the first time.
