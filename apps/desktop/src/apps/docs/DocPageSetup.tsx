import { Segmented, Switch } from '../../ui';
import { hasPageMarks, type Numbers, type PageSetup } from './doc-page-setup';

/** The paper, its margins and its page numbers: in the Page setup window, and at the foot of Style kept open at the side. */
export function DocPageSetup({ setup, onChange }: { setup: PageSetup; onChange: (setup: PageSetup) => void }) {
  return (
    <>
      <div className="doc-setup">
        <span className="doc-setup-name">Paper</span>
        <Segmented label="Paper" value={setup.paper} onChange={(paper) => onChange({ ...setup, paper })} choices={[{ value: 'letter', label: 'Letter' }, { value: 'a4', label: 'A4' }]} />
        <span className="doc-setup-name">Orientation</span>
        <Segmented label="Orientation" value={setup.orientation} onChange={(orientation) => onChange({ ...setup, orientation })} choices={[{ value: 'portrait', label: 'Portrait' }, { value: 'landscape', label: 'Landscape' }]} />
        <span className="doc-setup-name">Margins</span>
        <Segmented label="Margins" value={setup.margins} onChange={(margins) => onChange({ ...setup, margins })} choices={[{ value: 'narrow', label: 'Narrow' }, { value: 'normal', label: 'Normal' }, { value: 'wide', label: 'Wide' }]} />
        <span className="doc-setup-name">Page numbers</span>
        <Segmented label="Page numbers" value={setup.numbers ?? 'none'} onChange={(numbers: Numbers) => onChange({ ...setup, numbers })} choices={[{ value: 'none', label: 'None' }, { value: 'bottom', label: 'At the foot' }, { value: 'corner', label: 'Foot, right' }]} />
      </div>
      <div className="doc-setup-switches">
        <Switch label="The title at the top of each page" checked={!!setup.title} onChange={(title) => onChange({ ...setup, title })} />
        <Switch label="Not on the first page" detail="For a title page: no number or title on it." checked={!!setup.skipFirst} disabled={!hasPageMarks(setup)} onChange={(skipFirst) => onChange({ ...setup, skipFirst })} />
      </div>
    </>
  );
}
