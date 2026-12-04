// Manifeste de l'appli, servi à la volée : l'icône de l'écran d'accueil suit la saison (Noël, Halloween…).
// Android (Chrome) relit le manifeste de temps en temps (≈ 1 fois par jour au lancement) et met l'icône à jour,
// parfois en demandant confirmation. iOS ne change jamais l'icône d'une appli déjà ajoutée.
import { seasonOf } from '../src/lib/season.js'

export function GET() {
  // date de Paris (le serveur est en UTC)
  const paris = new Date(new Date().toLocaleString('en-US', { timeZone: 'Europe/Paris' }))
  const s = seasonOf(paris)
  const p = s ? `/logo/${s}` : '/icon-v3'
  const manifest = {
    name: 'LePtiGrp',
    short_name: 'LePtiGrp',
    description: 'Le chat de ton petit groupe',
    id: '/',
    lang: 'fr',
    theme_color: '#ffffff',
    background_color: '#ffffff',
    display: 'standalone',
    orientation: 'portrait',
    start_url: '/',
    scope: '/',
    icons: [
      { src: `${p}-192.png`, sizes: '192x192', type: 'image/png' },
      { src: `${p}-512.png`, sizes: '512x512', type: 'image/png' },
      { src: `${p}-maskable.png`, sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  }
  return new Response(JSON.stringify(manifest), {
    headers: { 'content-type': 'application/manifest+json; charset=utf-8', 'cache-control': 'public, max-age=3600' },
  })
}
