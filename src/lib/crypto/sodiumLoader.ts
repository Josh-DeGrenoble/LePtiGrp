/** libsodium chargé à part (appli) : fichier séparé, téléchargé et exécuté après le 1er affichage.
 *  Le service worker utilise sodiumLoader.sw.ts à la place (voir vite.config.ts) : pas d'import dynamique dans un script classique. */
export const loadSodium = () => import('libsodium-wrappers-sumo').then((m) => m.default)
