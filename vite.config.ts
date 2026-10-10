import react from '@vitejs/plugin-react';
import { defineConfig, type ProxyOptions } from 'vite';

/**
 * Local-dev proxies for the public Overpass mirrors. Browsers hit intermittent 500s from
 * some mirrors (observed: identical queries succeed with a non-browser User-Agent), so during
 * `npm run dev` / `npm run preview` the app talks to /api/overpass/* and Vite forwards the
 * request server-side with an identifying User-Agent. Production static hosting bypasses this
 * and uses the public URLs directly (see src/config.ts).
 */
const overpassProxy = (target: string): ProxyOptions => ({
  target,
  changeOrigin: true,
  rewrite: () => '/api/interpreter',
  headers: { 'User-Agent': 'RouteRescue/0.1 (local dev; pedestrian navigation hackathon)' },
  timeout: 20000,
});

const proxy = {
  '/api/overpass/kumi': overpassProxy('https://overpass.kumi.systems'),
  '/api/overpass/de': overpassProxy('https://overpass-api.de'),
  '/api/overpass/coffee': overpassProxy('https://overpass.private.coffee'),
};

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  server: { proxy },
  preview: { proxy },
});
