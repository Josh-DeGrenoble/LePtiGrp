import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'
import { execSync } from 'node:child_process'

// Version affichée dans /admin : Vercel fournit le commit déployé ; en local, on lit git
const git = (cmd: string) => { try { return execSync(`git ${cmd}`, { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim() } catch { return '' } }
const sha = process.env.VERCEL_GIT_COMMIT_SHA || git('rev-parse HEAD')
const message = (process.env.VERCEL_GIT_COMMIT_MESSAGE || git('log -1 --format=%s')).split('\n')[0]
const BUILD = {
  sha: sha.slice(0, 7),
  pr: message.match(/\(#(\d+)\)\s*$/)?.[1] ?? null,  // merge « squash » : « Titre (#70) »
  message: message.slice(0, 120),
  branch: process.env.VERCEL_GIT_COMMIT_REF || git('rev-parse --abbrev-ref HEAD'),
  env: process.env.VERCEL_ENV || 'local',
  at: new Date().toISOString(),
}

export default defineConfig({
  define: { __BUILD__: JSON.stringify(BUILD) },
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
