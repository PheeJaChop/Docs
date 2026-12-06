// Apply saved theme before first paint (loaded synchronously in <head>).
(function () {
  try {
    var t = localStorage.getItem('dv-theme');
    if (t === 'light' || t === 'dark') document.documentElement.setAttribute('data-theme', t);
  } catch (e) { /* storage blocked — follow system */ }
})();

window.dvToggleTheme = function () {
  var root = document.documentElement;
  var current = root.getAttribute('data-theme') ||
    (window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
  var next = current === 'dark' ? 'light' : 'dark';
  root.setAttribute('data-theme', next);
  try { localStorage.setItem('dv-theme', next); } catch (e) { /* ignore */ }
};
