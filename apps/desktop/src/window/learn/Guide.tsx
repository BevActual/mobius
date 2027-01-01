import { LearnPanel } from './LearnPanel';
import { LESSONS } from './learn';

/** The guide with its pages: a part of its own (lazy-apps.tsx), so its words are not read at every start. */
export function Guide(props: Omit<Parameters<typeof LearnPanel>[0], 'lessons'>) {
  return <LearnPanel lessons={LESSONS} {...props} />;
}
