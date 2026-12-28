/**
 * Requêtes parties avant que la session soit prête. À l'ouverture, l'appli s'affiche avec la session gardée sur le téléphone ;
 * si le renouvellement du jeton échoue (réseau qui revient à peine), supabase-js envoie quand même la requête, sans compte :
 * le serveur répond « permission denied » et l'appli croyait à un vrai refus (modifs hors ligne jetées, « n'existe plus »…).
 * Ici, une telle requête échoue comme une coupure de réseau : tout ce qui sait déjà attendre le réseau la garde et la refait.
 */
type Opts = {
  key: string
  /** un compte est-il connecté sur ce téléphone ? */
  signedIn: () => boolean
  fetch?: typeof fetch
}

export function sessionFetch({ key, signedIn, fetch: send = (...a) => fetch(...a) }: Opts) {
  let blocked = false
  const guarded: typeof fetch = (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    const auth = new Headers(init?.headers).get('Authorization')
    // connexion et renouvellement du jeton (/auth/) : sans session, c'est normal
    if (/\/(rest|storage|functions)\/v1\//.test(url) && (!auth || auth === `Bearer ${key}`) && signedIn()) {
      blocked = true
      return Promise.reject(new TypeError('Failed to fetch (session pas encore prête)'))
    }
    return send(input, init)
  }
  return {
    fetch: guarded,
    /** Session prête : des requêtes avaient-elles été retenues ? (remis à zéro) */
    takeBlocked: () => { const b = blocked; blocked = false; return b },
  }
}
