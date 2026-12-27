// Every copy button, as in the original page.
const find = (selector) => document.querySelector(selector);
for (const button of document.querySelectorAll('.copy')) {
  button.onclick = async () => {
    const command = button.querySelector('code').textContent;
    let copied = false;
    try {
      await navigator.clipboard.writeText(command);
      copied = true;
    } catch {
      const range = document.createRange(),
        selection = window.getSelection();
      range.selectNodeContents(button.querySelector('code'));
      selection.removeAllRanges();
      selection.addRange(range);
      try {
        copied = document.execCommand('copy');
      } catch {
        /* The message then asks for Ctrl+C. */
      }
      if (copied) selection.removeAllRanges();
    }
    button.dataset.message = copied ? 'Copied!' : 'Press Ctrl+C to copy';
    find('#feedback').textContent = button.dataset.message;
    const symbol = button.querySelector('use');
    if (copied) symbol.setAttribute('href', '#check');
    button.classList.add('done');
    clearTimeout(button.timer);
    button.timer = setTimeout(() => {
      button.classList.remove('done');
      symbol.setAttribute('href', '#duplicate');
      find('#feedback').textContent = '';
    }, 1800);
  };
}
