/** Photos des pense-bêtes (supabase/list_photos.sql) : sur un élément, ou sur tout le pense-bête (item_id nul) */
import { supabase } from './supabase'
import { orientedPhoto, uploadPhoto, type PhotoRef } from './media'

export type ListPhoto = {
  id: string; list_id: string; item_id: number | null; owner_id: string | null
  k: string; w: number; h: number; t: 'webp' | null; th: string; created_at: string
}

/** Référence lue par Photo / Lightbox (même bucket, même chiffrement et même cache hors ligne que les photos du chat) */
export const refOf = (p: ListPhoto): PhotoRef => ({ path: `${p.list_id}/${p.id}`, k: p.k, w: p.w, h: p.h, th: p.th, ...(p.t ? { t: p.t } : {}) })

/** Photos du pense-bête, de la plus ancienne à la plus récente ; null : pas de réseau, ou list_photos.sql pas encore lancé */
export async function loadListPhotos(listId: string): Promise<ListPhoto[] | null> {
  const { data, error } = await supabase.from('list_photos').select('*').eq('list_id', listId).order('created_at')
  return error ? null : data as ListPhoto[]
}

/** Compresse, chiffre et envoie : le fichier d'abord, puis la ligne (les autres ne voient jamais une photo sans fichier) */
export async function addListPhoto(listId: string, itemId: number | null, file: File): Promise<ListPhoto> {
  const id = crypto.randomUUID()
  const ref = await uploadPhoto(listId, id, await orientedPhoto(file), false, false)
  const row = { id, list_id: listId, item_id: itemId, k: ref.k, w: ref.w, h: ref.h, t: ref.t ?? null, th: ref.th }
  const { data, error } = await supabase.from('list_photos').insert(row).select().single()
  if (error) throw error  // fichier resté seul : effacé par le ménage de la nuit
  return data as ListPhoto
}

/** Supprime la ligne : le fichier est effacé du stockage par le serveur */
export async function deleteListPhoto(p: ListPhoto) {
  const { error } = await supabase.from('list_photos').delete().eq('id', p.id)
  if (error) throw error
}
