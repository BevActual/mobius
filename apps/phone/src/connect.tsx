import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Icon, Mark } from './icons';
import { setComputer, type Computer } from './keep';
import { linkTo, phoneName, readCode, Said } from './link';
import { Scan } from './Scan';

export const Center = ({ title, children, foot }: { title: string; children: ReactNode; foot?: ReactNode }) => (
  <main className="screen">
    <div className="center"><Mark size={64} /><h1>{title}</h1><p>{children}</p></div>
    {foot && <div className="foot">{foot}</div>}
  </main>
);

const onHomeScreen = () => matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true;
const apple = () => /iPhone|iPad/.test(navigator.userAgent);

export function Connect({ onDone }: { onDone: (c: Computer) => void }) {
  const [scan, setScan] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const [link, setLink] = useState('');
  // On an iPhone, a page in Safari and the one on the Home Screen keep different keys: connect in the one that stays.
  const [here, setHere] = useState(() => !apple() || onHomeScreen());
  const asked = useRef(false);
  const go = useCallback(async (text: string) => {
    const code = readCode(text);
    if (!code) { setProblem('That isn’t a code from Mobius.'); return; }
    setBusy(true); setProblem('');
    const c: Computer = { key: crypto.getRandomValues(new Uint8Array(32)), computer: code.computer, relay: code.relay };
    try {
      await linkTo(c).ask({ kind: 'connect', code: code.code, name: phoneName() });
      await setComputer(c);
      void navigator.storage?.persist?.().catch(() => undefined);
      onDone(c);
    } catch (e) { setProblem(e instanceof Said ? e.message : 'Your computer can’t be reached. Is Mobius open there?'); setBusy(false); }
  }, [onDone]);
  useEffect(() => {
    // Opened by the phone's camera: the code is in the address.
    if (!here || asked.current || !location.hash) return;
    asked.current = true;
    const text = location.href;
    history.replaceState(null, '', location.pathname + location.search);
    void go(text);
  }, [here, go]);
  if (scan) return <Scan onClose={() => setScan(false)} onText={(t) => { if (!readCode(t)) return false; setScan(false); void go(t); return true; }} />;
  if (!here) return (
    <Center title="Put Mobius on your Home Screen" foot={<button type="button" className="quiet" onClick={() => setHere(true)}>Use it here in the browser instead</button>}>
      Tap <span className="inline"><Icon name="share" size={18} /> Share</span>, then <b>Add to Home Screen</b>. Open Mobius from there and scan the code again.
    </Center>
  );
  return (
    <Center title={busy ? 'Connecting…' : 'Connect your computer'} foot={!busy && <>
      <button type="button" className="main" onClick={() => { setProblem(''); setScan(true); }}>Scan the code</button>
      <form className="paste" onSubmit={(e) => { e.preventDefault(); void go(link); }}><input type="text" aria-label="Or paste the link" placeholder="Or paste the link" value={link} autoComplete="off" autoCapitalize="off" spellCheck={false} onChange={(e) => setLink(e.target.value)} />{link.trim() && <button type="submit">Connect</button>}</form>
      <p className="why">No account. The code makes a key that only your phone and your computer have.</p>
    </>}>
      {problem ? <span role="alert">{problem}</span> : 'On your computer, open Mobius, then Settings, Sync and backup, and Connect a phone.'}
    </Center>
  );
}
