// Runs before the page is first drawn: puts the chosen theme on <html> at once. The installed iPhone app paints the strip under the status bar from
// that first drawing, which was otherwise the default dark theme (app.ts applies the theme a moment later): a dark strip over a light page.
// Mirrors applyTheme in src/ui/app.ts and festiveOn (with both seasons) in src/ui/store.ts.
(function () {
  var get = function (k) { try { return localStorage.getItem(k) } catch (e) { return null } }
  var scheme = get('scheme'), theme = get('theme'), xmas = get('xmas'), d = new Date(), html = document.documentElement
  var season = (d.getMonth() === 9 && d.getDate() >= 24) || (d.getMonth() === 10 && d.getDate() === 1)
  var xmasSeason = d.getMonth() === 11 || (d.getMonth() === 0 && d.getDate() <= 6)
  var halloween = (theme === 'halloween' || (theme !== 'default' && season)) && !(theme !== 'halloween' && xmas === 'christmas')
  var christmas = !halloween && (xmas === 'christmas' || (xmas !== 'default' && xmasSeason))
  var light = !halloween && !christmas && (scheme === 'light' || (scheme === 'auto' && matchMedia('(prefers-color-scheme: light)').matches))
  if (halloween) html.setAttribute('data-theme', 'halloween')
  if (christmas) html.setAttribute('data-theme', 'christmas')
  if (light) html.setAttribute('data-scheme', 'light')
})()
