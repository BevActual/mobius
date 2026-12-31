import { useLayoutEffect, useRef } from 'react';
import { barIcon, Menu, OneTool, type MenuEntry } from '../../ui';
import { MobiusMark } from '../../common/basics/MobiusMark';
import { boxTools, type BoxTools } from './SlidesBar';
import { SLIDE_FONTS, type Box } from './slides-format';
import { FONT_NAMES } from './slides-theme';

const MORE = barIcon('M5 10h.01M10 10h.01M15 10h.01');
const SIZES = [12, 14, 18, 24, 32, 44, 60, 80, 120];
/** Between the capsule and the box. */
const GAP = 10;

/**
 * The picked box's tools, beside it on the slide (docs/design/desk.md): its font, size, bold and color, what a table,
 * chart, clip, line or picture has of its own, the rest behind "…", and Mobius for its words. The same tools the bar
 * has in the box's place where the app has a side bar. With several picked, only what is done to them all.
 */
export function SlidesBeside({ tools: b, boxes }: { tools: BoxTools; /** The picked boxes, to stand beside. */ boxes: readonly Box[] }) {
  const el = useRef<HTMLDivElement>(null);
  const top = Math.min(...boxes.map((x) => x.y)), foot = Math.max(...boxes.map((x) => x.y + x.h)), left = Math.min(...boxes.map((x) => x.x));
  // Over the box's top left corner; under it where the slide ends above, and inside it when it fills the slide.
  useLayoutEffect(() => {
    const own = el.current, slide = own?.parentElement;
    if (!own || !slide) return undefined;
    const place = () => {
      const w = own.offsetWidth, h = own.offsetHeight, W = slide.clientWidth, H = slide.clientHeight;
      const above = (top / 100) * H - h - GAP, under = (foot / 100) * H + GAP;
      own.style.left = `${Math.max(0, Math.min(W - w, (left / 100) * W))}px`;
      own.style.top = `${above >= 0 ? Math.min(above, H - h) : under + h <= H ? under : GAP}px`;
    };
    place();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const sizes = new ResizeObserver(place);
    sizes.observe(slide);
    sizes.observe(own);
    return () => sizes.disconnect();
  }, [top, foot, left]);

  const many = b.count > 1;
  const [own = [], look = []] = boxTools(b);
  const color = b.colors ? look[0] : undefined;
  const { font, points, bold, words } = b;
  const sizes = points ? [...new Set([...SIZES, points.value])].sort((x, y) => x - y) : [];
  const more: MenuEntry[] = [
    ...(!many && words?.edit ? [{ label: 'Edit words', keys: 'Enter', run: words.edit }] : []),
    ...(!many && b.out ? [{ ...b.out, separated: false }] : []),
    ...b.arrange.map((e, i) => (i === 0 ? { ...e, separated: true } : e)),
    { label: many ? 'Delete boxes' : 'Delete box', keys: 'Delete', danger: true, separated: true, run: b.remove },
  ];
  return (
    <div ref={el} className="slides-beside glass-over" role="toolbar" aria-label={many ? 'Chosen boxes' : 'Chosen box'}
      onPointerDown={(e) => e.stopPropagation()} onMouseDown={(e) => e.preventDefault()}>
      {many ? <span className="slides-beside-count" role="status">{b.count} selected</span> : <>
        {font && <Menu label="Font" entries={SLIDE_FONTS.map((f) => ({ label: FONT_NAMES[f], checked: font.value === f, run: () => font.pick(f) }))}
          trigger={<button type="button" aria-label={`Font: ${FONT_NAMES[font.value]}`} title="Font">{FONT_NAMES[font.value]}</button>} />}
        {points && <Menu label="Size" entries={[
          { label: 'Smaller', disabled: !words?.smaller, run: () => words?.smaller?.() }, { label: 'Bigger', disabled: !words?.bigger, run: () => words?.bigger?.() },
          ...sizes.map((n, i) => ({ label: String(n), checked: points.value === n, separated: i === 0, run: () => points.pick(n) })),
        ]} trigger={<button type="button" aria-label={`Size: ${points.value}`} title="Size, in points">{points.value}</button>} />}
        {bold && <button type="button" className="slides-beside-bold" aria-label="Bold" title="Bold (Ctrl+B while typing)" aria-pressed={bold.on} onClick={bold.toggle}>B</button>}
        {color && <OneTool tool={color} />}
        {own.map((t) => <OneTool key={t.label} tool={t} />)}
      </>}
      <Menu label="More" entries={more} trigger={<button type="button" className="one-tool" aria-label="More" title="Arrange, delete and more">{MORE}</button>} />
      {!many && b.ask && <button type="button" className="one-tool" aria-label="Ask Mobius about this" title="Ask Mobius about these words" onClick={b.ask}><MobiusMark size={18} /></button>}
    </div>
  );
}
