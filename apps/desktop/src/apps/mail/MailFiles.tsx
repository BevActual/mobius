/**
 * The open message's attachments, as chips. A press does what the file is for: a picture, a PDF, a list or a text is
 * shown over the message; a Word, Excel or PowerPoint file opens in its app; anything else is saved to Downloads. A
 * right-click has all of them.
 */
import { useEffect, useRef, useState } from 'react';
import { isNotesFailure, type MailContent } from '@mobius/shared';
import { canLook, lookOf, type Look } from './attachment-look';
import { PeekBody } from '../files/Files';
import { fileKind, sizeWords } from './mail-threads';
import { appForFile, openFile } from '../../common/between/open-file';
import { isNumeric } from '../sheets/sheets-view';
import { Button, Dialog, IconButton, PointMenu, type MenuEntry } from '../../ui';

const KIND_MARK = { pdf: 'PDF', image: 'IMG', sheet: 'XLS', doc: 'DOC', slides: 'PPT', archive: 'ZIP', file: 'FILE' } as const;
/** The folder or album in each app where what is opened from mail is kept. */
const FROM_MAIL = 'From Mail';

interface Attached { name: string; size: number; at: number }
interface Saved { id: string; name: string; folder: string; risky: boolean }

const Arrow = ({ d }: { d: string }) => <svg viewBox="0 0 20 20" aria-hidden="true"><path d={d} /></svg>;

export function MailFiles({ content }: { content: MailContent }) {
  const [problem, setProblem] = useState('');
  const [saved, setSaved] = useState<Saved | null>(null);
  const [looking, setLooking] = useState<number | null>(null);
  const [menu, setMenu] = useState<{ x: number; y: number; f: Attached } | null>(null);
  const shown = useRef(content.id);
  shown.current = content.id;
  useEffect(() => { setProblem(''); setSaved(null); setLooking(null); setMenu(null); }, [content.id]);
  // Each keeps its place in the message (the host takes it); an invitation's calendar part shows as the invitation.
  const files: Attached[] = (content.files ?? content.attachments.map((name) => ({ name, size: -1, calendar: false }))).map((f, at) => ({ ...f, at })).filter((f) => !(f.calendar && content.invite));
  if (files.length === 0) return null;
  const api = window.mobius.mail;

  const save = async (f: Attached) => {
    setProblem('');
    setSaved(null);
    const id = content.id;
    const got = await api?.saveAttachment?.(id, f.at).catch(() => null);
    if (shown.current !== id) return;
    if (!got || isNotesFailure(got)) setProblem(got ? got.message : `${f.name} could not be saved.`);
    else setSaved(got);
  };
  const open = async (f: Attached) => {
    setProblem('');
    setSaved(null);
    const id = content.id;
    const got = await api?.attachment?.(id, f.at).catch(() => null);
    if (shown.current !== id) return;
    if (!got || isNotesFailure(got)) { setProblem(got ? got.message : `${f.name} could not be opened.`); return; }
    setLooking(null);
    openFile({ name: got.name, base64: got.base64, from: `mail:${id}/${f.at}`, into: FROM_MAIL });
  };
  const looks = files.filter((f) => canLook(f.name));
  const press = (f: Attached) => { if (canLook(f.name)) setLooking(f.at); else if (appForFile(f.name)) void open(f); else void save(f); };
  const does = (f: Attached) => (canLook(f.name) ? `Look at ${f.name}` : appForFile(f.name) ? `Open ${f.name} in ${appForFile(f.name)!.name}` : `Save ${f.name} to Downloads`);
  const entries = (f: Attached): MenuEntry[] => {
    const app = appForFile(f.name);
    return [
      ...(canLook(f.name) ? [{ label: 'Look', run: () => setLooking(f.at) }] : []),
      ...(app ? [{ label: `Open in ${app.name}`, run: () => void open(f) }] : []),
      { label: 'Save to Downloads', run: () => void save(f) },
    ];
  };
  const now = looks.find((f) => f.at === looking);
  return (
    <div className="mail-files">
      <ul className="mail-file-list" aria-label="Attachments">
        {files.map((f) => (
          <li key={`${f.at}-${f.name}`}>
            <button type="button" className="mail-file" title={does(f)} aria-label={`${does(f)}${f.size >= 0 ? `, ${sizeWords(f.size)}` : ''}`} onClick={() => press(f)}
              onContextMenu={(e) => { e.preventDefault(); const r = e.currentTarget.getBoundingClientRect(); setMenu({ x: e.clientX || r.left, y: e.clientY || r.bottom, f }); }}>
              <span className="mail-file-kind" data-kind={fileKind(f.name)} aria-hidden="true">{KIND_MARK[fileKind(f.name)]}</span>
              <span className="mail-file-name">{f.name}</span>
              {f.size >= 0 && <span className="mail-file-size">{sizeWords(f.size)}</span>}
            </button>
          </li>
        ))}
      </ul>
      <p className="mail-file-said" role="status">
        {problem}
        {saved && <>Saved “{saved.name}” to {saved.folder || 'Downloads'}
          {!saved.risky && <Button kind="quiet" onClick={() => window.mobius.downloads.open(saved.id)}>Open</Button>}
          <Button kind="quiet" onClick={() => window.mobius.downloads.show(saved.id)}>Show in folder</Button></>}
      </p>
      {menu && <PointMenu x={menu.x} y={menu.y} label={menu.f.name} entries={entries(menu.f)} onClose={() => setMenu(null)} />}
      {now && <LookAt key={content.id} id={content.id} f={now} files={looks} onMove={setLooking} onClose={() => setLooking(null)} onOpen={() => void open(now)} onSave={() => { setLooking(null); void save(now); }} />}
    </div>
  );
}

