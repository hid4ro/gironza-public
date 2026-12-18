import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'path';
import { defineConfig, type Plugin } from 'vite';

// Emits sw.js with the list of built files, so the app shell opens offline.
function serviceWorker(): Plugin {
  return {
    name: 'gironza-service-worker',
    apply: 'build',
    generateBundle(_options, bundle) {
      const built = Object.keys(bundle).filter(file => /\.(js|css|png|svg|webp|woff2?)$/.test(file)).sort();
      const files = ['./', 'manifest.webmanifest', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png', ...built];
      const version = createHash('sha256').update(files.join('\n')).digest('hex').slice(0, 12);
      const source = readFileSync(path.resolve(__dirname, 'src/sw.template.js'), 'utf8')
        .replace('__VERSION__', version)
        .replace('__PRECACHE__', JSON.stringify(files));
      this.emitFile({ type: 'asset', fileName: 'sw.js', source });
    },
  };
}

export default defineConfig(() => ({
  base: './',
  plugins: [react(), tailwindcss(), serviceWorker()],
  define: {
    '__BUILD_TIME__': JSON.stringify(new Date().toLocaleString('ja-JP', { timeZone: 'Asia/Tokyo' }) + ' JST'),
  },
  resolve: {
    alias: {
      '@': path.resolve(__dirname, '.'),
    },
  },
  server: {
    // HMR is disabled in AI Studio via DISABLE_HMR env var.
    hmr: process.env.DISABLE_HMR !== 'true',
  },
}));
