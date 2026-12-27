// Runs in the head before the first paint, so a page never flashes in the wrong colours.
const themeKey = 'mcpier-site-theme';
const systemTheme = matchMedia('(prefers-color-scheme: dark)');
function savedTheme() {
  try {
    return localStorage.getItem(themeKey);
  } catch {
    return null;
  }
}
let preferredTheme = savedTheme();
function resolveTheme() {
  const theme = preferredTheme || (systemTheme.matches ? 'dark' : 'light');
  document.documentElement.dataset.theme = theme;
  document.querySelector('meta[name="theme-color"]').content = theme === 'dark' ? '#101225' : '#ffffff';
}
resolveTheme();
// `theme.js` goes on from here once the page is there.
window.siteTheme = {
  key: themeKey,
  system: systemTheme,
  resolve: resolveTheme,
  hasChoice: () => Boolean(preferredTheme),
  reload: () => {
    preferredTheme = savedTheme();
  },
  choose: (theme) => {
    preferredTheme = theme;
    try {
      localStorage.setItem(themeKey, theme);
    } catch {
      /* The choice then lasts for this page. */
    }
  },
};
