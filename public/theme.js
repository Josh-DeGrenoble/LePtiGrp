// Thème clair/sombre posé AVANT l'affichage (fichier à part : la CSP interdit les scripts écrits dans la page).
// ⚠ Même logique que src/lib/theme.ts (clé localStorage 'theme' : light | dark | auto)
(function () {
  try {
    var v = localStorage.getItem('theme'), dark = v === 'dark' || (v !== 'light' && matchMedia('(prefers-color-scheme: dark)').matches)
    document.documentElement.dataset.theme = dark ? 'dark' : 'light'
  } catch (_) { document.documentElement.dataset.theme = 'light' }
})()
