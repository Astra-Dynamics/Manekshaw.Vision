(function () {
  try {
    var t = localStorage.getItem('manvis_theme_mode');
    if (t === 'light') {
      document.documentElement.setAttribute('data-theme', 'light');
      document.body.className = 'light-theme';
      document.body.style.background = '#faf9f5';
    } else {
      document.documentElement.setAttribute('data-theme', 'dark');
      document.body.style.background = '#0b0e14';
    }
  } catch (e) {}
})();
