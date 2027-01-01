import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { publishSuggestions, useSuggestions } from './Comments';

function Count({ app }: { app: string }) { return <span>{useSuggestions(app)}</span>; }

describe('open suggestions', () => {
  it('reads the suggestions an app published, per app', () => {
    publishSuggestions('docs', 2);
    expect(renderToStaticMarkup(<Count app="docs" />)).toBe('<span>2</span>');
    expect(renderToStaticMarkup(<Count app="notes" />)).toBe('<span>0</span>');
    publishSuggestions('docs', 0);
    expect(renderToStaticMarkup(<Count app="docs" />)).toBe('<span>0</span>');
  });
});
