import { execFileSync } from 'node:child_process';
import { currentVersion } from '../lib/site.js';

/** Which commit the site was built from. The server takes nothing without this file. */
export async function GET(): Promise<Response> {
  const commit =
    process.env.GITHUB_SHA ?? execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
  return Response.json({ commit, version: await currentVersion() });
}
