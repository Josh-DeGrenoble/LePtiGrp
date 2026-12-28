/** Bibliothèque audio / vidéo, chargée à la demande. iPhone : l'import se termine parfois avant que le fichier soit exécuté
 *  (contenu vide, « reading 'Input' ») ; il est prêt un instant plus tard. */
export async function loadMediabunny() {
  for (let i = 0; i < 10; i++) {
    const mb = await import('mediabunny') as typeof import('mediabunny') | undefined
    if (mb?.Input) return mb
    await new Promise((r) => setTimeout(r, 100))
  }
  throw new Error('mediabunny pas chargé')
}
