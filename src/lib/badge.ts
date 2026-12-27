/** Nombre de messages non lus sur l'icône de l'appli (iPhone ; Android affiche tout seul un point quand il y a une notif) */
type Badge = { setAppBadge?: (n?: number) => Promise<void>; clearAppBadge?: () => Promise<void> }
export function setBadge(n: number) {
  const nav = navigator as unknown as Badge
  try { void (n > 0 ? nav.setAppBadge?.(n) : nav.clearAppBadge?.())?.catch(() => {}) } catch { /* non géré */ }
}
