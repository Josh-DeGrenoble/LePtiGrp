import { AppLogo } from '../components/AppLogo'
/** Page ouverte par le lien de confirmation reçu par mail : un simple message, pas l'appli */
export default function Confirmed() {
  return (
    <div className="confirmed">
      <AppLogo size={72} />
      <h1>Email confirmé ✓</h1>
      <p>Ton compte est prêt. Tu peux fermer cette page et retourner dans l'appli LePtiGrp pour te connecter.</p>
    </div>
  )
}
