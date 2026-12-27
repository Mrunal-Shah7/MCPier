/* global topics */
// Runs in the landing page's head: until change 036 the documentation was behind `/#docs/<topic>/<section>`.
// `topics` comes from the build. A topic that does not exist opened the introduction, and still does.
if (location.hash === '#docs' || location.hash.startsWith('#docs/')) {
  const [, topic = '', section] = location.hash.slice(1).split('/');
  const known = topics.includes(topic);
  const page = known && topic !== 'introduction' ? `/docs/${topic}/` : '/docs/';
  location.replace(page + (known && section ? `#${section}` : ''));
}
