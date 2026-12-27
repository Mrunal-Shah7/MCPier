// The landing page's menu, client picker and screenshots, as in the original page.
const find = (selector) => document.querySelector(selector);
const menu = find('.menu');
function toggleMenu(open) {
  menu.setAttribute('aria-expanded', open);
  find('.nav-links').classList.toggle('open', open);
}
menu.onclick = () => toggleMenu(menu.getAttribute('aria-expanded') === 'false');
document.addEventListener('click', (e) => {
  if (!menu.contains(e.target)) toggleMenu(false);
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && menu.getAttribute('aria-expanded') === 'true') {
    toggleMenu(false);
    menu.focus();
  }
});
// Client picker. Arrow keys move focus, Enter commits, Escape cancels.
const clients = [
  ['claude-code', 'Claude Code', 'm5 6 6 6-6 6M13 18h6'],
  ['claude-desktop', 'Claude Desktop', 'M3 4h18v12H3zM12 16v4m-5 0h10'],
  ['codex', 'Codex', 'm7 7-5 5 5 5m10-10 5 5-5 5M14 4l-4 16'],
  ['cursor', 'Cursor', 'M4 3 21 11 13 13 11 21Z'],
  ['vscode', 'VS Code', 'M10 5H5v14h5m4-14h5v14h-5'],
];
const client = find('#client'),
  options = find('#client-options');
let chosen = 0;
const items = clients.map(([, name, path], i) => {
  const item = document.createElement('span');
  item.setAttribute('role', 'option');
  item.tabIndex = -1;
  item.innerHTML =
    '<span class="client-name"><svg class="icon" viewBox="0 0 24 24"><path d="' +
    path +
    '"/></svg>' +
    name +
    '</span><svg class="icon tick"><use href="#check"/></svg>';
  item.onclick = () => {
    choose(i);
    closePicker(true);
  };
  options.append(item);
  return item;
});
function choose(i) {
  chosen = i;
  items.forEach((el, n) => el.setAttribute('aria-selected', i === n));
  client.querySelector('.selection').replaceChildren(items[i].firstChild.cloneNode(true));
  client.setAttribute('aria-label', 'Choose client, ' + clients[i][1]);
  find('#apply').textContent = 'mcpier apply ' + clients[i][0];
}
function closePicker(returnFocus = false) {
  options.hidden = true;
  client.setAttribute('aria-expanded', 'false');
  if (returnFocus) client.focus({ preventScroll: true });
}
function openPicker() {
  options.hidden = false;
  client.setAttribute('aria-expanded', 'true');
  const bounds = client.getBoundingClientRect();
  options.classList.toggle(
    'above',
    innerHeight - bounds.bottom < options.offsetHeight + 12 && bounds.top > options.offsetHeight + 12,
  );
  items[chosen].focus({ preventScroll: true });
}
client.onclick = () => (options.hidden ? openPicker() : closePicker());
const picker = find('.picker');
picker.addEventListener('keydown', (e) => {
  if (e.key === 'Tab') return;
  if (e.key === 'Escape') {
    closePicker(true);
    return;
  }
  if (e.target === client && [' ', 'Enter'].includes(e.key)) return;
  if (!['ArrowDown', 'ArrowUp', 'Home', 'End', ' ', 'Enter'].includes(e.key) && !/^[a-z]$/i.test(e.key))
    return;
  e.preventDefault();
  if (options.hidden) openPicker();
  const current = items.indexOf(document.activeElement);
  if (e.key === 'Enter' || e.key === ' ') {
    items[current].click();
    return;
  }
  let index = 0;
  if (e.key === 'End') index = items.length - 1;
  if (e.key === 'ArrowUp') index = (current + items.length - 1) % items.length;
  if (e.key === 'ArrowDown') index = (current + 1) % items.length;
  if (e.key.length === 1) {
    index = clients.findIndex(
      (entry, i) => i > current && entry[1].toLowerCase().startsWith(e.key.toLowerCase()),
    );
    if (index < 0)
      index = clients.findIndex((entry) => entry[1].toLowerCase().startsWith(e.key.toLowerCase()));
  }
  items[index]?.focus();
});
picker.addEventListener('focusout', (e) => {
  if (!picker.contains(e.relatedTarget)) closePicker();
});
document.addEventListener('pointerdown', (e) => {
  if (!picker.contains(e.target)) closePicker();
});
choose(0);

const shot = find('#shot'),
  dialog = find('dialog');
const tabs = [...document.querySelectorAll('.switcher button')];
// The build knows the addresses of the pictures; each button carries its own.
const screens = tabs.map((tab) => [tab.dataset.src, tab.dataset.alt]);
tabs.forEach((tab, i) => {
  tab.onclick = () => {
    tabs.forEach((item) => item.setAttribute('aria-pressed', item === tab));
    [shot.src, shot.alt] = screens[i];
  };
});
find('.preview').onclick = () => {
  find('#caption').textContent = 'MCPier / ' + find('.switcher [aria-pressed=true]').textContent;
  const large = find('.zoom img');
  large.src = shot.src;
  large.alt = shot.alt;
  dialog.showModal();
  find('.zoom').scrollTo(0, 0);
};
find('dialog button').onclick = () => dialog.close();
dialog.onclick = (e) => {
  if (e.target === dialog) dialog.close();
};

// Only the first picture is in the page. The others load once it is quiet, so a switch is immediate.
function loadPictures() {
  for (const [src] of screens) new Image().src = src;
}
if ('requestIdleCallback' in window) requestIdleCallback(loadPictures);
else setTimeout(loadPictures, 1500);
