import { useState, type ReactNode } from 'react';
import type { FilmPart, FilmPlan } from '@mobius/shared';
import { changeTarget } from '../../common/work/actions';
import { goOn, leaveOut, makeFilm, putBack, stopFilm } from './film-maker';
import { isShown, kept, lengthOf, paidParts, priceWords, quoteOf, rowsOf, totalOf, unfinished, willMake, type FilmMeans, type FilmRow } from './film-plan';
import type { HubTarget } from '../../common/work/search-hub';
import { useFilm, useFilmMeans } from './useFilm';
import { nearestSeconds, shotsCost } from './video-shots';
import { useCover } from '../../common/library/work-cover';
import { Button } from '../../ui';
import './film-plan.css';

const fileTitle = (path: string) => path.split('/').pop()!.replace(/\.[^.]+$/, '');
const APP_OF: Partial<Record<FilmPart['kind'], string>> = { scene: '3D', animation: 'Motion', picture: 'Photo', song: 'Music' };
/** Where a part is looked at or changed. */
function targetOf(p: FilmPart, project: string): HubTarget | null {
  const inside = p.file?.slice(p.file.indexOf('/') + 1) ?? '';
  if (p.kind === 'scene') return { app: 'scene', path: inside, title: fileTitle(inside) };
  if (p.kind === 'picture') return { app: 'photo', path: inside };
  if (p.kind === 'animation') return changeTarget(p.file ?? '');
  if (p.kind === 'song') return p.song ? { app: 'studio', path: p.song, title: fileTitle(p.song) } : null;
  return p.clip || p.kind === 'title' ? { app: 'video', project } : null;
}

/** A shown part's small picture: the footage, the picture or the scene itself, a title card's color, or a dashed place for one still to be made. */
function PartPicture({ part, project, stamp }: { part: FilmPart; project: string; stamp: number }) {
  const clip = part.clip ? `video/${project}/${part.clip}` : null;
  if (clip) return <Covered kind="video" path={clip} stamp={stamp} />;
  if (part.kind === 'picture') return <Covered kind="picture" path={part.file!} stamp={stamp} />;
  if (part.kind === 'scene') return <Covered kind="scene" path={part.file!.slice(part.file!.indexOf('/') + 1)} stamp={stamp} />;
  if (part.kind === 'title') return <span className="film-picture" style={{ background: part.color }} aria-hidden="true"><b>{part.title ?? part.name}</b></span>;
  return <span className="film-picture" data-empty aria-hidden="true" />;
}
function Covered({ kind, path, stamp }: { kind: 'video' | 'picture' | 'scene'; path: string; stamp: number }) {
  const { ref, url } = useCover(kind, path, stamp);
  return <span ref={ref} className="film-picture" aria-hidden="true">{url && <img src={url} alt="" draggable={false} />}</span>;
}

const STATES = { waiting: 'Waiting', making: 'Making…', made: 'Made', failed: 'Not made' } as const;
/** How a row stands while the film is made. */
function stateOf(row: FilmRow): keyof typeof STATES | null {
  const live = row.parts.filter((p) => !p.out), states = live.map((p) => p.state);
  if (!states.length || states.some((s) => !s)) return null;
  return states.includes('making') ? 'making' : states.includes('failed') ? 'failed' : states.includes('waiting') ? 'waiting' : 'made';
}

/**
 * The film Mobius planned, in the chat: each part with how it is made and what it costs. Nothing is made or spent until
 * Make it is pressed. Then the same card says how each part goes.
 */
