import { parse } from 'node-html-parser';

export interface Heading {
  id: string;
  text: string;
}

/** One entry of the documentation's search: a page's beginning, or one of its sections. */
export interface SearchPart {
  section: string;
  title: string;
  body: string;
}

export interface Article {
  html: string;
  title: string;
  outline: Heading[];
  parts: SearchPart[];
}

/** The original page's rule for the address of a heading. */
export function slug(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/-$/, '');
}

/** The address of a documentation page; `introduction` is the documentation's front page. */
export function docUrl(topic: string, section = ''): string {
  return `/docs/${topic === 'introduction' ? '' : `${topic}/`}${section ? `#${section}` : ''}`;
}

const COPY_ICON = '<svg class="icon"><use href="#duplicate"/></svg>';

/**
 * What the original page's script did in the browser, done once at build time: examples become copy
 * buttons, tables scroll on their own, headings get their address. Links between articles
 * (`#docs/<topic>/<section>`) get the addresses of the pages.
 */
export function prepareArticle(source: string, topics: readonly string[]): Article {
  // Without this the parser keeps what is inside `pre` as raw text, tags included.
  const root = parse(source, { blockTextElements: { script: true, style: true, noscript: true } });

  const outline: Heading[] = [];
  const parts: SearchPart[] = [];
  for (const element of root.children) {
    const isHeading = element.tagName === 'H1' || element.tagName === 'H2';
    if (isHeading) {
      const title = element.textContent;
      const section = element.tagName === 'H2' ? slug(title) : '';
      if (section) {
        element.setAttribute('id', section);
        outline.push({ id: section, text: title });
      }
      parts.push({ section, title, body: '' });
    } else {
      const part = parts.at(-1);
      if (part) part.body += ` ${element.textContent.toLowerCase()}`;
    }
  }

  for (const pre of root.querySelectorAll('pre')) {
    // Markdown wraps an example in `code` and ends it with a line break; the original does neither.
    const example = (pre.querySelector('code') ?? pre).innerHTML.replace(/\n$/, '');
    pre.replaceWith(
      `<button class="copy example" aria-label="Copy example"><code>${example}</code>${COPY_ICON}</button>`,
    );
  }
  for (const table of root.querySelectorAll('table')) {
    table.replaceWith(`<div class="table-wrap" tabindex="0">${table.outerHTML}</div>`);
  }
  for (const link of root.querySelectorAll('a[href^="#docs"]')) {
    const [, topic = '', section] = (link.getAttribute('href') ?? '').split('/');
    if (!topics.includes(topic)) throw new Error(`A link leads to an unknown topic: ${topic}`);
    link.setAttribute('href', docUrl(topic, section));
  }

  return { html: root.toString(), title: parts[0]?.title ?? '', outline, parts };
}
