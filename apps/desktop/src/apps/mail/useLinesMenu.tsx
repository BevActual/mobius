import { useEffect, useState, type MouseEvent, type ReactNode } from 'react';
import type { MailContent } from '@mobius/shared';
import { useIn } from '../../common/between/handing';
import { PointMenu } from '../../ui';
import { pickedLines } from './mail-lines';

interface Picked { x: number; y: number; words: string; page: Document }

/** The menu on words picked in a message: copy them, or use their lines in another app. With nothing picked there is none. */
export function useLinesMenu(content: MailContent): {
  /** Its page is in: for a message with its own look, which is a page in a frame. */
  inFrame: (d: Document, frame: HTMLIFrameElement) => void;
  /** For a message in plain words. */
  onContextMenu: (e: MouseEvent) => void;
  menu: ReactNode;
} {
  const [picked, setPicked] = useState<Picked | null>(null);
  useEffect(() => setPicked(null), [content.id]);
  const open = (e: { clientX: number; clientY: number; preventDefault: () => void }, page: Document, box: Element, left = 0, top = 0): void => {
    const chosen = page.getSelection(), words = chosen?.toString() ?? '';
    if (!words.trim() || !chosen!.rangeCount || !chosen!.getRangeAt(0).intersectsNode(box)) return;
    e.preventDefault();
    setPicked({ x: left + e.clientX, y: top + e.clientY, words, page });
  };
  const lines = picked ? pickedLines(picked.words, content.text) : [];
  return {
    inFrame: (d, frame) => {
      d.addEventListener('contextmenu', (e) => { const at = frame.getBoundingClientRect(); open(e, d, d.body, at.left, at.top); });
      // A press in the frame is not heard by the window, so the menu would stay.
      d.addEventListener('pointerdown', () => setPicked(null));
    },
    onContextMenu: (e) => open(e, document, e.currentTarget),
    menu: picked && <PointMenu x={picked.x} y={picked.y} label="Selected words" onClose={() => setPicked(null)} entries={[
      // As Ctrl+C copies them, with their look.
      { label: 'Copy', keys: 'Ctrl+C', run: () => { if (!picked.page.execCommand('copy')) void navigator.clipboard.writeText(picked.words); } },
      ...(lines.length ? [{ label: 'Use in…', run: () => useIn([{ from: { title: content.subject || 'Message' }, lines }]) }] : []),
    ]} />,
  };
}