export function FilmPlanCard({ project, onOpenItem }: { project: string; onOpenItem?: ((target: HubTarget) => void) | undefined }) {
  const film = useFilm(project), { plan, making } = film;
  const { means, models, choose } = useFilmMeans(plan !== null);
  const [open, setOpen] = useState<string | null>(null);
  const [problem, setProblem] = useState('');
  if (!plan || !means) return null;
  const set = plan.state === 'plan' && !making;
  const total = totalOf(plan, means), paid = paidParts(plan, means), rows = rowsOf(plan, means), left = unfinished(plan);
  const skipped = plan.parts.filter((p) => p.out && (quoteOf(p, means).cost ?? 0) > 0);
  const run = (job: Promise<unknown>) => { setProblem(''); void job.catch((e: Error) => setProblem(e.message)).finally(() => void film.load()); };
  const without = (ids: string[], out: boolean) => film.save({ ...plan, parts: plan.parts.map((p) => (ids.includes(p.id) ? { ...p, out } : p)) });
  const outNow = (p: FilmPart) => p.out || (set && Boolean(quoteOf(p, means).cannot));
  const spent = plan.parts.reduce((n, p) => n + (p.state === 'made' ? p.cost ?? 0 : 0), 0);
  return (
    <section className="film-plan" aria-label={`The film planned for ${project}`} data-state={making ? 'making' : plan.state}>
      {plan.says && <p className="film-says">{plan.says}</p>}
      <ul className="film-rows">
        {rows.map((row) => {
          const first = row.parts[0]!, all = row.parts.every(outNow), quotes = row.parts.filter((p) => !outNow(p)).map((p) => quoteOf(p, means));
          const cost = quotes.some((q) => q.cost === null) ? null : quotes.reduce((n, q) => n + (q.cost ?? 0), 0);
          const cannot = quoteOf(first, means).cannot, state = plan.state === 'plan' ? null : stateOf(row), wrong = row.parts.find((p) => p.message)?.message;
          return (
            <li key={row.key} data-out={all || undefined} data-row-state={state ?? undefined}>
              <button type="button" className="film-row" aria-expanded={open === row.key} disabled={plan.state === 'left'} onClick={() => setOpen(open === row.key ? null : row.key)}>
                {isShown(first) && <PartPicture part={first} project={project} stamp={plan.at} />}
                <span className="film-row-words"><b>{row.name}</b><span>{all && cannot && set ? cannot : wrong ?? row.how}</span></span>
                <span className="film-price">{state ? STATES[state] : all ? (cannot && set ? 'Can’t be made' : 'Left out') : priceWords(cost)}</span>
              </button>
              {open === row.key && (
                <div className="film-row-more">
                  {row.parts.map((p) => <PartChoices key={p.id} part={p} alone={row.parts.length === 1} means={means} set={set} models={models} project={project}
                    onModel={(key) => void choose(key)} onChange={(to) => film.change(p.id, to)} onOpenItem={onOpenItem}
                    more={!making && p.state === 'failed' && !p.out ? <>
                      <Button onClick={() => run(goOn(project, plan, means, p.id))}>Try again</Button>
                      <Button kind="quiet" onClick={() => run(leaveOut(project, plan, [p.id]))}>Leave it out</Button>
                    </> : null} />)}
                </div>
              )}
            </li>
          );
        })}
      </ul>
      {set ? <>
        <p className="film-total"><b>About</b><b>{total.cost > 0 ? priceWords(total.cost) : total.more ? priceWords(null) : 'Free'}</b></p>
        <p className="film-note">{total.cost > 0 && total.more ? 'What is read goes on your voice plan as well. ' : ''}Nothing has been made or spent yet. Press a part to change it, open it or leave it out.</p>
        <div className="film-go">
          {paid.length > 0 ? <Button onClick={() => without(paid.map((p) => p.id), true)}>{paid.length === 1 && paid[0]!.kind === 'new' ? 'Skip the new shot' : 'Only the free ones'}</Button>
            : skipped.length > 0 ? <Button onClick={() => without(skipped.map((p) => p.id), false)}>Put the paid ones back</Button> : <span />}
          <Button kind="primary" disabled={!willMake(plan, means).some(isShown)} onClick={() => run(makeFilm(project, plan, means))}>Make it</Button>
        </div>
      </> : making ? (
        <div className="film-go">
          <p className="film-note" role="status">{progressWords(plan)}</p>
          <Button onClick={() => stopFilm(project)}>Stop</Button>
        </div>
      ) : plan.state === 'left' ? <p className="film-note">This plan was put away.</p> : <>
        <p className="film-note" role="status">{doneWords(plan, left.length, spent)}</p>
        <div className="film-go">
          {plan.before ? <Button onClick={() => run(putBack(project, plan))}>Put the old film back</Button> : <span />}
          {left.length > 0 ? <Button kind="primary" onClick={() => run(goOn(project, plan, means))}>{plan.state === 'making' ? 'Go on' : 'Try again'}</Button>
            : onOpenItem && <Button kind="primary" onClick={() => onOpenItem({ app: 'video', project })}>Open it</Button>}
        </div>
      </>}
      {problem && <p className="field-error" role="alert">{problem}</p>}
    </section>
  );
}

