/**
 * Suggestions while writing a message: `@` and a few letters offers the people in the conversation, `:` and two or
 * more letters offers emoji by name, as Slack and Discord do. Pure, so it is tested without a page.
 */
export interface Completing { kind: 'person' | 'emoji'; query: string; start: number }

/** What is being completed just before the caret, if anything. */
export function completingAt(text: string, caret: number): Completing | null {
  const before = text.slice(0, caret);
  const person = /(^|[\s(])@([\p{L}\p{N}._-]{0,30})$/u.exec(before);
  if (person) return { kind: 'person', query: person[2]!, start: caret - person[2]!.length - 1 };
  const emoji = /(^|[\s(]):([a-z0-9_+-]{2,30})$/i.exec(before);
  if (emoji) return { kind: 'emoji', query: emoji[2]!.toLowerCase(), start: caret - emoji[2]!.length - 1 };
  return null;
}

/** Common emoji by the names Slack and GitHub use. */
export const EMOJI: readonly (readonly [string, string])[] = [
  ['thumbsup', '👍'], ['+1', '👍'], ['thumbsdown', '👎'], ['-1', '👎'], ['heart', '❤️'], ['smile', '😄'], ['grin', '😁'], ['joy', '😂'],
  ['laughing', '😆'], ['wink', '😉'], ['blush', '😊'], ['slightly_smiling_face', '🙂'], ['upside_down_face', '🙃'], ['thinking_face', '🤔'],
  ['neutral_face', '😐'], ['sweat_smile', '😅'], ['cry', '😢'], ['sob', '😭'], ['scream', '😱'], ['rage', '😡'], ['sunglasses', '😎'],
  ['heart_eyes', '😍'], ['star_struck', '🤩'], ['partying_face', '🥳'], ['eyes', '👀'], ['wave', '👋'], ['clap', '👏'], ['raised_hands', '🙌'],
  ['pray', '🙏'], ['muscle', '💪'], ['ok_hand', '👌'], ['point_up', '☝️'], ['point_right', '👉'], ['tada', '🎉'], ['fire', '🔥'], ['100', '💯'],
  ['rocket', '🚀'], ['sparkles', '✨'], ['star', '⭐'], ['zap', '⚡'], ['bulb', '💡'], ['memo', '📝'], ['calendar', '📅'], ['link', '🔗'],
  ['lock', '🔒'], ['bug', '🐛'], ['coffee', '☕'], ['pizza', '🍕'], ['beers', '🍻'], ['white_check_mark', '✅'], ['heavy_check_mark', '✔️'],
  ['x', '❌'], ['warning', '⚠️'], ['question', '❓'], ['exclamation', '❗'], ['hourglass', '⌛'], ['clock', '🕐'], ['money', '💰'],
  ['chart', '📈'], ['package', '📦'], ['hammer', '🔨'], ['wrench', '🔧'], ['gear', '⚙️'], ['mag', '🔍'], ['pushpin', '📌'], ['email', '📧'],
  ['phone', '📱'], ['computer', '💻'], ['sun', '☀️'], ['rainbow', '🌈'], ['snowflake', '❄️'], ['seedling', '🌱'], ['dog', '🐶'], ['cat', '🐱'],
  ['skull', '💀'], ['ghost', '👻'], ['robot', '🤖'], ['party', '🎉'], ['shrug', '🤷'], ['facepalm', '🤦'], ['handshake', '🤝'], ['salute', '🫡'],
];

/** Emoji whose name starts with the query come first, then those that hold it; at most `most`. */
export function emojiFor(query: string, most = 8): { name: string; emoji: string }[] {
  const q = query.toLowerCase();
  const seen = new Set<string>();
  const out: { name: string; emoji: string }[] = [];
  for (const pass of [(n: string) => n.startsWith(q), (n: string) => !n.startsWith(q) && n.includes(q)]) {
    for (const [name, emoji] of EMOJI) {
      if (out.length >= most) return out;
      if (pass(name) && !seen.has(emoji)) { seen.add(emoji); out.push({ name, emoji }); }
    }
  }
  return out;
}

/** People whose name (or a word of it) starts with the query, most recent writers first; at most `most`. */
export function peopleFor(query: string, people: readonly string[], most = 8): string[] {
  const q = query.toLowerCase();
  return people.filter((p) => !q || p.toLowerCase().split(/[\s._-]+/).some((w) => w.startsWith(q)) || p.toLowerCase().startsWith(q)).slice(0, most);
}

/** The text with the completion put in place of what was typed, and where the caret goes after it. */
export function complete(text: string, at: Completing, caret: number, put: string): { text: string; caret: number } {
  const inserted = `${put} `;
  return { text: text.slice(0, at.start) + inserted + text.slice(caret).replace(/^ /, ''), caret: at.start + inserted.length };
}
