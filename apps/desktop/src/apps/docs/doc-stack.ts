/**
 * Where cards in a margin go so each is as near as it can be to what it is about without covering another. The one
 * being read (`first`) gets its own place; those above it move up and those below it move down.
 */
export function stackCards(cards: readonly { want: number; height: number; first?: boolean }[], gap: number): number[] {
  const order = cards.map((_, i) => i).filter((i) => cards[i]!.height > 0).sort((a, b) => cards[a]!.want - cards[b]!.want || a - b);
  const at = cards.map((c) => c.want);
  const lead = Math.max(0, order.findIndex((i) => cards[i]!.first));
  for (let k = lead + 1; k < order.length; k++) {
    const before = order[k - 1]!;
    at[order[k]!] = Math.max(cards[order[k]!]!.want, at[before]! + cards[before]!.height + gap);
  }
  for (let k = lead - 1; k >= 0; k--) {
    const me = order[k]!;
    at[me] = Math.min(cards[me]!.want, at[order[k + 1]!]! - gap - cards[me]!.height);
  }
  // Nothing above the page's top: what does not fit there goes down again, in order.
  let floor = 0;
  for (const i of order) { at[i] = Math.max(at[i]!, floor); floor = at[i]! + cards[i]!.height + gap; }
  return at;
}