const count = (plan: FilmPlan) => { const all = kept(plan).filter((p) => p.state); return { all: all.length, made: all.filter((p) => p.state === 'made').length }; };
export const progressWords = (plan: FilmPlan): string => { const n = count(plan); return `Making the film: ${n.made} of ${n.all} parts are in it.`; };
function doneWords(plan: FilmPlan, left: number, spent: number): string {
  const cost = spent > 0 ? ` It cost ${priceWords(spent)}.` : '';
  if (left === 0) return `The film is made.${cost}`;
  const which = left === 1 ? 'One part is' : `${left} parts are`;
  return `${plan.state === 'making' ? `Mobius was closed while it was being made. ${which} still to make.` : `${which} not made. The rest is in the film.`}${cost}`;
}

/** One part, opened: its words, another way to make it, its app, and in or out. */
function PartChoices({ part: p, alone, means, set, models, project, more, onChange, onModel, onOpenItem }: {
  part: FilmPart; alone: boolean; means: FilmMeans; set: boolean; models: ReturnType<typeof useFilmMeans>['models']; project: string; more: ReactNode;
  onChange: (to: Partial<FilmPart>) => void; onModel: (key: string) => void; onOpenItem?: ((target: HubTarget) => void) | undefined;
}) {
  const target = targetOf(p, project), long = `${Math.round(lengthOf(p) * 10) / 10} s`;
  const words = p.kind === 'line' ? `“${p.text}”` : p.kind === 'footage' ? `${p.name}: ${p.clip}, ${long}` : p.lyrics ?? p.words ?? (p.kind === 'title' ? p.title : '') ?? '';
  return (
    <div className="film-part" data-out={p.out || undefined}>
      {words && <p>{words}</p>}
      {!alone && p.message && <p className="film-wrong">{p.message}</p>}
      {set && p.kind === 'scene' && p.words && (
        <div className="film-ways" role="radiogroup" aria-label={`How ${p.name} is made`}>
          <Way on={!p.real} name="As it is in 3D" price="Free" onPick={() => onChange({ real: false })} />
          <Way on={p.real === true} name="Made real" price={(() => { const q = quoteOf({ ...p, real: true }, means); return q.cannot ? 'Can’t be made' : priceWords(q.cost); })()} onPick={() => onChange({ real: true })} />
        </div>
      )}
      {set && p.kind === 'new' && models.length > 1 && (
        <div className="film-ways" role="radiogroup" aria-label={`What makes ${p.name}`}>
          {models.map((m) => <Way key={`${m.gateway}|${m.model}`} on={means.model?.gateway === m.gateway && means.model.model === m.model} name={m.label} price={priceWords(shotsCost(m, nearestSeconds(m, lengthOf(p)), false, 1))} onPick={() => onModel(`${m.gateway}|${m.model}`)} />)}
        </div>
      )}
      <div className="film-part-do">
        {more}
        {onOpenItem && target && <Button kind="quiet" onClick={() => onOpenItem(target)}>{`Open in ${APP_OF[p.kind] ?? 'Video'}`}</Button>}
        {set && <Button kind="quiet" aria-label={`${p.out ? 'Put back' : 'Leave out'} ${p.name}`} onClick={() => onChange({ out: !p.out })}>{p.out ? 'Put it back' : 'Leave it out'}</Button>}
      </div>
    </div>
  );
}
const Way = ({ on, name, price, onPick }: { on: boolean; name: string; price: string; onPick: () => void }) => (
  <button type="button" role="radio" aria-checked={on} className="film-way" onClick={onPick}><span>{name}</span><span>{price}</span></button>
);

