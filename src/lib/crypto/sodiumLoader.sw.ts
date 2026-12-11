/** Version du service worker de sodiumLoader.ts : libsodium inclus directement (voir vite.config.ts) */
import sodium from 'libsodium-wrappers-sumo'
export const loadSodium = async () => sodium
