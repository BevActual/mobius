import { useState } from 'react';
import { MAX_WEBSITE_RULES, websiteOf, type PreferencesSettings, type WebsiteRule, type WebsiteUse } from '@mobius/shared';
import { Button, Select } from '../ui';
import { settingPath } from './manifest';
import { Row } from './primitives';

const USES: { value: WebsiteUse; label: string }[] = [{ value: 'job', label: 'Once for each job' }, { value: 'ask', label: 'Ask every time' }];
const RULES: { value: WebsiteRule['rule']; label: string }[] = [{ value: 'ask', label: 'Ask every time' }, { value: 'look', label: 'Only look' }];

/** What holds on every website and has no choice: said beside the one that has, so the list is whole. */
function Fact({ title, children, says }: { title: string; children: string; says: string }) {
  return (
    <section className="srow" aria-label={title}>
      <div className="srow-head"><h3 className="srow-title">{title}</h3><p className="srow-desc">{children}</p></div>
      <div className="srow-body"><span className="srow-says">{says}</span></div>
    </section>
  );
}

/** Settings › What Mobius can do › On websites: what Mobius asks before it acts on a page, and the sites with a stricter rule. */
export function Websites({ highlight, preferences, onPreferences }: { highlight: string | null; preferences: PreferencesSettings; onPreferences: (change: Partial<PreferencesSettings>) => Promise<void> }) {
  const [typed, setTyped] = useState('');
  const [problem, setProblem] = useState('');
  const use = preferences.websiteUse ?? 'job';
  const rules = preferences.websiteRules ?? [];
  const add = () => {
    const site = websiteOf(typed);
    if (!site) { setProblem('Type the website’s address, such as mybank.example.'); return; }
    if (rules.some((r) => r.site === site)) { setProblem(`${site} has a rule already.`); return; }
    setTyped('');
    void onPreferences({ websiteRules: [...rules, { site, rule: 'ask' }] });
  };
  return (
    <>
      <Fact title="Look at a page" says="Yes">It reads the page you opened or asked for.</Fact>
      <Row path={settingPath('safety', 'differs', 'website-use')} title="Fill in, tick and click" description={use === 'job' ? 'Asked once for each site and job. It ends with the job.' : 'Asked at every round of steps on a page.'} highlight={highlight === 'website-use'}>
        <Select label="Fill in, tick and click" hideLabel value={use} onChange={(websiteUse) => void onPreferences({ websiteUse: websiteUse as WebsiteUse })} choices={USES} />
      </Row>
      <Fact title="Attach a file" says="Asks for each">Only the files you said yes to.</Fact>
      <Fact title="Send, pay, book, delete or agree" says="Asks every time">You see what goes, and to whom. Auto and Run everything are your own exceptions.</Fact>
      <Fact title="Passwords, codes and card numbers" says="Never">You type these. Mobius doesn’t read them or take pictures of them.</Fact>
      <h3 className="settings-group-title">Websites with their own rule</h3>
      {rules.map((r) => (
        <section key={r.site} className="srow" aria-label={r.site}>
          <div className="srow-head"><h3 className="srow-title">{r.site}</h3></div>
          <div className="srow-body">
            <Select label={`Rule for ${r.site}`} hideLabel value={r.rule} choices={RULES} onChange={(rule) => void onPreferences({ websiteRules: rules.map((x) => (x.site === r.site ? { ...x, rule: rule as WebsiteRule['rule'] } : x)) })} />
            <Button kind="quiet" aria-label={`Remove the rule for ${r.site}`} onClick={() => void onPreferences({ websiteRules: rules.filter((x) => x.site !== r.site) })}>Remove</Button>
          </div>
        </section>
      ))}
      <Row path={settingPath('safety', 'differs', 'website-rules')} title="Add a website" description="A rule covers all of that site, and is stricter than the choice above." highlight={highlight === 'website-rules'}>
        {rules.length < MAX_WEBSITE_RULES && (
          <form className="website-add" onSubmit={(e) => { e.preventDefault(); add(); }}>
            <input type="text" aria-label="Website" value={typed} placeholder="mybank.example" spellCheck={false} aria-invalid={problem ? true : undefined} onChange={(e) => { setTyped(e.target.value); setProblem(''); }} />
            <Button type="submit">Add</Button>
          </form>
        )}
        {problem && <p className="field-error" role="alert">{problem}</p>}
      </Row>
    </>
  );
}
