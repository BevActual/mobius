import { useEffect } from 'react';

/** Draws a scene for Mobius when it asks to see one (`scene.look`), whatever app is open; it shows the person nothing. */
export function SceneLooks() {
  useEffect(() => window.mobius.scene?.onLook?.((ask) => {
    void import('./scene-look').then((m) => m.lookAtScene(ask)).catch((e: unknown) => ({ message: `The scene could not be drawn: ${e instanceof Error ? e.message : String(e)}` }))
      .then((seen) => window.mobius.scene?.looked?.(ask.id, seen));
  }), []);
  return null;
}
