import { Button, Dialog, KeyCaps } from '../ui';
import type { SheetGroup } from './shortcut-sheet';

/** The "?" sheet: the open app's shortcuts in columns, read from its menus, with a way on to change them. */
export function ShortcutSheet({ open, app, groups, onClose, onChange }: { open: boolean; app: string; groups: SheetGroup[]; onClose: () => void; onChange: () => void }) {
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => { if (!next) onClose(); }}
      title={`Shortcuts in ${app}`}
      description="Press ? anywhere outside a text field to see these again."
      className="shortcut-sheet"
      wide
      actions={<><Button onClick={onChange}>Change shortcuts…</Button><Button kind="primary" onClick={onClose}>Done</Button></>}
    >
      <div className="shortcut-sheet-groups">
        {groups.map((group) => (
          <section key={group.title} className="shortcut-sheet-group" aria-label={group.title}>
            <h3>{group.title}</h3>
            <dl>
              {group.rows.map((row) => (
                <div key={row.keys} className="shortcut-sheet-row">
                  <dt>{row.label}</dt>
                  <dd><KeyCaps keys={row.keys} /></dd>
                </div>
              ))}
            </dl>
          </section>
        ))}
      </div>
    </Dialog>
  );
}
