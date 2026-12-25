import type { ReviewTurn } from '../../review/review-view';

/** A turn of Mobius's that changed files in one Code project, with those files as paths inside the project. */
export interface ProjectTurn { conversation: string; title: string; start: string; when: number; ask: string; paths: string[] }

/** The turns, newest first, that changed something in `project`, each with only its files there. */
export function projectTurns(turns: readonly ReviewTurn[], project: string): ProjectTurn[] {
  const at = `code/${project}/`;
  return turns
    .map((t) => ({ conversation: t.conversation, title: t.title, start: t.start, when: t.when, ask: t.ask, paths: [...new Set(t.files.filter((f) => f.startsWith(at)).map((f) => f.slice(at.length)))].filter(Boolean) }))
    .filter((t) => t.paths.length > 0)
    .sort((a, b) => b.when - a.when);
}

/**
 * Going back to before one turn: every file that turn or a later one changed, each with the earliest of those turns
 * that changed it, whose "before" is what the file goes back to.
 */
export function goBackPlan(turns: readonly ProjectTurn[], from: ProjectTurn): { path: string; conversation: string; start: string }[] {
  const plan = new Map<string, { path: string; conversation: string; start: string; when: number }>();
  for (const t of turns) {
    if (t.when < from.when) continue;
    for (const path of t.paths) {
      const was = plan.get(path);
      if (!was || t.when < was.when) plan.set(path, { path, conversation: t.conversation, start: t.start, when: t.when });
    }
  }
  return [...plan.values()].sort((a, b) => a.path.localeCompare(b.path)).map(({ path, conversation, start }) => ({ path, conversation, start }));
}
