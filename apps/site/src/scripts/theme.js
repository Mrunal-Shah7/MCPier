// The theme buttons of every page. The harbour listens to `mcpier-theme` and draws itself again.
const { siteTheme } = window;
const buttons = document.querySelectorAll('.theme-toggle');
function refreshTheme() {
  siteTheme.resolve();
  const label =
    document.documentElement.dataset.theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode';
  for (const button of buttons) {
    button.title = label;
    button.setAttribute('aria-label', label);
  }
  window.dispatchEvent(new CustomEvent('mcpier-theme'));
}
for (const button of buttons) {
  button.onclick = () => {
    siteTheme.choose(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark');
    refreshTheme();
  };
}
window.addEventListener('storage', (e) => {
  if (e.key === siteTheme.key || e.key === null) {
    siteTheme.reload();
    refreshTheme();
  }
});
siteTheme.system.addEventListener('change', () => {
  if (!siteTheme.hasChoice()) refreshTheme();
});
refreshTheme();
