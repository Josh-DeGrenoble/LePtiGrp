import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'
import { execSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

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
  build: {
    rolldownOptions: {
      output: {
        // Bibliothèques dans des fichiers à part, au nom stable d'une version à l'autre : après une mise à jour
        // de l'appli, le téléphone ne retélécharge (et ne recompile) que notre code, pas libsodium ni React.
        codeSplitting: {
          groups: [
            { name: 'vendor-sodium', test: /node_modules[\\/]libsodium/ },
            { name: 'vendor-react', test: /node_modules[\\/](react|react-dom|scheduler|react-router|react-router-dom)[\\/]/ },
            { name: 'vendor-supabase', test: /node_modules[\\/](@supabase|iceberg-js)[\\/]/ },
            // compression des vidéos avant envoi : chargé seulement à l'envoi d'une vidéo, jamais préchargé
            { name: 'vendor-video', test: /node_modules[\\/]mediabunny[\\/]/ },
          ],
        },
      },
    },
  },
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      strategies: 'injectManifest',
      srcDir: 'src',
      filename: 'sw.ts',
      includeAssets: ['icon-v3.svg', 'apple-touch-icon.png', 'apple-touch-icon-precomposed.png'],
      // Manifeste servi par api/manifest.ts (icône de l'écran d'accueil selon la saison) : lien dans index.html
      manifest: false,
      injectManifest: {
        globPatterns: ['**/*.{js,mjs,css,html,svg,png,woff2}'],
        // Rarement utilisés : pas téléchargés à l'installation, mis en cache par sw.ts à la 1re utilisation (cache « lazy »)
        // pdf.js (lecteur + moteur ~1,7 Mo), jsQR (scan QR sans BarcodeDetector), liste d'emojis, compression vidéo
        globIgnores: ['**/vendor-video-*.js', '**/PdfViewer-*.js', '**/pdf.worker*.mjs', '**/jsQR-*.js', '**/emojis-fr-*.js'],
        maximumFileSizeToCacheInBytes: 4 * 1024 * 1024,
        // Le service worker est un script classique : `import.meta` (utilisé par libsodium) y est interdit
        // et empêcherait toute mise à jour de l'appli. On le remplace par l'adresse du service worker.
        buildPlugins: {
          vite: [{
            name: 'sw-no-import-meta',
            transform: (code: string) => (code.includes('import.meta.url') ? code.replaceAll('import.meta.url', 'self.location.href') : null),
          }, {
            // L'appli charge libsodium à part (import dynamique) ; le service worker l'inclut directement
            name: 'sw-static-sodium',
            enforce: 'pre' as const,
            resolveId: (src: string) => (src === './sodiumLoader' ? fileURLToPath(new URL('./src/lib/crypto/sodiumLoader.sw.ts', import.meta.url)) : null),
          }, {
            // Garde-fou : un `import.meta` dans sw.js casserait toute mise à jour de l'appli
            name: 'sw-check-import-meta',
            generateBundle(_: unknown, bundle: Record<string, { type: string; code?: string }>) {
              for (const [name, out] of Object.entries(bundle)) if (out.type === 'chunk' && out.code?.includes('import.meta')) throw new Error(`${name} contient import.meta : le service worker ne démarrerait pas`)
            },
          }],
        },
      },
    }),
  ],
})
