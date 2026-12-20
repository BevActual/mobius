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
});
