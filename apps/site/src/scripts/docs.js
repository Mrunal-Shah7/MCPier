// The documentation's topic list, outline and search, as in the original page. The build makes the lists.
const find = (selector) => document.querySelector(selector);
const list = find('#chapter-list'),
  outline = find('#outline');
const query = find('#query'),
  matches = find('#matches'),
  browse = find('#browse');
function toggleBrowse(open) {
  browse.setAttribute('aria-expanded', open);
  list.classList.toggle('expanded', open);
}
browse.onclick = () => toggleBrowse(!list.classList.contains('expanded'));
const currentHeadings = [...document.querySelectorAll('#pages h2')];
function updateOutline() {
  let current = 0;
  currentHeadings.forEach((heading, i) => {
    if (heading.getBoundingClientRect().top <= 138) current = i;
  });
  if (scrollY + innerHeight >= document.documentElement.scrollHeight - 3)
    current = currentHeadings.length - 1;
  [...outline.querySelectorAll('a')].forEach((a, i) => a.classList.toggle('here', i === current));
}
const currentLink = list.querySelector('[aria-current]');
requestAnimationFrame(() => {
  if (currentLink && list.scrollHeight > list.clientHeight) {
    list.scrollTop = Math.max(0, currentLink.offsetTop - list.clientHeight / 2);
  }
  updateOutline();
});
window.addEventListener(
  'scroll',
  () => {
    if (currentHeadings.length) updateOutline();
  },
  { passive: true },
);

// The search's entries load when the page is quiet or the field is used, whichever is first.
let entries, loading;
function loadEntries() {
  loading ??= fetch('/search.json')
    .then((response) => (response.ok ? response.json() : []))
    .catch(() => [])
    .then((loaded) => {
      entries = loaded;
      // Whoever typed before the entries were there gets the results now.
      if (document.activeElement === query) searchDocs();
    });
}
if ('requestIdleCallback' in window) requestIdleCallback(loadEntries);
else setTimeout(loadEntries, 1500);

let highlight = -1;
function selectMatch(index) {
  const links = matches.querySelectorAll('a');
  if (!links.length) return;
  highlight = (index + links.length) % links.length;
  links.forEach((el, i) => el.setAttribute('aria-selected', i === highlight));
  query.setAttribute('aria-activedescendant', links[highlight].id);
  links[highlight].scrollIntoView({ block: 'nearest', behavior: 'instant' });
}
function hideResults() {
  matches.hidden = true;
  query.removeAttribute('aria-activedescendant');
  query.setAttribute('aria-expanded', 'false');
  highlight = -1;
}
function searchDocs() {
  hideResults();
  const terms = query.value.toLowerCase().trim().split(/\s+/);
  if (!terms[0]) return;
  if (!entries) {
    loadEntries();
    return;
  }
  const results = entries
    .map((entry) => {
      const title = entry.title.toLowerCase(),
        parent = entry.page.toLowerCase();
      const score = terms.reduce(
        (sum, key) =>
          sum + (title.includes(key) ? 8 : parent.includes(key) ? 3 : entry.body.includes(key) ? 1 : -1000),
        0,
      );
      return { entry, score };
    })
    .filter((r) => r.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 9);
  matches.replaceChildren();
  for (const { entry } of results) {
    const link = document.createElement('a');
    link.href = entry.url;
    link.textContent = entry.title;
    link.id = 'result-' + matches.children.length;
    link.setAttribute('role', 'option');
    const context = document.createElement('span');
    context.textContent = entry.section ? entry.page : entry.group;
    link.append(context);
    link.onclick = () => setTimeout(hideResults, 0);
    matches.append(link);
  }
  if (!results.length) matches.textContent = 'No matching topics. Try “server” or “profile”.';
  matches.hidden = false;
  query.setAttribute('aria-expanded', 'true');
  selectMatch(0);
}
query.oninput = searchDocs;
query.onfocus = searchDocs;
query.onclick = () => {
  if (matches.hidden) searchDocs();
};
document.addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
    e.preventDefault();
    query.focus();
    query.select();
  }
  if (e.key === 'Escape') {
    hideResults();
    toggleBrowse(false);
  }
  if (document.activeElement !== query || matches.hidden) return;
  if (['ArrowDown', 'ArrowUp'].includes(e.key)) {
    e.preventDefault();
    selectMatch(highlight + (e.key === 'ArrowDown' ? 1 : -1));
  }
  if (e.key === 'Enter' && highlight >= 0) {
    e.preventDefault();
    matches.children[highlight].click();
  }
});
document.addEventListener('click', (e) => {
  if (!find('.lookup').contains(e.target)) hideResults();
  if (!find('#topics').contains(e.target)) toggleBrowse(false);
});
document.addEventListener('focusin', (e) => {
  if (!find('.lookup').contains(e.target)) hideResults();
});
