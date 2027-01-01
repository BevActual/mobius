import { useEffect, useRef } from 'react';

/**
 * Draws in the next frame whenever `draw` changes. Changes that come quicker than the frames share one, which draws the
 * newest: put off anew at each change, a view turned with a quick mouse would keep skipping frames.
 */
export function useDraw(draw: () => void): void {
  const newest = useRef(draw), frame = useRef(0);
  newest.current = draw;
  useEffect(() => { frame.current ||= requestAnimationFrame(() => { frame.current = 0; newest.current(); }); }, [draw]);
  useEffect(() => () => { cancelAnimationFrame(frame.current); frame.current = 0; }, []);
}
