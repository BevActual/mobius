import { useEffect, useState } from 'react';
import { appName, type AppId } from '../../apps';
import { APP_ICONS, OWN_ICONS } from '../../common/basics/Rail';
import { MobiusMark } from '../../common/basics/MobiusMark';
import { Look } from '../../common/library/FileLook';
import { plainLines, withoutMarks } from '../../common/pages/markdown';
import { answerOf } from '../../mobius/background';
import type { DeskThing } from './desk-view';

/** An app's own tile, and Mobius's mark for a chat. */
export function DeskIcon({ app, size = 20 }: { app: string; size?: number }) {
  if (app === 'agent') return <MobiusMark size={size} className="dk-mark" />;
  return <svg viewBox="0 0 20 20" aria-hidden="true" className="dk-icon" data-app={app} style={{ width: size, height: size, padding: size * 0.18 }}>{APP_ICONS[app as AppId] ?? OWN_ICONS[app as keyof typeof OWN_ICONS]}</svg>;
}

/** A file's picture, drawn again when the file changes, from a card's button on this page too. */
function LiveLook({ path, part }: { path: string; part: string | undefined }) {
  const [changed, setChanged] = useState(0);
  useEffect(() => {
    const [top, ...rest] = path.split('/'), inside = rest.join('/');
    if (top === 'sheets') return window.mobius.sheets?.onChanged((c) => { if (!c.workbook || c.workbook === rest[0]) setChanged(Date.now()); });
    if (top === 'docs' || top === 'notes' || top === 'slides') return window.mobius[top]?.onChanged((c) => { if (!c.path || c.path === inside) setChanged(Date.now()); });
    return undefined;
  }, [path]);
  return <Look path={path} part={part} {...(changed ? { modified: changed } : {})} />;
}

/** The last thing Mobius said in a chat, as plain words. */
function LastWords({ id, title, moved }: { id: string; title: string; moved: number }) {
  const [said, setSaid] = useState('');
  useEffect(() => { let live = true; void answerOf(id).then((t) => { if (live) setSaid(t ? plainLines(withoutMarks(t)) : ''); }); return () => { live = false; }; }, [id, moved]);
  return <span className="dk-words"><b>{title}</b>{said && <span>{said.slice(0, 260)}</span>}</span>;
}

/** The site an address is on, or nothing. */
export const hostOf = (url: string): string => { try { return new URL(url).host.replace(/^www\./, ''); } catch { return ''; } };

/** What is inside a thing, on its card: the page, the picture, the last answer, or its app's icon. */
export function DeskLook({ thing, moved = 0, icon, part }: { thing: DeskThing; /** Shown from here, not from its start (where-stopped.ts). */ part?: string | undefined; /** When its chat last moved. */ moved?: number; /** A page's own icon. */ icon?: string | undefined  }) {
  if (thing.conversation) return <LastWords id={thing.conversation} title={thing.label} moved={moved} />;
  if (thing.writing !== undefined) return <span className="dk-words"><b>{thing.label}</b><span>{thing.writing || 'Nothing written yet'}</span></span>;
  if (thing.path) return <LiveLook path={thing.path} part={part} />;
  if (thing.app === 'browser') {
    const host = hostOf(thing.url ?? '');
    return <span className="dk-web">{icon ? <img src={icon} alt="" /> : <DeskIcon app="browser" size={40} />}{host && <span>{host}</span>}</span>;
  }
  return <span className="dk-web"><DeskIcon app={thing.app} size={52} /></span>;
}

/** "Lisbon, in Photo"; an app opened as it stands is only its name. */
export const thingName = (t: Pick<DeskThing, 'app' | 'label' | 'space' | 'away'>): string => `${thingIn(t)}${t.space ? `, from ${t.space}` : ''}${t.away ? ', in its own window' : ''}`;
const thingIn = (t: Pick<DeskThing, 'app' | 'label'>): string => (t.app === 'agent' ? `${t.label}, a thread` : t.label === appName(t.app) || !t.label ? appName(t.app) : `${t.label}, in ${appName(t.app)}`);

/** Three dots: the rest of what can be done with a row or a card. */
export const Dots = () => <svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="5" cy="10" r="1.3" /><circle cx="10" cy="10" r="1.3" /><circle cx="15" cy="10" r="1.3" /></svg>;

/** Asks Mobius about the card it is on, which opens up into the answer. */
export const AskAbout = ({ name, onPress }: { name: string; onPress: () => void }) => <button type="button" className="dk-dots dk-ask-about" aria-label={`Ask about ${name}`} title="Ask about this" onClick={onPress}><MobiusMark size={16} /></button>;
