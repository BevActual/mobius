import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { LiveBarFace, LiveMarkFace } from './LiveBar';
import type { LiveBarView } from '@mobius/shared';

const view: LiveBarView = { state: 'Working', step: 'Typing in Notepad', mode: 'working', voice: 0, line: null, countdown: null, canTakeOver: true, canHandBack: false, canStop: true };

describe('the Live bar’s mark, in each place it shows', () => {
  it('opens the conversation in Mobius by default, and says what it does elsewhere', () => {
    expect(renderToStaticMarkup(<LiveBarFace view={view} act={() => undefined} />)).toContain('aria-label="Show the conversation"');
    expect(renderToStaticMarkup(<LiveBarFace view={view} act={() => undefined} mark={{ action: 'open', title: 'Back to the Live bar' }} />)).toContain('aria-label="Back to the Live bar"');
  });

  it('at rest, offers the conversation', () => {
    expect(renderToStaticMarkup(<LiveMarkFace view={{ ...view, rest: true }} act={() => undefined} />)).toContain('Open the conversation');
  });

  it('at rest, says and shows whether it hears you', () => {
    const rest = (muted: boolean) => renderToStaticMarkup(<LiveMarkFace view={{ ...view, rest: true, muted }} act={() => undefined} />);
    expect(rest(false)).toContain('aria-label="Mobius Live is listening. Open the conversation"');
    expect(rest(true)).toContain('aria-label="Mobius Live is muted. Open the conversation"');
    expect(rest(true)).toContain('M4 4l12 12');
    expect(rest(false)).not.toContain('M4 4l12 12');
  });
});

describe('the Live bar asking for an OK', () => {
  const ask = { id: 7, kind: 'approval' as const, text: 'Send the email “Dinner” to Priya?', go: 'Send', refuse: 'Don’t send', canAlways: true, note: 'Sending can’t be undone.', preview: 'See you at 8' };
  const asking = renderToStaticMarkup(<LiveBarFace view={{ ...view, state: 'Needs you', mode: 'waiting', ask }} act={() => undefined} />);

  it('keeps what it will send, why it asks and Stop in view, with both answers', () => {
    for (const shown of ['Send the email “Dinner” to Priya?', 'See you at 8', 'Sending can’t be undone.', 'aria-label="Stop Mobius"', '>Don’t send<', '>Send<']) expect(asking).toContain(shown);
  });

  it('keeps Always allow a press away, under More', () => {
    expect(asking).toContain('aria-label="More"');
    expect(asking).not.toContain('Always allow<');
  });
});

describe('the Live bar’s buttons', () => {
  it('always has Take over and Stop while Mobius works', () => {
    const working = renderToStaticMarkup(<LiveBarFace view={view} act={() => undefined} />);
    for (const button of ['Take over', 'Stop Mobius', 'Mute Mobius Live', 'End Mobius Live']) expect(working).toContain(button);
  });
});
