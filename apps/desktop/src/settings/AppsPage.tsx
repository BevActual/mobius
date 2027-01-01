import { useState } from 'react';
import { APPS, appName, isInstalled, isListed, type AppInfo } from '../apps';
import { APP_ICONS } from '../common/basics/Rail';
import { appSettings, type AppOption, type NumberOption, type TextOption } from './app-settings';
import { FOLDED_INTO_APP, findSection, settingPath, type SectionId } from './manifest';
import { MailAccountsSettings } from '../apps/mail/MailAccounts';
import { CalendarAccountsSettings } from '../apps/calendar/CalendarAccounts';
import { ContactsAccountsSettings } from '../apps/contacts/ContactsAccounts';
import { MessagesAccountsSettings } from '../apps/messages/MessagesAccounts';
import { Empty, Row } from './primitives';
import { AppAccessChoice, BrowserSection, Choice, hasAppAccess, Toggle, type SectionProps } from './sections';

/** The apps that get a page: every app added, not Home and not a mode folded into another app. */
export const appsWithPages = (): AppInfo[] =>
  APPS.filter((app) => app.available && isListed(app) && isInstalled(app.id) && app.id !== 'agent').sort((a, b) => a.name.localeCompare(b.name));

export const AppIcon = ({ id, large }: { id: string; large?: boolean }) => (
  <svg className={large ? 'app-settings-icon large' : 'app-settings-icon'} viewBox="0 0 20 20" aria-hidden="true" data-app={id} style={{ background: `var(--app-${id}, var(--muted))` }}>{APP_ICONS[id]}</svg>
);
const Chevron = () => <svg className="acct-chevron" viewBox="0 0 20 20" aria-hidden="true"><path d="M8 5l5 5-5 5" /></svg>;

/** What a row in the list says under the app's name. */
function summary(app: AppInfo): string {
  const count = appSettings(app.id).options.length;
  if (count > 0) return count === 1 ? '1 option' : `${count} options`;
  if (appSettings(app.id).links?.length) return 'Accounts';
  return hasAppAccess(app.id) ? 'What Mobius may do' : 'Nothing to set yet';
}

/** A whole number, saved when the field is left or Enter is pressed; anything out of range is brought into it. */
function NumberField({ option, onSaved }: { option: NumberOption; onSaved: () => void }) {
  const [text, setText] = useState(() => String(option.get()));
  const save = () => { const n = Number(text); if (text.trim() !== '' && Number.isFinite(n)) option.set(n); setText(String(option.get())); onSaved(); };
  return (
    <span className="app-option-number">
      <input className="steps-field" type="number" aria-label={option.label} min={option.min} max={option.max} step={1} value={text}
        onChange={(event) => setText(event.target.value)} onBlur={save} onKeyDown={(event) => { if (event.key === 'Enter') save(); }} />
      {option.unit && <span className="app-option-unit">{option.unit}</span>}
    </span>
  );
}

/** A line of text, saved when the field is left or Enter is pressed. */
function TextField({ option, onSaved }: { option: TextOption; onSaved: () => void }) {
  const [text, setText] = useState(() => option.get());
  const save = () => { option.set(text); setText(option.get()); onSaved(); };
  return (
    <input className="app-option-text" type="text" aria-label={option.label} maxLength={option.maxLength} placeholder={option.placeholder} value={text} spellCheck={false}
      onChange={(event) => setText(event.target.value)} onBlur={save} onKeyDown={(event) => { if (event.key === 'Enter') save(); }} />
  );
}

function OptionRow({ app, option, highlight }: { app: string; option: AppOption; highlight: boolean }) {
  // Read from the app's store on every draw; a change here is drawn again at once.
  const [, redraw] = useState(0);
  const path = settingPath('apps', app, option.id);
  return (
    <Row path={path} title={option.label} description={option.description} highlight={highlight}>
      {option.kind === 'switch' && <Toggle label={option.label} checked={option.get()} onChange={(on) => { option.set(on); redraw((n) => n + 1); }} />}
      {option.kind === 'choice' && <Choice label={option.label} name={path} value={option.get()} options={option.choices} onChange={(id) => { option.set(id); redraw((n) => n + 1); }} />}
      {option.kind === 'number' && <NumberField option={option} onSaved={() => redraw((n) => n + 1)} />}
      {option.kind === 'text' && <TextField option={option} onSaved={() => redraw((n) => n + 1)} />}
    </Row>
  );
}

