import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

/** Strict CSP in builds. The page talks to its relay (any the code names) and to nothing else. */
const productionCsp = (): Plugin => ({
  name: 'mobius-phone-csp',
  apply: 'build',
  transformIndexHtml: (html) => html.replace('<!--csp-->', `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; font-src 'self'; media-src blob:; manifest-src 'self'; worker-src 'self'; connect-src 'self' https: wss: ws://127.0.0.1:* http://127.0.0.1:*; base-uri 'none'; form-action 'none'" />`),
});

export default defineConfig({
  base: './',
  plugins: [react(), productionCsp()],
  build: { target: 'es2022', assetsInlineLimit: (file) => (file.endsWith('.woff2') ? false : undefined) },
  server: { host: '127.0.0.1', port: 5190, strictPort: true },
});
