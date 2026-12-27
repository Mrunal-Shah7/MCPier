import assert from 'node:assert/strict';
import { test } from 'node:test';
import { docUrl, prepareArticle, slug } from '../src/lib/article.ts';

const topics = ['introduction', 'servers'];

test('a heading gets the original page’s address', () => {
  assert.equal(slug('Dashboard won’t open'), 'dashboard-won-t-open');
  assert.equal(slug('Ready?'), 'ready');
});

test('a topic has its page, and the introduction is the front page', () => {
  assert.equal(docUrl('introduction'), '/docs/');
  assert.equal(docUrl('servers', 'remote-http'), '/docs/servers/#remote-http');
});

test('an example becomes a copy button, from the original’s markup and from Markdown', () => {
  const original = prepareArticle('<h1>A</h1><pre>mcpier undo &lt;id&gt;\nmcpier status</pre>', topics).html;
  const markdown = prepareArticle(
    '<h1>A</h1><pre><code class="language-powershell">mcpier undo &lt;id&gt;\nmcpier status\n</code></pre>',
    topics,
  ).html;
  assert.equal(markdown, original);
  assert.match(original, /<code>mcpier undo &lt;id&gt;\nmcpier status<\/code><svg/);
});

test('a link to a topic leads to its page, others stay, and an unknown topic stops the build', () => {
  const { html } = prepareArticle(
    '<p><a href="#docs/servers/remote-http">a</a><a href="#docs/introduction">b</a><a href="https://x.test/">c</a></p>',
    topics,
  );
  assert.equal(
    html,
    '<p><a href="/docs/servers/#remote-http">a</a><a href="/docs/">b</a><a href="https://x.test/">c</a></p>',
  );
  assert.throws(() => prepareArticle('<a href="#docs/nothing">a</a>', topics), /unknown topic/);
});

test('a table scrolls on its own, and sections are known to the search', () => {
  const article = prepareArticle(
    '<h1>A</h1><p>One</p><h2>B c</h2><table><tr><td>Two</td></tr></table>',
    topics,
  );
  assert.match(article.html, /<div class="table-wrap" tabindex="0"><table>/);
  assert.deepEqual(article.outline, [{ id: 'b-c', text: 'B c' }]);
  assert.deepEqual(article.parts, [
    { section: '', title: 'A', body: ' one' },
    { section: 'b-c', title: 'B c', body: ' two' },
  ]);
});
