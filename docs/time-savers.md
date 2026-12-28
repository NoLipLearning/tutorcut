# Time savers

Cutting silences, filler words and spoken text. Nothing is cut before you have seen it: every cut lies red on the
timeline first, and only **Make the cuts** changes the video, as one undo step.

## Cut out silences

Right-click a clip and choose **Cut out silences…**, or use the tile in **Audio**. The app listens to the clip and
picks a level that suits the recording. In the bar above the timeline you can:

- hear each cut the way it will sound (**Hear a cut**, and the arrows for the next one)
- click a red part to keep it, or drag its edges
- change **Quieter than**, **Longer than** and **Breath to leave**; what you kept by hand stays kept
- leave tracks alone. Music under the talking is left alone from the start
- play the video without the red parts

Any other change to the timeline closes the review, so a cut can never land in the wrong place.

## Cut out filler words

**Cut out filler words…** in the same places. "Um", "uh" and the like start out red. Words that can also be meant, such
as "like" and "you know", are shown too, but start out kept.

The speech model runs on your computer. It is downloaded the first time (about 760 MB, or 100 MB for the fast one). The
model and the language are chosen in **Captions** and used everywhere.

## Cut the video by its text

**Captions > Transcript > Write down what is said** turns the talking into text. Click a word to go there. Select words
and press Delete to cut them out of the video. The text is kept in the project as a caption track that is not in the
picture.

## For developers

- `packages/core/src/audio/speech-pauses.ts`: levels, pauses, and `cutAroundWord`, which moves a cut from the model's
  time to the pause beside the word.
- `apps/web/src/services/cut-review.ts`: finds the cuts, plays them, makes them. `stores/cut-review-store.ts` holds them.
- `apps/web/src/workers/whisper-worker.ts`: with `hesitations`, the model is given a text full of "um" as what came
  before. Without it Whisper leaves them out. The text is taken away before the times of the words are worked out.
- `e2e/cut-review.spec.ts` uses a stand-in for the model. `e2e/speech-model` runs the real one (workflow "Speech model").
