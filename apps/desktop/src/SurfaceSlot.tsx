import { useEffect, useRef } from 'react';

/**
 * A native web view is drawn by the main process above this window's DOM, so the DOM cannot contain it.
 * This reserves the space and reports its rectangle. When `hidden` is true (an overlay is open) the view is
 * hidden immediately and synchronously: hiding must never wait for a rendering frame, because frames are
 * throttled when a window is occluded and the page would stay on top of the overlay.
 * The slot lives only while a pane shows the browser, so going away hides the view too: otherwise the page would
 * stay drawn over whichever app took the pane.
 */
export function SurfaceSlot({ hidden, beside = false }: { hidden: boolean; /** Split view: the second page's place, reported with setBesideBounds. */ beside?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const set = (b: { x: number; y: number; width: number; height: number } | null) => (beside ? window.mobius.surface.setBesideBounds?.(b) : window.mobius.surface.setBounds(b));
    if (hidden) {
      set(null);
      return;
    }
    // The rectangle on screen, transforms included: while the pane is still moving in (an app switch scales and slides
    // it), that is not where it ends up, and the ResizeObserver says nothing when only a transform changes. So after each
    // report the slot keeps looking, frame by frame, until its rectangle has held still and matches its laid-out size.
    let sent = '';
    let frame = 0;
    let still = 0;
    let left = 0;
    const measure = () => {
      const { x, y, width, height } = element.getBoundingClientRect();
      const key = `${x},${y},${width},${height}`;
      if (key !== sent) { sent = key; still = 0; set({ x, y, width, height }); } else still += 1;
      return Math.abs(width - element.offsetWidth) <= 1 && Math.abs(height - element.offsetHeight) <= 1;
    };
    const settle = () => {
      frame = 0;
      const laidOut = measure();
      left -= 1;
      if ((!laidOut || still < 2) && left > 0) frame = requestAnimationFrame(settle);
    };
    const report = () => {
      cancelAnimationFrame(frame);
      left = 90;
      settle();
    };
    report();
    const observer = new ResizeObserver(report);
    observer.observe(element);
    window.addEventListener('resize', report);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      window.removeEventListener('resize', report);
      set(null);
    };
  }, [hidden, beside]);

  return <div ref={ref} className="surface-slot" data-beside={beside || undefined} data-testid={beside ? 'surface-slot-beside' : 'surface-slot'} aria-hidden="true" />;
}
