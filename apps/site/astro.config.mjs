import { satteri } from '@astrojs/markdown-satteri';
import { defineConfig } from 'astro/config';

export default defineConfig({
  site: 'https://mcpier.mrunal.tech',
  trailingSlash: 'always',
  // The original's markup is kept as it is, white space included.
  compressHTML: false,
  build: { format: 'directory', inlineStylesheets: 'never' },
  // Typographic replacements would turn the `--` of commands into a dash.
  markdown: { processor: satteri({ features: { smartPunctuation: false } }), syntaxHighlight: false },
  server: { host: '127.0.0.1', port: 47820 },
});
