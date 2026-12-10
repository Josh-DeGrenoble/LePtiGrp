// Logo de saison sur l'écran de démarrage (fichier à part : la politique de sécurité CSP interdit les scripts écrits dans la page)
// Logo de saison dès le démarrage. ⚠ Mêmes dates que seasonOf() dans src/lib/season.ts
(function () {
  try {
    var n = new Date(), m = n.getMonth() + 1, d = n.getDate(), md = m * 100 + d, y = n.getFullYear(), s = null
    var a = y % 19, b = Math.floor(y / 100), c = y % 100, h = (19 * a + b - Math.floor(b / 4) - Math.floor((b - Math.floor((b + 8) / 25) + 1) / 3) + 15) % 30
    var l = (32 + 2 * (b % 4) + 2 * Math.floor(c / 4) - h - c % 4) % 7, q = Math.floor((a + 11 * h + 22 * l) / 451), x = h + l - 7 * q + 114
    var e = new Date(y, Math.floor(x / 31) - 1, x % 31 + 1).getTime(), t = new Date(y, m - 1, d).getTime()
    if (md >= 1227 || md <= 102) s = 'nouvelan'; else if (m === 12) s = 'noel'; else if (md >= 210 && md <= 214) s = 'valentin'
    else if (md === 401) s = 'avril'; else if (t >= e - 6 * 864e5 && t <= e + 864e5) s = 'paques';
    else if (md >= 1020 && md <= 1031) s = 'halloween'
    if (s) { document.getElementById('splash-logo').src = '/logo/' + s + '.svg'; document.querySelector('link[rel="icon"]').href = '/logo/' + s + '.svg' }
  } catch (_) { /* logo classique */ }
})()
