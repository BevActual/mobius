/** What the tray's quit question says is still going: the conversation's name when it is one, else how many. */
export function quitWords(titles: string[], count: number): string {
  const n = Math.max(titles.length, count);
  const what = titles.length === 1 && n === 1 ? `“${titles[0]}”` : `${n} conversations`;
  return `Mobius is still working on ${what}. Quitting stops ${n === 1 ? 'it' : 'them'}; you can carry on from the conversation later.`;
}