/** The plan over Video's timeline: its shots, song, words and sounds where they will be, dashed until they are made. */
export function FilmStrip({ plan, pxPerSec, frame }: { plan: FilmPlan; pxPerSec: number; frame: (clip: string, t: number) => string | undefined }) {
  let at = 0;
  const parts = kept(plan), shown = parts.filter(isShown).map((p) => { const from = at; at += lengthOf(p); return { p, from }; }), whole = at;
  const lanes = [parts.filter((p) => p.kind === 'song'), parts.filter((p) => p.kind === 'line'), parts.filter((p) => p.kind === 'sound')].filter((l) => l.length > 0);
  const block = (p: FilmPart, from: number, long: number, name: string) => (
    <li key={p.id} data-kind={p.kind} title={name} style={{ left: from * pxPerSec, width: Math.max(12, long * pxPerSec - 3), ...(p.kind === 'title' ? { background: p.color, color: '#fff' } : {}) }}>
      {p.kind === 'footage' && Array.from({ length: Math.max(1, Math.ceil((long * pxPerSec) / 71)) }, (_, i) => frame(p.clip!, Math.round(((p.in ?? 0) + Math.min(long, (i * 71) / pxPerSec)) * 4) / 4)).map((src, i) => src && <img key={i} src={src} alt="" draggable={false} style={{ left: i * 71 }} />)}
      <span>{name}</span></li>
  );
  return (
    <div className="film-strip" role="group" aria-label="The planned film">
      <ul className="film-lane" data-shots aria-label="Planned shots">{shown.map(({ p, from }) => block(p, from, lengthOf(p), p.name))}</ul>
      {lanes.map((lane) => (
        <ul key={lane[0]!.kind} className="film-lane" aria-label={{ song: 'Planned song', line: 'Planned words', sound: 'Planned sounds' }[lane[0]!.kind as 'song']}>
          {lane.map((p) => block(p, p.kind === 'song' ? 0 : p.at ?? 0, p.kind === 'song' ? whole : p.kind === 'line' ? Math.max(1.5, (p.text ?? '').length / 15) : p.seconds ?? 3, p.kind === 'song' ? 'Song' : p.name))}
        </ul>
      ))}
    </div>
  );
}

/** Video's line under the viewer while there is a plan or a film being made. */
export function FilmStatus({ project, film }: { project: string; film: ReturnType<typeof useFilm> }) {
  const { plan, making } = film, { means } = useFilmMeans(plan !== null);
  const [problem, setProblem] = useState('');
  if (!plan || !means) return null;
  const run = (job: Promise<unknown>) => { setProblem(''); void job.catch((e: Error) => setProblem(e.message)).finally(() => void film.load()); };
  const total = totalOf(plan, means), left = unfinished(plan).length;
  if (problem) return <span className="video-done" role="alert"><span>{problem}</span><button type="button" className="video-link" onClick={() => setProblem('')}>Done</button></span>;
  if (making) return <span className="video-done" role="status"><span>{progressWords(plan)}</span><button type="button" className="video-link" onClick={() => stopFilm(project)}>Stop</button></span>;
  if (plan.state === 'plan') return (
    <span className="video-done" role="status" aria-label="A planned film"><span>A plan. Nothing has been made or spent yet.</span>
      <button type="button" className="video-link" onClick={() => run(makeFilm(project, plan, means))}>{`Make it, ${total.cost > 0 ? `about ${priceWords(total.cost)}` : total.more ? 'on your voice plan' : 'free'}`}</button>
      <button type="button" className="video-link" onClick={() => film.save({ ...plan, state: 'left' })}>Put it away</button></span>
  );
  if (left > 0 && plan.state !== 'left') return (
    <span className="video-done" role="status"><span>{doneWords(plan, left, 0)}</span>
      <button type="button" className="video-link" onClick={() => run(goOn(project, plan, means))}>{plan.state === 'making' ? 'Go on' : 'Try again'}</button>
      <button type="button" className="video-link" onClick={() => run(leaveOut(project, plan, unfinished(plan).map((p) => p.id)))}>Leave them out</button></span>
  );
  return null;
}
/** Whether there is something of the plan for that line to say. */
export const filmSpeaks = ({ plan, making }: Pick<ReturnType<typeof useFilm>, 'plan' | 'making'>): boolean =>
  plan !== null && (making || plan.state === 'plan' || (plan.state !== 'left' && unfinished(plan).length > 0));
