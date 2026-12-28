/**
 * Base ou stockage pleins à 90 % (usage.sql) : le serveur refuse les nouveaux messages / fichiers.
 * Ici on le dit AVANT d'envoyer (pas de photo envoyée pour rien). Vérifié au plus toutes les 5 min.
 * Si usage.sql n'est pas lancé (RPC absente), on laisse passer : le serveur reste juge.
 */
import { supabase } from './supabase'

let cache: { at: number; db: boolean; storage: boolean } | null = null
async function status() {
  if (cache && Date.now() - cache.at < 5 * 60e3) return cache
  const { data, error } = await supabase.rpc('usage_status')
  const row = (Array.isArray(data) ? data[0] : data) as { db_full?: boolean; storage_full?: boolean } | null
  cache = { at: Date.now(), db: !error && !!row?.db_full, storage: !error && !!row?.storage_full }
  return cache
}

export const FULL_DB = "L'espace de l'appli est plein à 90 % : l'envoi de messages est suspendu. Préviens l'admin."
export const FULL_STORAGE = "Le stockage de l'appli est plein à 90 % : l'envoi de photos, vidéos et fichiers est suspendu. Préviens l'admin."

/** Message d'erreur si l'envoi est bloqué, sinon null (hors ligne : null, le message part plus tard) */
export async function spaceBlock(media: boolean): Promise<string | null> {
  if (!navigator.onLine) return null
  try {
    // réseau très lent : on n'attend pas plus (le texte n'est encore dans aucune file : appli fermée ici = message perdu)
    const s = await Promise.race([status(), new Promise<null>((r) => setTimeout(r, 1500, null))])
    if (!s) return null
    if (s.db) return FULL_DB
    if (media && s.storage) return FULL_STORAGE
  } catch { /* réseau : on laisse le serveur décider */ }
  return null
}