/** The accounts of an app whose accounts section is folded into its page (manifest FOLDED_INTO_APP). */
function FoldedAccounts({ section, highlight }: { section: SectionId; highlight: string | null | undefined }) {
  const on = highlight === `${section}-accounts`;
  if (section === 'mail') return <MailAccountsSettings highlight={on} />;
  if (section === 'calendar') return <CalendarAccountsSettings highlight={on} />;
  if (section === 'contacts') return <ContactsAccountsSettings highlight={on} />;
  if (section === 'messages') return <MessagesAccountsSettings highlight={on} />;
  return null;
}

/** One app's page, in the same order in every app: how it shows things, what it is signed in to, then what Mobius may do there. */
function AppPage({ app, ...section }: { app: AppInfo } & SectionProps) {
  const { highlight, preferences, onPreferences, onGo } = section;
  const { options, links: allLinks = [] } = appSettings(app.id);
  // Accounts shown here in full; other links lead to their part of Settings.
  const folded = allLinks.filter((link) => FOLDED_INTO_APP[link.section] === app.id);
  const links = allLinks.filter((link) => !folded.includes(link));
  const groups = [...new Set(options.map((o) => o.group ?? ''))];
  const access = hasAppAccess(app.id);
  return (
    <div className="acct-page app-settings-page" data-setting={`apps.${app.id}`}>
      <p className="settings-crumb"><button type="button" className="settings-up" onClick={() => onGo?.('apps')}>Apps</button> › {app.name}</p>
      <div className="acct-head">
        <AppIcon id={app.id} large />
        <div className="acct-head-text">
          <h2 className="settings-heading">{app.name}</h2>
          <p className="acct-state">{summary(app)}</p>
        </div>
      </div>
      {/* The Browser's own settings are all here; they have no page beside this one. */}
      {app.id === 'browser' && findSection('browser')!.subpages.map((page) => (
        <section key={page.id} className="settings-group" aria-label={page.label} data-subpage={page.id}>
          <h3 className="settings-group-title">{page.label}</h3>
          <div className="settings-card"><BrowserSection {...section} subpage={page.id} /></div>
        </section>
      ))}
      {groups.map((group) => (
        <section key={group || 'options'} className="settings-group" aria-label={group || 'Options'}>
          <h3 className="settings-group-title">{group || 'Options'}</h3>
          <div className="settings-card">
            {options.filter((o) => (o.group ?? '') === group).map((option) => <OptionRow key={option.id} app={app.id} option={option} highlight={highlight === option.id} />)}
          </div>
        </section>
      ))}
      {folded.filter((link) => link.section !== 'browser').map((link) => (
        <section key={link.section} className="settings-group" aria-label="Accounts">
          <h3 className="settings-group-title">Accounts</h3>
          <div className="settings-card"><FoldedAccounts section={link.section} highlight={highlight} /></div>
        </section>
      ))}
      {links.length > 0 && (
        <section className="settings-group" aria-label="More">
          <h3 className="settings-group-title">More</h3>
          <ul className="conn-list">
            {links.map((link) => (
              <li key={link.section} className="conn-row acct-row">
                <button type="button" className="acct-row-button" onClick={() => onGo?.(link.section)}>
                  <span className="conn-main"><span className="conn-account">{link.label}</span></span>
                  <Chevron />
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
      {access && (
        <section className="settings-group" aria-label="Mobius in this app">
          <h3 className="settings-group-title">Mobius in {app.name}</h3>
          <div className="settings-card">
            <Row path={settingPath('apps', app.id, 'access')} title="What Mobius may do" description="Follow your permission, always ask you, or off. Paying, sending, deleting and running commands keep their own, stricter rules." highlight={highlight === 'access'}>
              <AppAccessChoice app={app.id} preferences={preferences} onPreferences={onPreferences} />
            </Row>
          </div>
        </section>
      )}
      {!access && options.length === 0 && allLinks.length === 0 && <Empty>{app.name} has nothing to set yet.</Empty>}
    </div>
  );
}

/**
 * Settings › Apps › All apps: every app added, A to Z, each opening its own page (as System Settings opens an
 * account from Internet Accounts). The pages are drawn from app-settings.ts, so a new option is one row there.
 */
export function AppsSettings(props: SectionProps) {
  const { detail, onOpen } = props;
  const apps = appsWithPages();
  const open = detail ? apps.find((a) => a.id === detail) : undefined;
  if (detail && open) return <AppPage {...props} app={open} />;
  if (detail) return <Empty>{appName(detail)} isn't added. Add it from Store to see its settings.</Empty>;
  return (
    <ul className="app-wall" aria-label="Apps">
      {/* Store is the row under them: it is where apps come from. */}
      {apps.filter((app) => app.id !== 'skills').map((app) => (
        <li key={app.id}>
          <button type="button" title={summary(app)} onClick={() => onOpen?.(app.id)}><AppIcon id={app.id} /><span>{app.name}</span></button>
        </li>
      ))}
    </ul>
  );
}
