import { useEffect, useState } from 'react'
import { useBackClose } from '../lib/backClose'

/** Remplace alert()/confirm() du navigateur (qui affichent l'adresse du site) par des fenêtres de l'appli. */
type Req = { text: string; confirm: boolean; resolve: (ok: boolean) => void }
let push: ((r: Req) => void) | null = null

export const ask = (text: string) => new Promise<boolean>((resolve) => push?.({ text, confirm: true, resolve }))
// Hors ligne, chaque écran qui tente de se recharger échouerait avec une erreur réseau : la barre du haut
// signale déjà le mode hors ligne, on ne montre donc qu'un message clair, au plus une fois par minute.
const NET = /failed to fetch|networkerror|load failed|pas de connexion au serveur|network request failed/i
let lastNet = 0
export const notify = (text: string) => {
  if (NET.test(text) && !navigator.onLine) {
    if (Date.now() - lastNet < 60000) return
    lastNet = Date.now()
    text = "Pas de réseau : ce que tu vois est la dernière version enregistrée. Réessaie une fois connecté."
  }
  push?.({ text, confirm: false, resolve: () => {} })
}

export function DialogHost() {
  const [req, setReq] = useState<Req | null>(null)
  useEffect(() => { push = setReq; return () => { push = null } }, [])
  const close = (ok: boolean) => { req?.resolve(ok); setReq(null) }
  useBackClose(!!req, () => close(false))
  if (!req) return null
  return (
    <div className="sheet-backdrop center-modal" onClick={() => close(false)}>
      <div className="dialog" onClick={(e) => e.stopPropagation()} role="alertdialog">
        <p>{req.text}</p>
        <div className="dialog-actions">
          {req.confirm && <button className="btn" onClick={() => close(false)}>Annuler</button>}
          <button className={`btn ${req.confirm ? 'danger-btn' : 'primary'}`} onClick={() => close(true)} autoFocus>
            {req.confirm ? 'Confirmer' : 'OK'}
          </button>
        </div>
      </div>
    </div>
  )
}
