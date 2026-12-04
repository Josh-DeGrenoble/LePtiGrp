import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'

export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      strategies: 'injectManifest',
      srcDir: 'src',
      filename: 'sw.ts',
      includeAssets: ['icon-v3.svg', 'icon-v3-apple.png'],
      // Manifeste servi par api/manifest.ts (icône de l'écran d'accueil selon la saison) : lien dans index.html
      manifest: false,
      injectManifest: {
        globPatterns: ['**/*.{js,mjs,css,html,svg,png,woff2}'],  // mjs : moteur pdf.js (PDF joints lisibles hors ligne)
        maximumFileSizeToCacheInBytes: 4 * 1024 * 1024,
        // Le service worker est un script classique : `import.meta` (utilisé par libsodium) y est interdit
        // et empêcherait toute mise à jour de l'appli. On le remplace par l'adresse du service worker.
        buildPlugins: {
          vite: [{
            name: 'sw-no-import-meta',
            transform: (code: string) => (code.includes('import.meta.url') ? code.replaceAll('import.meta.url', 'self.location.href') : null),
          }],
        },
      },
    }),
  ],
})
