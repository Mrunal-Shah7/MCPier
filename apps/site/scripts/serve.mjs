// A small static server for the checks: the built site as nginx serves it, and the original page.
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

export const siteRoot = fileURLToPath(new URL('..', import.meta.url));
export const ORIGINAL = '/__original.html';

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css',
  '.js': 'text/javascript',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'text/xml',
};

/** The browser that is there: Edge on Windows, Chrome elsewhere (GitHub's machines have it). */
export const browserChannel = process.platform === 'win32' ? 'msedge' : 'chrome';

/** Serves `dist` on a free port of this computer. */
export async function serve() {
  const dist = join(siteRoot, 'dist');
  const server = createServer(async (request, response) => {
    const path = normalize(decodeURIComponent(new URL(request.url, 'http://localhost').pathname));
    const wanted =
      path.replaceAll('\\', '/') === ORIGINAL
        ? join(siteRoot, 'reference', 'MCPier-landing.html')
        : join(dist, /[\\/]$/.test(path) ? join(path, 'index.html') : path);
    try {
      const body = await readFile(wanted);
      response.writeHead(200, { 'content-type': TYPES[extname(wanted)] ?? 'application/octet-stream' });
      response.end(body);
    } catch {
      const body = await readFile(join(dist, '404.html')).catch(() => 'Not found');
      response.writeHead(404, { 'content-type': TYPES['.html'] });
      response.end(body);
    }
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return {
    origin: `http://127.0.0.1:${server.address().port}`,
    close: () => {
      server.closeAllConnections();
      return new Promise((resolve) => server.close(resolve));
    },
  };
}
