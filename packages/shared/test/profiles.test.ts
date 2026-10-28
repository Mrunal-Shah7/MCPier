// Sprint 8: profiles in config. Reading them never invalidates the config; each problem names
// its JSON path, and only the broken part is ignored.
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_PROFILE,
  defaultConfig,
  profileEndpointPath,
  profileFromPath,
  profileNameProblem,
  ProfileCreateRequestSchema,
  resolveProfiles,
  validateConfig,
} from '../src/index.js';

const SERVERS = ['alpha', 'beta', 'gamma'];

describe('profiles in config.json', () => {
  it('a config without profiles loads unchanged, and the default config has none', () => {
    const result = validateConfig({ servers: [{ name: 'alpha', transport: 'stdio', command: 'x' }] });
    expect(result.ok).toBe(true);
    if (result.ok) expect('profiles' in result.config).toBe(false);
    expect('profiles' in defaultConfig()).toBe(false);
    expect(resolveProfiles(undefined, SERVERS)).toEqual({ profiles: [], problems: [] });
  });

  it('valid profiles load as written (descriptions kept, duplicates of a server counted once)', () => {
    const raw = [
      { name: 'work', description: 'Day job', servers: ['alpha', 'beta', 'alpha'] },
      { name: 'empty', servers: [] },
      { name: 'solo', servers: ['gamma'] },
    ];
    expect(validateConfig({ profiles: raw }).ok).toBe(true);
    expect(resolveProfiles(raw, SERVERS)).toEqual({
      profiles: [
        { name: 'work', description: 'Day job', servers: ['alpha', 'beta'] },
        { name: 'empty', servers: [] },
        { name: 'solo', servers: ['gamma'] },
      ],
      problems: [],
    });
  });

  it('a reserved name, a bad slug, a duplicate and an unknown server are each reported with a path', () => {
    const raw = [
      { name: 'default', servers: ['alpha'] },
      { name: 'Work Stuff', servers: ['alpha'] },
      { name: 'a__b', servers: [] },
      { name: 'work', servers: ['alpha', 'nope', 'beta'] },
      { name: 'work', servers: ['gamma'] },
    ];
    // The config itself stays valid: servers are never invalidated by a profile.
    expect(validateConfig({ servers: [], profiles: raw }).ok).toBe(true);
    const { profiles, problems } = resolveProfiles(raw, SERVERS);
    expect(profiles).toEqual([{ name: 'work', servers: ['alpha', 'beta'] }]);
    expect(problems).toEqual([
      expect.stringMatching(/^profiles\[0\]\.name: "default" is the built-in profile.*ignored$/),
      expect.stringMatching(/^profiles\[1\]\.name: must be a lowercase slug.*ignored$/),
      expect.stringMatching(/^profiles\[2\]\.name: must not contain "__".*ignored$/),
      'profiles[3].servers[1]: there is no server named "nope"; this name is ignored',
      expect.stringMatching(/^profiles\[4\]\.name: duplicates the name of profiles\[3\] \("work"\)/),
    ]);
  });

  it('wrong types make only that profile ignored', () => {
    const { profiles, problems } = resolveProfiles(
      [
        'work',
        { servers: ['alpha'] },
        { name: 'x', servers: 'alpha' },
        { name: 'y', description: 5, servers: [] },
        { name: 'ok', servers: ['beta'] },
      ],
      SERVERS,
    );
    expect(profiles).toEqual([{ name: 'ok', servers: ['beta'] }]);
    expect(problems.map((problem) => problem.split(':')[0])).toEqual([
      'profiles[0]',
      'profiles[1].name',
      'profiles[2].servers',
      'profiles[3].description',
    ]);
    expect(resolveProfiles({ work: [] }, SERVERS).problems).toEqual([
      'profiles: must be a list of profiles; every profile is ignored',
    ]);
  });

  it('profile names follow the server name rule, and "default" is reserved', () => {
    expect(profileNameProblem('work')).toBeUndefined();
    expect(profileNameProblem('a'.repeat(48))).toBeUndefined();
    expect(profileNameProblem('a'.repeat(49))).toMatch(/at most 48/);
    expect(profileNameProblem(DEFAULT_PROFILE)).toMatch(/built-in/);
    expect(profileNameProblem('Work')).toMatch(/lowercase slug/);
    expect(ProfileCreateRequestSchema.safeParse({ name: 'default' }).success).toBe(false);
    expect(ProfileCreateRequestSchema.parse({ name: 'work' })).toEqual({ name: 'work', servers: [] });
  });
});

describe('profile endpoint paths', () => {
  it('maps profiles to paths and back', () => {
    expect(profileEndpointPath()).toBe('/mcp');
    expect(profileEndpointPath('default')).toBe('/mcp');
    expect(profileEndpointPath('work')).toBe('/mcp/p/work');
    expect(profileFromPath('/mcp')).toEqual({ profile: 'default' });
    expect(profileFromPath('/mcp/p/default')).toEqual({ profile: 'default' });
    expect(profileFromPath('/mcp/p/work')).toEqual({ profile: 'work' });
  });

  it.each([
    '/mcp/',
    '/mcp/p',
    '/mcp/p/',
    '/mcp/p/Work',
    '/mcp/p/a%2Fb',
    '/mcp/p/work/',
    '/mcp/p/work/x',
    '/mcp/p/%77ork',
    '/mcp/p/a__b',
    '/mcp/x/work',
  ])('%s is not a profile path', (path) => {
    expect(profileFromPath(path)).toHaveProperty('problem');
  });
});
