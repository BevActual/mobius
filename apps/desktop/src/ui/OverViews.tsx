import type { ReactNode } from 'react';

/** The ways an everyday app shows its work (Study, Cards, Progress), standing over the work itself in the new look. */
export function OverViews({ children }: { children: ReactNode }) {
  return <div className="over-views">{children}</div>;
}
