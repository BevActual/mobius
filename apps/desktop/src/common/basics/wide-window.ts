import { useEffect, useState } from 'react';

/** Whether the window is at least this wide, kept up to date as it is resized. */
export function useWideWindow(min: number): boolean {
  const [wide, setWide] = useState(() => window.innerWidth >= min);
  useEffect(() => {
    const on = () => setWide(window.innerWidth >= min);
    window.addEventListener('resize', on);
    return () => window.removeEventListener('resize', on);
  }, [min]);
  return wide;
}
