/** The keys. */
import { useEffect } from 'react';
import type { ViewName } from '../../cad/cad-view';
import { EDIT_MODES } from '../scene-edit';
import { BRUSHES } from '../scene-sculpt';
import { VIEW_BUTTONS } from './parts';
import type { WithGroupsAndCopies } from './useGroupsAndCopies';
import type { Later } from './later';

export function useSceneKeys(had: WithGroupsAndCopies, later: Later) {
  const {
    wrap, doc, filmingNow, taking, modalNow, finishModal, setModal, startModal, historyNow, setPart, setPlaying, goTo,
    anim, frameNo, jumpKey, sculpting, toggleSculpt, setBrush, setBrushSize, editing, unkey, chosen, keyHere,
    toggleEdit, setEditMode, setPicked, loopCutNow, bevelNow, dissolveNow, setCutting, softNow, linkedNow, partNow,
    fillNow, moreOrLess, allCorners, startEditModal, extrudeNow, insetNow, mergeNow, deleteNow, canvas, setAdding,
    pointer, duplicate, change, ungroupNow, groupNow, setChosen, setLook, frame, lookThrough, turnTo, thing, setThing,
    takeThing, remove, edit,
  } = had;
  // Blender's keys, inside the view, the outliner and the Inspector.
  useEffect(() => {
    const { makeFilm, savePicture } = later;
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (!t?.closest?.('.scene-view, .scene-inspector, .scene-objects')) return;
      const typing = ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName) || t.isContentEditable;
      if (e.key === 'Escape' && typing) { wrap.current?.focus(); return; }
      const k = e.key.toLowerCase();
      // A slider that was just moved has the keys, and takes no words: its change is taken back from there.
      if ((typing && !((e.ctrlKey || e.metaKey) && (k === 'z' || k === 'y') && (t as HTMLInputElement).type === 'range')) || !doc) return;
      if (filmingNow.current) { if (e.key === 'Escape') { e.preventDefault(); filmingNow.current.stop.abort(); } return; }
      if (taking && e.key === 'Escape') { e.preventDefault(); taking.stop.abort(); return; }
      if (e.key === 'F12' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); void makeFilm(); return; }
      const m = modalNow.current;
      if (m) {
        e.preventDefault();
        if (e.key === 'Escape') { finishModal(false); return; }
        if (e.key === 'Enter') { finishModal(true); return; }
        if (k === 'x' || k === 'y' || k === 'z') { const axis = ({ x: 0, y: 1, z: 2 } as const)[k]; setModal({ ...m, axis: m.axis === axis ? null : axis }); return; }
        if (/^[0-9.]$/.test(e.key) || (e.key === '-' && m.typed === '')) { setModal({ ...m, typed: m.typed + e.key }); return; }
        if (e.key === 'Backspace') { setModal({ ...m, typed: m.typed.slice(0, -1) }); return; }
        if (k === 'g' || k === 'r' || k === 's') { const kind = ({ g: 'move', r: 'turn', s: 'scale' } as const)[k]; if (kind !== m.kind) { finishModal(false); window.setTimeout(() => startModal(kind), 0); } }
        return;
      }
      if ((e.ctrlKey || e.metaKey) && !e.altKey && (k === 'z' || k === 'y')) {
        e.preventDefault();
        if (k === 'y' || e.shiftKey) historyNow.current.redo(); else historyNow.current.undo();
        return;
      }
      if (e.key === 'F12') { e.preventDefault(); void savePicture(); return; }
      // The timeline's keys, as Blender's: Space plays, the arrows step and jump between keys.
      if (!e.ctrlKey && !e.metaKey && !e.altKey) {
        if (e.key === ' ' && t.tagName !== 'BUTTON') { e.preventDefault(); setPart('animate'); setPlaying((p) => !p); return; }
        if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); const right = e.key === 'ArrowRight'; goTo(e.shiftKey ? (right ? anim.end : anim.start) : frameNo + (right ? 1 : -1)); return; }
        if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); jumpKey(e.key === 'ArrowDown'); return; }
      }
      if (sculpting) {
        // Sculpt mode's keys: a letter picks a brush, [ and ] size it, Tab goes back to objects.
        if (e.key === 'Tab' && !e.ctrlKey && !e.altKey && !e.metaKey) { e.preventDefault(); toggleSculpt(); return; }
        if (e.ctrlKey || e.metaKey || e.altKey) return;
        const b = BRUSHES.find((x) => x.key.toLowerCase() === k);
        if (b && !e.shiftKey) { e.preventDefault(); setBrush(b.id); return; }
        if (e.key === '[' || e.key === ']') { e.preventDefault(); setBrushSize((r) => Math.round(Math.min(400, Math.max(5, e.key === ']' ? r * 1.25 : r / 1.25)))); return; }
        if (e.key === 'Escape') { e.preventDefault(); toggleSculpt(); return; }
        if (k === 'h' || k === 'x' || e.key === 'Delete' || e.key === 'Backspace' || (e.shiftKey && (k === 'a' || k === 'd'))) { e.preventDefault(); return; }
      }
      if (!editing && !sculpting && e.altKey && !e.ctrlKey && !e.metaKey && k === 'i') { e.preventDefault(); unkey(chosen); return; }
      if (!editing && !sculpting && !e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey && k === 'i') { e.preventDefault(); keyHere(chosen); return; }
      if (e.key === 'Tab' && !e.ctrlKey && !e.altKey && !e.metaKey && t.closest('.scene-stage')) { e.preventDefault(); toggleEdit(); return; }
      if (editing) {
        // Edit mode's own keys; the view's keys (Z, F, Home, 0, the number pad) fall through.
        if (!e.ctrlKey && !e.metaKey && !e.altKey && /^Digit[123]$/.test(e.code)) { e.preventDefault(); setEditMode(EDIT_MODES[Number(e.code.slice(5)) - 1]!.id); return; }
        if (e.altKey && k === 'a') { e.preventDefault(); setPicked([]); return; }
        if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && k === 'r') { e.preventDefault(); loopCutNow(true); return; }
        if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && k === 'b') { e.preventDefault(); bevelNow(); return; }
        if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && k === 'x') { e.preventDefault(); dissolveNow(); return; }
        if (e.ctrlKey || e.metaKey || e.altKey) return;
        const own: Record<string, () => void> = { k: () => setCutting(true), o: softNow, l: linkedNow, p: partNow, f: fillNow, ']': () => moreOrLess(true), '[': () => moreOrLess(false) };
        if (own[k] && !e.shiftKey) { e.preventDefault(); own[k](); return; }
        if (e.key === 'Escape') { setPicked([]); return; }
        if (k === 'a') { e.preventDefault(); allCorners(); return; }
        if (k === 'g' || k === 'r' || k === 's') { e.preventDefault(); startEditModal(({ g: 'move', r: 'turn', s: 'scale' } as const)[k]); return; }
        if (k === 'e') { e.preventDefault(); extrudeNow(); return; }
        if (k === 'i') { e.preventDefault(); insetNow(); return; }
        if (k === 'm') { e.preventDefault(); mergeNow(); return; }
        if (k === 'x' || e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); deleteNow(); return; }
        if (k === 'h' || (e.shiftKey && (k === 'a' || k === 'd'))) { e.preventDefault(); return; }
      }
      if (e.shiftKey && k === 'a' && !e.ctrlKey && !e.altKey) { e.preventDefault(); const r = canvas.current!.getBoundingClientRect(); setAdding({ x: r.left + pointer.current.x, y: r.top + pointer.current.y }); return; }
      if (e.shiftKey && k === 'd' && !e.ctrlKey && !e.altKey) { e.preventDefault(); duplicate(chosen); return; }
      if (e.altKey && k === 'h') { e.preventDefault(); change((d) => { for (const o of d.objects) delete o.hidden; }); return; }
      if ((e.ctrlKey || e.metaKey) && !e.altKey && k === 'g') { e.preventDefault(); if (!sculpting) { if (e.shiftKey) ungroupNow(); else groupNow(); } return; }
      if (e.altKey && k === 'a') { e.preventDefault(); setChosen([]); return; }
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === 'Escape') { setChosen([]); return; }
      if (k === 'a') { e.preventDefault(); setChosen((c) => (c.length === doc.objects.length ? [] : doc.objects.filter((o) => !o.hidden).map((o) => o.id))); return; }
      if (k === 'z') { e.preventDefault(); if (e.shiftKey) setLook((l) => (l === 'rendered' ? 'solid' : 'rendered')); else setLook((l) => (l === 'solid' ? 'lit' : 'solid')); return; }
      if (k === 'f' || e.key === '.') { e.preventDefault(); frame(); return; }
      if (e.key === 'Home') { e.preventDefault(); frame(null, true); return; }
      if (e.key === '0') { e.preventDefault(); lookThrough(); return; }
      const byKey = VIEW_BUTTONS.find((v) => v.key === e.key && v.id !== 'camera');
      if (byKey) { e.preventDefault(); turnTo(byKey.id as ViewName); return; }
      if (!chosen.length || sculpting) return;
      if (k === 'g' || k === 'r' || k === 's') { e.preventDefault(); startModal(({ g: 'move', r: 'turn', s: 'scale' } as const)[k]); return; }
      if (thing && e.key === 'Escape') { e.preventDefault(); setThing(null); return; }
      if (k === 'x' || e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); if (thing) takeThing(); else remove(chosen); return; }
      if (k === 'h') { e.preventDefault(); edit(chosen, (o) => { o.hidden = true; }); setChosen([]); return; }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });
  return {

  };
}

export type WithSceneKeys = WithGroupsAndCopies & ReturnType<typeof useSceneKeys>;
