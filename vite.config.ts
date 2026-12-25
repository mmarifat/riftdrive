import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react()],
  base: './',
  // Head units often ship an old Android System WebView, so compile down for it.
  build: { target: 'chrome88', cssTarget: 'chrome88' },
  server: { port: 5178, strictPort: true },
});
