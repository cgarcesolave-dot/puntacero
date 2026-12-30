import { defineConfig } from 'vitest/config';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig(({ mode }) => {
  const single = mode === 'single';
  return {
    base: './',
    build: single ? { outDir: 'dist-single', assetsInlineLimit: 1e6 } : {},
    plugins: [
      VitePWA({
        disable: single,
        registerType: 'autoUpdate',
        includeAssets: ['icon.svg', 'apple-touch-icon.png'],
        workbox: { globPatterns: ['**/*.{js,css,html,woff2}'], globIgnores: ['**/*{cyrillic,greek,vietnamese}*'] },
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
  };
});
