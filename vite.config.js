import { cpSync, existsSync } from 'node:fs';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';

// O motor da IA (wasm, 23 MB) vem do pacote do MediaPipe e fica fora do git.
const motorDaIa = {
  name: 'motor-da-ia',
  buildStart() {
    for (const f of ['audio_wasm_internal.js', 'audio_wasm_internal.wasm']) {
      const destino = `public/ia/${f}`;
      if (!existsSync(destino)) cpSync(`node_modules/@mediapipe/tasks-audio/wasm/${f}`, destino);
    }
  },
};

export default defineConfig({
  base: './',
  plugins: [
    motorDaIa,
    react(),
    tailwindcss(),
    VitePWA({
      // "prompt": atualizar sozinho recarregaria a página e cortaria a música.
      registerType: 'prompt',
      manifest: {
        id: 'meu-player',
        name: 'Meu Player',
        short_name: 'Meu Player',
        description: 'Suas músicas e áudios organizados, também sem internet.',
        lang: 'pt-BR',
        start_url: './',
        scope: './',
        display: 'standalone',
        background_color: '#14342b',
        theme_color: '#14342b',
        categories: ['music'],
        icons: [
          { src: 'icone-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icone-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icone-mascara-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,woff2,png,svg}'],
        globIgnores: ['ia/**'],
        maximumFileSizeToCacheInBytes: 4e6,
        navigateFallback: 'index.html',
        navigateFallbackDenylist: [/^\/__\//],
        // A IA só é baixada quando usada; depois funciona sem internet.
        runtimeCaching: [{
          urlPattern: ({ url, sameOrigin }) => sameOrigin && url.pathname.includes('/ia/'),
          handler: 'CacheFirst',
          options: { cacheName: 'ia', cacheableResponse: { statuses: [200] } },
        }],
      },
    }),
  ],
  test: { environment: 'node' },
});
