import { defineConfig } from 'vitest/config';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
    base: './',
    test: { include: [process.env.SIM ? 'tests/*.sim.ts' : 'tests/*.test.ts'], alias: { '@techstark/opencv-js': new URL('./tests/support/opencv-node.ts', import.meta.url).pathname } },
    build: { chunkSizeWarningLimit: 12000 },
    plugins: [
      VitePWA({
        registerType: 'autoUpdate',
        includeAssets: ['icon.svg', 'apple-touch-icon.png'],
        workbox: { globPatterns: ['**/*.{js,css,html,woff2}'], globIgnores: ['**/*{cyrillic,greek,vietnamese}*', '**/opencv*'],
          // OpenCV pesa 10 MB: se guarda la primera vez que se usa, no al instalar.
          runtimeCaching: [{ urlPattern: /\/assets\/opencv[^/]*\.js$/, handler: 'CacheFirst', options: { cacheName: 'opencv', expiration: { maxEntries: 1 } } }],
        },
        manifest: {
          name: 'Puntacero', short_name: 'Puntacero', lang: 'es',
          description: 'Marcador de dardos para puntas de acero.',
          display: 'standalone', background_color: '#1b1512', theme_color: '#1b1512',
          icons: [
            { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
            { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
            { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
          ],
        },
      }),
    ],
});
