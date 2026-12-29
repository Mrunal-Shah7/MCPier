import { OAUTH_SCRIPT_PATH, OAUTH_STYLE_PATH } from '@mcpier/shared';
import type { CallbackOutcome } from '../oauth/service.js';

/**
 * Headers of the OAuth callback page and its stylesheet: never cached, no referrer (the URL
 * held a code), no framing, and a policy that allows the gateway's own stylesheet and images (the
 * logo and favicon) and nothing else: the page has no script at all, but for the one of a finished
 * sign-in ({@link SIGNED_IN_PAGE_HEADERS}).
 */
export const OAUTH_PAGE_HEADERS: Readonly<Record<string, string>> = {
  'cache-control': 'no-store',
  'referrer-policy': 'no-referrer',
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY',
  'content-security-policy':
    "default-src 'none'; style-src 'self'; img-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
};

/** The same for the page of a finished sign-in, which may run the gateway's own script file. */
export const SIGNED_IN_PAGE_HEADERS: Readonly<Record<string, string>> = {
  ...OAUTH_PAGE_HEADERS,
  'content-security-policy': `${OAUTH_PAGE_HEADERS['content-security-policy']}; script-src 'self'`,
};

/**
 * Closes the window of a finished sign-in, once there was time to see that it worked (TR-099). Browsers
 * allow it for a window that the dashboard opened, not for one that came from a link in a chat or from the
 * terminal: that one stays, and the page says so.
 */
export const CALLBACK_SCRIPT = `setTimeout(() => window.close(), 1500);\n`;

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

type Mark = 'brand' | 'ok' | 'failed';

const MARKS: Record<Mark, string> = {
  brand: '<img class="mark brand" src="/logo.png" alt="" aria-hidden="true">',
  ok: '<div class="mark ok" aria-hidden="true">&#10003;</div>',
  failed: '<div class="mark failed" aria-hidden="true">&#10005;</div>',
};

/**
 * One centred card: a mark (the logo, a check or a cross), then the body. Static HTML with the
 * gateway's own stylesheet, and no script unless one is named; served with {@link OAUTH_PAGE_HEADERS}.
 */
export function statusPage(title: string, mark: Mark, body: string, script = ''): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="referrer" content="no-referrer">
<title>${escapeHtml(title)} · MCPier</title>
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="icon" href="/favicon.png" type="image/png">
<link rel="stylesheet" href="${OAUTH_STYLE_PATH}">${script}
</head>
<body>
<main class="card">
${MARKS[mark]}
${body}
</main>
</body>
</html>
`;
}

/**
 * The plain result page of `/oauth/callback`: "Signed in to <server>", or the reason it
 * failed and what to do next. Everything shown is escaped; nothing from the request URL (the
 * code, the state) is ever echoed.
 */
export function callbackPage(outcome: CallbackOutcome): string {
  if (outcome.ok) {
    return statusPage(
      `Signed in to ${outcome.server}`,
      'ok',
      `<p class="badge ok">Signed in</p>
<h1>Signed in to <span class="name">${escapeHtml(outcome.server)}</span></h1>
<p class="next">MCPier now connects to this server with your sign-in. The dashboard updates on its own, and an assistant can use it right away.</p>
<p class="close">This window closes by itself. If it stays open, you can close it.</p>`,
      `\n<script src="${OAUTH_SCRIPT_PATH}" defer></script>`,
    );
  }
  const heading = outcome.server ? `Sign-in to ${outcome.server} failed` : 'Sign-in failed';
  return statusPage(
    heading,
    'failed',
    `<p class="badge failed">Sign-in didn&#39;t finish</p>
<h1 class="failed">${escapeHtml(heading)}</h1>
<p class="reason">${escapeHtml(outcome.reason)}</p>
<p class="next">${escapeHtml(outcome.next)}</p>
<p class="close">You can close this tab.</p>`,
  );
}

/** The answer of the sign-in hand-off to a code that is unknown, used, expired or malformed. */
export const LINK_INVALID_PAGE = statusPage(
  'Link no longer valid',
  'brand',
  `<h1>This sign-in link is no longer valid.</h1>
<p class="next">Run it again in a terminal to open the dashboard:</p>
<pre>mcpier open</pre>`,
);

/** An in-chat sign-in link that is unknown, used or expired: one page for all of them. */
export const SIGN_IN_LINK_INVALID_PAGE = statusPage(
  'Link no longer valid',
  'brand',
  `<h1>This sign-in link is no longer valid.</h1>
<p class="next">Each link works once, for 10 minutes. Ask the assistant for a new one, or sign in from the MCPier dashboard:</p>
<pre>mcpier open</pre>`,
);

/** Static CSS with the dashboard's tokens (Sprint 7); light or dark from the system setting. */
export const CALLBACK_CSS = `:root {
  color-scheme: light dark;
  --bg: #f7f8fb;
  --tint: #ecebff;
  --panel: #ffffff;
  --panel-2: #f7f8fb;
  --border: #e5e7ed;
  --text: #181925;
  --muted: #686f82;
  --ok: #07845b;
  --ok-soft: #e8f8f1;
  --bad: #c03c49;
  --bad-soft: #ffecef;
}
@media (prefers-color-scheme: dark) {
  :root {
    --bg: #171821;
    --tint: #312e55;
    --panel: #1b1d27;
    --panel-2: #22242f;
    --border: #303341;
    --text: #f3f4fc;
    --muted: #a5abc0;
    --ok: #56ddb0;
    --ok-soft: #133d34;
    --bad: #ff929f;
    --bad-soft: #492631;
  }
}
* { box-sizing: border-box; }
body {
  margin: 0;
  min-height: 100vh;
  display: grid;
  place-items: center;
  padding: 16px;
  background: radial-gradient(ellipse at top, var(--tint), var(--bg) 70%);
  color: var(--text);
  font: 14px/1.5 "Segoe UI Variable", "Segoe UI", system-ui, sans-serif;
}
.card {
  width: 100%;
  max-width: 400px;
  padding: 30px;
  border: 1px solid var(--border);
  border-radius: 13px;
  background: var(--panel);
  text-align: center;
  box-shadow: 0 2px 4px rgb(31 35 64 / 2%), 0 1px 2px rgb(31 35 64 / 2%);
}
.mark {
  width: 44px;
  height: 44px;
  margin: 0 auto 14px;
  border-radius: 11px;
  display: grid;
  place-items: center;
  font-size: 20px;
  font-weight: 800;
}
.mark.brand { display: block; }
.mark.ok { background: var(--ok-soft); color: var(--ok); }
.mark.failed { background: var(--bad-soft); color: var(--bad); }
.badge {
  display: inline-block;
  margin: 0 0 10px;
  padding: 2px 10px;
  border-radius: 6px;
  font-size: 12px;
  font-weight: 600;
}
.badge.ok { background: var(--ok-soft); color: var(--ok); }
.badge.failed { background: var(--bad-soft); color: var(--bad); }
h1 { margin: 0 0 10px; font-size: 17px; font-weight: 600; line-height: 1.3; overflow-wrap: anywhere; }
h1.failed { color: var(--bad); }
.name, pre { font-family: "Cascadia Code", Consolas, ui-monospace, monospace; }
p { margin: 0 0 8px; overflow-wrap: anywhere; }
.next, .close { color: var(--muted); }
.close { margin-top: 14px; font-size: 12px; }
pre {
  margin: 12px 0 0;
  padding: 10px 14px;
  border: 1px solid var(--border);
  border-radius: 8px;
  background: var(--panel-2);
  font-size: 13px;
  text-align: left;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
`;
