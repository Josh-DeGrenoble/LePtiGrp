// Dernier recours : un fichier de l'appli ne se charge pas (cache abîmé) et on resterait bloqué sur le logo.
// On vide seulement le cache des fichiers de l'appli (ni compte, ni clés, ni messages en attente) et on recharge, une fois par minute au plus.
// Fichier à part, chargé avant l'appli : la CSP interdit les scripts écrits dans la page.
addEventListener('error', function (e) {
  var t = e.target
  if (!t || t.tagName !== 'SCRIPT' || !navigator.onLine || !window.caches || !document.getElementById('splash-logo')) return
  try {
    if (Date.now() - Number(sessionStorage.getItem('repair') || 0) < 60000) return
    sessionStorage.setItem('repair', String(Date.now()))
  } catch (_) { return }
  caches.keys().then(function (keys) {
    return Promise.all(keys.filter(function (k) { return k.indexOf('workbox-precache') === 0 }).map(function (k) { return caches.delete(k) }))
  }).then(function () { location.reload() }, function () {})
}, true)
