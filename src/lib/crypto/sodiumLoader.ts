/** libsodium inclus directement (le chargement différé, PR 107, bloquait certains téléphones sur « Connexion nécessaire ») */
import sodium from 'libsodium-wrappers-sumo'
export const loadSodium = async () => sodium
