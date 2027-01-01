import type { SiteAsk } from '../common/work/actions';

const line = { viewBox: '0 0 20 20', fill: 'none', stroke: 'currentColor', strokeWidth: 1.5, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true } as const;
const Clip = () => <svg {...line}><path d="m16 9.4-6 6a3.8 3.8 0 0 1-5.4-5.4l6.3-6.3a2.5 2.5 0 0 1 3.6 3.6l-6.3 6.3a1.3 1.3 0 0 1-1.8-1.8l5.6-5.6" /></svg>;

/**
 * What Mobius asks about a website (docs/design/websites.md). Once for the site and the job, with the files it may hand
 * over; and before each step there that can't be taken back: what goes, to whom, and what it agrees to. The button says
 * what the site's own button says.
 */
export function SiteCard({ ask, tool, forJob, args, first, sending, problem, onAnswer }: { ask: SiteAsk; tool: string; forJob: boolean; args: string; first: string; sending: boolean; problem: string | null; onAnswer: (yes: boolean) => void }) {
  return (
    <div className="approval site-card" role="group" aria-label={`Approval needed: ${tool}`} data-final={ask.final || undefined}>
      <p className="site-card-title">{ask.title}</p>
      {ask.final
        ? <p className="site-card-text">{ask.to ? `It goes to ${ask.to.replace(/\.$/, '')}, on ${ask.site}.` : `On ${ask.site}.`} It can’t be taken back.</p>
        : <p className="site-card-text">{forJob ? 'Mobius fills in and clicks there until this job is done. It asks again before it sends, pays, books or deletes.' : 'Mobius takes these steps there, and asks again at the next ones.'}</p>}
      {ask.files.length > 0 && (
        <div className="site-card-part">
          <p className="site-card-label" id="site-files">It may hand this site</p>
          <ul aria-labelledby="site-files">{ask.files.map((f) => <li key={f.path} title={f.path}><Clip /><span>{f.name}</span></li>)}</ul>
        </div>
      )}
      {ask.details.length > 0 && (
        <ul className="site-card-part" aria-label="What goes">{ask.details.map((d, i) => <li key={i}><span>{d.label}</span><span className="site-card-value">{d.value}</span></li>)}</ul>
      )}
      {ask.agrees && <p className="site-card-text site-card-agrees">You also agree: “{ask.agrees.replace(/^["“]|["”]$/g, '')}”</p>}
      {(first || args) && (
        <details className="approval-raw">
          <summary>{ask.final ? 'Exactly what it does' : 'Its first steps'}</summary>
          <pre className="approval-args" tabIndex={0} aria-label="What it will use">{!ask.final && first ? first : args}</pre>
        </details>
      )}
      <div className="approval-actions">
        <button type="button" className="btn approval-quiet" disabled={sending} onClick={() => onAnswer(false)}>{ask.refuse}</button>
        <button type="button" className="btn primary approval-go" disabled={sending} onClick={() => onAnswer(true)}>{ask.go}</button>
      </div>
      {problem && <p className="field-error" role="alert">{problem}</p>}
    </div>
  );
}
