import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

/** Strict CSP in production builds only. Vite's dev server needs inline scripts for hot reload. */
const productionCsp = (connect = "'self'"): Plugin => ({
  name: 'mobius-csp',
  apply: 'build',
  transformIndexHtml: (html) =>
    html.replace(
      '<!--csp-->',
      `<meta http-equiv="Content-Security-Policy" content="default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; media-src 'self' media: http://media.localhost blob:; connect-src ${connect}; worker-src 'self' blob:; frame-src 'self' http://play.localhost play:; object-src 'none'; base-uri 'none'; form-action 'none'" />`,
    ),
});

export default defineConfig(({ mode }) => {
  // The shell loads the interface from its own folder and lets the page talk to Rust over `ipc:`. Plain `vite` (dev) is for looking at the interface alone.
  const tauri = mode === 'tauri';
  return {
    base: './',
    plugins: [react(), productionCsp(tauri ? "'self' ipc: http://ipc.localhost media: http://media.localhost wss: ws://127.0.0.1:* ws://localhost:*" : "'self'")],
    build: {
      outDir: tauri ? 'dist/tauri' : 'dist/renderer', emptyOutDir: true,
      // Source maps let e2e/window/speed.spec.ts name files in its profile; a release leaves them out (MOBIUS_SOURCEMAP=0), as
      // the shell carries every file in dist/tauri inside itself.
      sourcemap: process.env.MOBIUS_SOURCEMAP !== '0', target: tauri ? 'es2022' : 'chrome140',
      // Fonts ship as files: inlined as data: URLs, the CSP (font-src falls back to 'self') refuses them.
      assetsInlineLimit: (file) => (/\.(woff2?|ttf|otf)$/.test(file) ? false : undefined),
    },
    server: { host: '127.0.0.1', port: 5180, strictPort: true },
  };
});
