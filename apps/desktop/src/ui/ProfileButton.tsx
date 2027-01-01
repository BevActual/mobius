// The profile switcher at the top of the Desk, as in other browsers: the open profile's initial, and a menu
// that switches to another (Mobius starts again with it: each profile has its own data, Chromium sign-ins and
// extensions), adds one or manages them in Settings. Shown once there is more than one profile.
import { useEffect, useState } from 'react';
import type { ProfilesState } from '@mobius/shared';
import { PointMenu, type MenuEntry } from './Menu';

/** Sent when a profile is made, renamed or removed, so the switcher shows the list as it is now. */
export const PROFILES_CHANGED = 'mobius:profiles-changed';

/** The letter that stands for a profile: its name's first letter or digit, else its first character. */
export function profileInitial(name: string): string {
  const m = name.trim().match(/[\p{L}\p{N}]/u);
  return (m ? m[0] : name.trim().charAt(0) || '?').toLocaleUpperCase();
}

/** One of a few calm colours, the same one for a profile every time. */
export function profileHue(id: string): number {
  let h = 0;
  for (const c of id) h = (h * 31 + c.charCodeAt(0)) % 360;
  return h;
}

export function ProfileButton({ onManage }: { onManage: () => void }) {
  const api = window.mobius.profiles;
  const [state, setState] = useState<ProfilesState | null>(null);
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const [switching, setSwitching] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    // Only the newest asking counts: an older answer that comes late is out of date.
    let asked = 0;
    const read = () => { const mine = ++asked; void api?.list().then((s) => { if (live && mine === asked) setState(s); }).catch(() => undefined); };
    read();
    window.addEventListener(PROFILES_CHANGED, read);
    return () => { live = false; window.removeEventListener(PROFILES_CHANGED, read); };
  }, [api]);
  if (!api || !state || state.list.length < 2) return null;
  const current = state.list.find((p) => p.id === state.current) ?? state.list[0]!;
  const entries: MenuEntry[] = [
    ...state.list.map((p): MenuEntry => ({
      label: p.id === current.id ? p.name : `Switch to ${p.name}`,
      checked: p.id === current.id,
      run: () => {
        if (p.id === current.id) return;
        setSwitching(p.name);
        void api.switch(p.id).then((r) => { if (!r.ok) setSwitching(null); }, () => setSwitching(null));
      },
    })),
    { label: 'Add or manage profiles…', separated: true, run: onManage },
  ];
  return (
    <>
      <button type="button" className="work-profile" aria-haspopup="menu" aria-expanded={menu !== null} aria-label={`Profile: ${current.name}`}
        title={switching ? `Starting ${switching}…` : `${current.name}: its own conversations, files, sign-ins and extensions. Choose to switch.`}
        style={{ ['--profile-hue' as string]: String(profileHue(current.id)) }}
        onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); setMenu({ x: r.left, y: r.bottom + 2 }); }}>
        {profileInitial(current.name)}
      </button>
      {menu && <PointMenu x={menu.x} y={menu.y} label="Profiles" onClose={() => setMenu(null)} entries={entries} />}
    </>
  );
}
