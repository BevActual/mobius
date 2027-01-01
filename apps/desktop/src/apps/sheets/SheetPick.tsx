import { useState } from 'react';
import { Button, Dialog } from '../../ui';
import { choicesFrom, MAX_CHOICES } from './sheets-styles';

/**
 * Dropdown, as Google Sheets' dropdown chips and Excel's list validation: the choices the chosen cells are picked
 * from, one a line, begun with what is in the cells already. Remove takes the dropdown away and leaves the values.
 */
export function SheetPickDialog({ range, start, has, onSave, onClose }: {
  /** The chosen cells, as A2:A9. */
  range: string;
  /** The choices to begin with. */
  start: readonly string[];
  /** Whether the cells have a dropdown already, so Remove is offered. */
  has: boolean;
  onSave: (choices: string[] | null) => void;
  onClose: () => void;
}) {
  const [text, setText] = useState(start.join('\n'));
  const choices = choicesFrom(text);
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }} title="Dropdown" className="sheet-pick-dialog"
      description={`${range} is picked from a list. Write one choice a line, up to ${MAX_CHOICES}.`}
      actions={<>
        {has && <Button kind="quiet" onClick={() => onSave(null)}>Remove dropdown</Button>}
        <Button onClick={onClose}>Cancel</Button>
        <Button kind="primary" disabled={!choices.length} onClick={() => onSave(choices)}>Done</Button>
      </>}>
      <textarea className="sheet-pick-choices" aria-label="Choices, one a line" value={text} spellCheck={false} rows={8} placeholder={'To do\nDoing\nDone'} onChange={(e) => setText(e.target.value.slice(0, 10_000))} />
      <p className="sheet-pick-note">{choices.length === 1 ? '1 choice' : `${choices.length} choices`}. A value typed in that is not on the list shows with a dashed edge.</p>
    </Dialog>
  );
}
