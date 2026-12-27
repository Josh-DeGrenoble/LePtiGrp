/**
 * Réponses écrites dans une notif mais pas parties (réseau coupé, clé de la conv changée) : le service worker les range
 * ici, l'appli les envoie à sa prochaine ouverture. Même client_id des deux côtés : jamais de doublon.
 */
export type NotifReply = { uid: string; conv: string; cid: string; text: string }
export const REPLIES = 'notif-replies-v1'

export async function saveNotifReply(r: NotifReply) {
  await (await caches.open(REPLIES)).put(`/__reply/${r.cid}`, new Response(JSON.stringify(r)))
}
/** Sort les réponses en attente (chacune une seule fois, même si deux fenêtres le demandent) */
export async function takeNotifReplies(): Promise<NotifReply[]> {
  if (!('caches' in globalThis) || !(await caches.has(REPLIES))) return []
  const c = await caches.open(REPLIES)
  const out: NotifReply[] = []
  for (const k of await c.keys()) {
    const r = await c.match(k)
    if (r && await c.delete(k)) out.push(await r.json() as NotifReply)
  }
  return out
}
