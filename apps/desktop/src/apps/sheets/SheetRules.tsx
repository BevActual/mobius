import { useState } from 'react';
import type { RuleChange, RuleTone, RuleWhen, SheetRule } from '@mobius/shared';
import { Button, Dialog, Select, TextField } from '../../ui';
import { RULE_KINDS, RULE_TONES, ruleText, toneColour } from './sheets-rules';
import { whenIn } from '../../common/library/sheet-when';

/** What cells can be more or less than: a number, a day or a time. */
const amount = (v: string) => Number.isFinite(Number(v)) || whenIn(v.trim()) !== null;

/** A row of colour choices, as radio buttons. */
function Tones({ label, value, onChange, none }: { label: string; value: RuleTone | null; onChange: (t: RuleTone | null) => void; none?: string }) {
  return (
    <div className="sheet-rule-field">
      <span className="ui-field-label">{label}</span>
      <div className="sheet-rule-tones" role="radiogroup" aria-label={label}>
        {none && <button type="button" role="radio" className="sheet-rule-tone" data-none aria-checked={value === null} aria-label={none} title={none} onClick={() => onChange(null)} />}
        {RULE_TONES.map((t) => (
          <button key={t.id} type="button" role="radio" className="sheet-rule-tone" aria-checked={value === t.id} aria-label={t.name} title={t.name}
            style={{ background: toneColour(t.id) }} onClick={() => onChange(t.id)} />
        ))}
      </div>
    </div>
  );
}

/**
 * Conditional formatting, as Excel's Rules Manager and Google Sheets' sidebar: the sheet's rules listed in the order
 * they win, each with Remove, and a form to add one for the chosen cells (greater than, between, text contains, empty,
 * a colour scale…) in a fill and text colour.
 */
export function SheetRulesDialog({ rules, range, onChange, onClose }: {
  rules: readonly SheetRule[];
  /** The chosen cells, the new rule's range to begin with. */
  range: string;
  onChange: (changes: RuleChange[]) => Promise<boolean>;
  onClose: () => void;
}) {
  const [where, setWhere] = useState(range);
  const [when, setWhen] = useState<RuleWhen>('gt');
  const [value, setValue] = useState('');
  const [value2, setValue2] = useState('');
  const [fill, setFill] = useState<RuleTone>('red');
  const [ink, setInk] = useState<RuleTone | null>(null);
  const kind = RULE_KINDS.find((k) => k.id === when)!;
  const numeric = when === 'gt' || when === 'lt' || when === 'between';
  const ready = where.trim() !== '' && (kind.values === 0 || value.trim() !== '') && (kind.values < 2 || value2.trim() !== '')
    && (!numeric || (amount(value) && (when !== 'between' || amount(value2))));
  const add = async () => {
    if (!ready) return;
    const ok = await onChange([{ range: where.trim(), when, ...(kind.values > 0 ? { value: value.trim() } : {}), ...(kind.values > 1 ? { value2: value2.trim() } : {}), fill, ...(ink && when !== 'scale' ? { ink } : {}) }]);
    if (ok) { setValue(''); setValue2(''); }
  };
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }} title="Conditional formatting" className="sheet-rules-dialog" wide
      description="Color cells by what they hold. The first rule that fits a cell paints it."
      actions={<Button kind="primary" onClick={onClose}>Done</Button>}>
      {rules.length > 0 ? (
        <ul className="sheet-rules-list" aria-label="Rules on this sheet">
          {rules.map((r) => (
            <li key={r.id} className="sheet-rule-row">
              <span className="sheet-rule-sample" aria-hidden="true" style={r.when === 'scale'
                ? { background: `linear-gradient(90deg, color-mix(in srgb, ${toneColour(r.fill)} 8%, transparent), color-mix(in srgb, ${toneColour(r.fill)} 58%, transparent))` }
                : { background: `color-mix(in srgb, ${toneColour(r.fill)} 24%, transparent)`, ...(r.ink ? { color: toneColour(r.ink) } : {}) }}>Aa</span>
              <span className="sheet-rule-text">{ruleText(r)}</span>
              <Button kind="quiet" onClick={() => void onChange([{ id: r.id, remove: true }])} aria-label={`Remove ${ruleText(r)}`}>Remove</Button>
            </li>
          ))}
        </ul>
      ) : <p className="note-empty">No rules on this sheet yet.</p>}
      <form className="sheet-rule-form" aria-label="New rule" onSubmit={(e) => { e.preventDefault(); void add(); }}>
        <TextField label="Cells" value={where} onChange={setWhere} spellCheck={false} />
        <Select label="Color cells when" value={when} onChange={setWhen} choices={RULE_KINDS.map((k) => ({ value: k.id, label: k.name }))} />
        {kind.values > 0 && <TextField label={kind.values === 2 ? 'From' : 'Value'} value={value} onChange={setValue} />}
        {kind.values > 1 && <TextField label="To" value={value2} onChange={setValue2} />}
        <Tones label={when === 'scale' ? 'Scale color' : 'Fill'} value={fill} onChange={(t) => setFill(t ?? 'red')} />
        {when !== 'scale' && <Tones label="Text color" value={ink} onChange={setInk} none="Unchanged" />}
        <div className="sheet-rule-add"><Button type="submit" disabled={!ready}>Add rule</Button></div>
      </form>
    </Dialog>
  );
}
