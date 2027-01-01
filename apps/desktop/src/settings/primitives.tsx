import { useRef, type ReactNode } from 'react';

/** The line icons of the jobs a model does (20×20, as the app icons). */
const JOB_ICONS = {
  talk: <path d="M4 5h12v8H9l-3 3v-3H4z" />,
  quick: <path d="M11 3 5 11h4l-1 6 6-8h-4z" />,
  voice: <path d="M10 4a2 2 0 0 1 2 2v4a2 2 0 0 1-4 0V6a2 2 0 0 1 2-2zM5.5 10a4.500 4.500 0 0 0 9 0M10 14.500V17" />,
  pictures: <path d="M4 4.500h12v11H4zM4 13l4-4 3 3 2-2 3 3" />,
  video: <path d="M4 5h12v10H4zM8.500 8v4l3-2z" />,
  hearing: <path d="M4 9v2M7 6v8M10 4v12M13 7v6M16 9v2" />,
};
export type JobIcon = keyof typeof JOB_ICONS;

/**
 * One setting: its name, what it does, and its control. The id lets search jump straight to it.
 * `tucked` leaves it off the page: for a technical setting Mobius decides well by itself, while it is as it came. Search
 * still finds it, and once shown it stays until the page is left, so choosing the usual value again doesn't take it away.
 */
export function Row({ path, title, description, children, highlight, tucked = false, job, icon }: { path: string; title: string; description?: string; children?: ReactNode; highlight?: boolean; tucked?: boolean; /** Drawn as a card with this icon: a job, and the model that does it (Settings › Models). */ job?: JobIcon; /** An app's own icon, beside its name. */ icon?: ReactNode }) {
  const seen = useRef(false);
  if (highlight || !tucked) seen.current = true;
  if (!seen.current) return null;
  return (
    <section className={job ? 'srow job-card' : icon ? 'srow with-icon' : 'srow'} data-setting={path} {...(highlight ? { 'data-highlight': 'true' } : {})} aria-labelledby={`${path}-title`}>
      <div className="srow-head">
        {job && <svg className="job-icon" viewBox="0 0 20 20" aria-hidden="true" data-job={job}>{JOB_ICONS[job]}</svg>}
        {icon}
        <h3 id={`${path}-title`} className="srow-title">{title}</h3>
        {description && <p className="srow-desc">{description}</p>}
      </div>
      {children && <div className="srow-body">{children}</div>}
    </section>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="srow-empty">{children}</p>;
}

/** Loading: grey bars the shape of the rows that are coming, never a spinner (Instrument). */
export function Placeholder({ rows = 3 }: { rows?: number }) {
  return (
    <div className="settings-placeholder" role="status" aria-busy="true">
      <span className="sr-only">Loading</span>
      {Array.from({ length: rows }, (_, i) => <span key={i} className="settings-placeholder-bar" style={{ width: `${[72, 56, 64, 48][i % 4]}%` }} />)}
    </div>
  );
}
