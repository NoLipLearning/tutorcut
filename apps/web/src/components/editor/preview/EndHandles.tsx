import { useRef } from "react";
import { Button } from "@openreel/ui";

export interface EndHandle { readonly id: string; readonly label: string; /** Pixels of the overlay. */ readonly x: number; readonly y: number }

/** Dots on the picture that are dragged to a point: the two ends of an arrow, the tip of a speech bubble. */
export function EndHandles({ handles, onStart, onDrag, onEnd }: {
  handles: readonly EndHandle[];
  onStart: () => void;
  /** Where the dot should be now, in pixels of the overlay. */
  onDrag: (id: string, x: number, y: number, event: { readonly shiftKey: boolean }) => void;
  onEnd: () => void;
}) {
  const drag = useRef<{ id: string; dx: number; dy: number } | null>(null);
  const stop = () => { if (drag.current) { drag.current = null; onEnd(); } };
  return (
    <>
      {handles.map(({ id, label, x, y }) => (
        <Button key={id} variant="ghost" size="icon" aria-label={label} title={label} data-end-handle={id} tabIndex={-1}
          className="end-handle absolute pointer-events-auto" style={{ left: x, top: y }}
          onMouseDown={(event) => event.stopPropagation()}
          onPointerDown={(event) => {
            if (event.button !== 0) return;
            event.preventDefault();
            event.stopPropagation();
            event.currentTarget.setPointerCapture(event.pointerId);
            drag.current = { id, dx: x - event.clientX, dy: y - event.clientY };
            onStart();
          }}
          onPointerMove={(event) => { if (drag.current?.id === id) onDrag(id, event.clientX + drag.current.dx, event.clientY + drag.current.dy, event); }}
          onPointerUp={stop} onLostPointerCapture={stop} onClick={(event) => event.stopPropagation()} />
      ))}
    </>
  );
}
