import { useEffect, useMemo, useState } from 'react';
import { Button, Dialog, Select, Switch } from './ui';
import { calendarPrefs, onCalendarPrefs, setCalendarPrefs, zoneChoices, zoneShort, type CalendarPrefs } from './calendar-view';
import { formatWith, weekStart as computerWeekStart } from './dates';

const DAY_NAME = (n: number) => formatWith(new Date(2026, 10, 1 + n), { weekday: 'long' }); // 1 Nov 2026 is a Sunday.

/** How Calendar lays out weeks and hours, as Apple Calendar's and Google's view settings: the first day of the week,
 *  weekends, week numbers, and a second time zone down the hours. Each change shows at once; Done closes. */
export function CalendarViewDialog({ onClose }: { onClose: () => void }) {
  const [prefs, setPrefs] = useState<CalendarPrefs>(calendarPrefs);
  useEffect(() => onCalendarPrefs(() => setPrefs(calendarPrefs())), []);
  const zones = useMemo(() => {
    const now = new Date();
    return [{ value: '', label: 'None' }, ...zoneChoices().map((z) => ({ value: z.value, label: `${z.label} (${zoneShort(z.value, now)})` }))];
  }, []);
  const first = prefs.firstDay === null ? 'auto' : String(prefs.firstDay);
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }} title="Week and time zone" className="cal-view-dialog"
      description="How weeks and hours are laid out on this computer."
      actions={<Button kind="primary" onClick={onClose}>Done</Button>}>
      <div className="cal-view-settings">
        <Select label="Week starts on" value={first} onChange={(v) => setCalendarPrefs({ firstDay: v === 'auto' ? null : (Number(v) as 0 | 1 | 6) })}
          choices={[{ value: 'auto', label: `As this computer (${DAY_NAME(computerWeekStart())})` }, { value: '0', label: DAY_NAME(0) }, { value: '1', label: DAY_NAME(1) }, { value: '6', label: DAY_NAME(6) }]} />
        <Switch label="Show weekends" detail="Off, Week and Month show Monday to Friday." checked={prefs.weekends} onChange={(on) => setCalendarPrefs({ weekends: on })} />
        <Switch label="Show week numbers" checked={prefs.weekNumbers} onChange={(on) => setCalendarPrefs({ weekNumbers: on })} />
        <Select label="Second time zone" value={prefs.zone} onChange={(zone) => setCalendarPrefs({ zone })} choices={zones} />
      </div>
    </Dialog>
  );
}
