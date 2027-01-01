import type { PreferencesSettings } from '@mobius/shared';
import { useForesightModels, usualOf } from '../apps/home/foresight-models';
import { Button } from '../ui';
import { Row } from './primitives';

/** Foresight among the smaller jobs (Settings, Models): which model it uses, and the way to its page, where that is chosen. */
export function ForesightUses({ path, highlight, preferences, onOpen }: { path: string; highlight: boolean; preferences: PreferencesSettings; onOpen?: () => void }) {
  const models = useForesightModels(preferences), on = preferences.foresight === 'on';
  const uses = models && (models.chosen(preferences) ?? usualOf(models.choices));
  return (
    <Row path={path} title="Foresight" description={!on ? 'Off. It reads what comes in and has things ready for you.' : !models ? 'Loading its model…' : uses ? `${uses.label}.` : 'No model yet.'} highlight={highlight}>
      {onOpen && <Button onClick={onOpen} aria-label="Open Foresight’s settings">{on ? 'Change' : 'Open'}</Button>}
    </Row>
  );
}