/** One attachment over the message, with the next and the one before it a press of an arrow away. */
function LookAt({ id, f, files, onMove, onClose, onOpen, onSave }: { id: string; f: Attached; files: Attached[]; onMove: (at: number) => void; onClose: () => void; onOpen: () => void; onSave: () => void }) {
  const [look, setLook] = useState<Look | null>(null);
  const main = useRef<HTMLButtonElement>(null);
  const app = appForFile(f.name);
  useEffect(() => {
    let live = true;
    setLook(null);
    void window.mobius.mail?.attachment?.(id, f.at).catch(() => null).then((got) => {
      if (live) setLook(!got ? { kind: 'none', reason: 'This attachment could not be read.' } : isNotesFailure(got) ? { kind: 'none', reason: got.message } : lookOf(got.name, got.base64));
    });
    return () => { live = false; };
  }, [id, f.at]);
  const place = files.indexOf(f);
  const go = (by: 1 | -1) => { const to = files[place + by]; if (to) onMove(to.at); };
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if (files.length < 2 || (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight')) return;
      e.preventDefault();
      go(e.key === 'ArrowRight' ? 1 : -1);
    };
    // Before the dialog, which keeps its keys to itself.
    window.addEventListener('keydown', on, true);
    return () => window.removeEventListener('keydown', on, true);
  });
  const rest = app ? `The rest is in the file: open it in ${app.name} to read on.` : 'The rest is in the file: save it to read on.';
  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }} title={f.name} className="mail-file-look" initialFocus={main} actions={<>
      {files.length > 1 && <span className="mail-file-look-move">
        <IconButton label="Previous attachment" disabled={place === 0} icon={<Arrow d="M12 5l-5 5 5 5" />} onClick={() => go(-1)} />
        <span>{place + 1} of {files.length}</span>
        <IconButton label="Next attachment" disabled={place === files.length - 1} icon={<Arrow d="M8 5l5 5-5 5" />} onClick={() => go(1)} />
      </span>}
      <Button onClick={onClose}>Close</Button>
      <Button {...(app ? {} : { kind: 'primary' as const, ref: main })} onClick={onSave}>Save to Downloads</Button>
      {app && <Button kind="primary" ref={main} onClick={onOpen}>Open in {app.name}</Button>}
    </>}>
      <div className="mail-file-look-body" tabIndex={0} role="region" aria-label={f.name}>
        {look?.kind === 'table' ? <>
          <table className="mail-file-look-table"><tbody>{look.rows.map((r, y) => <tr key={y}>{r.map((c, x) => <td key={x} data-number={isNumeric(c) || undefined}>{c}</td>)}</tr>)}</tbody></table>
          {look.cut && <p className="files-peek-none">{rest}</p>}
        </> : <PeekBody peek={look} name={f.name} rest={rest} />}
      </div>
    </Dialog>
  );
}
