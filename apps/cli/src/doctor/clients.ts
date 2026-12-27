// `doctor`'s client check (Sprint 10, decision 11): each recognised MCPier entry's state, from the
// shared client module the gateway's Clients page uses. Read-only: nothing is ever written, and
// nothing read from these files is printed except paths, entry names and the parse position (they
// may hold other servers' tokens).
import { existsSync } from 'node:fs';
import { dirname } from 'node:path';
import {
  documentFromBytes,
  entryStates,
  readClientDocument,
  recognise,
  targetFor,
  type ClientLocation,
} from '@mcpier/core';
import type { ClientEntrySpec, DoctorCheck } from '@mcpier/shared';
import { findCommand } from './find-command.js';

export interface ClientCheckInputs {
  /**
   * MCPier's entry for a client and profile now (the snippet generator), or why it cannot be told.
   * Undefined when this CLI does not know its own install: a bridge entry then only has to run a
   * node.exe and an MCPier script that exist.
   */
  expected: (client: ClientLocation['client'], profile: string) => ClientEntrySpec | string | undefined;
  profileExists: (profile: string) => boolean;
  env: NodeJS.ProcessEnv;
}

export function checkClient(location: ClientLocation, inputs: ClientCheckInputs): DoctorCheck {
  const base = { area: 'clients' as const, id: location.id };
  const target = targetFor(location);
  const apply = `mcpier apply ${location.client}`;
  const connect = `mcpier connect ${location.client}`;
  if (!existsSync(target.file)) {
    return {
      ...base,
      status: 'pass',
      message: existsSync(target.folder)
        ? `${location.label}: no config file at ${target.file} (not set up here).`
        : `${location.label}: not found (no config file at ${target.file}).`,
    };
  }
  let document;
  try {
    document = readClientDocument(target, inputs.env);
  } catch {
    document = documentFromBytes(target, undefined, false);
  }
  if (!document.parsed.ok) {
    const where = `line ${document.parsed.line}, column ${document.parsed.column}`;
    return {
      ...base,
      status: 'warn',
      message: `${location.label}: ${target.file} is not valid ${target.format === 'toml' ? 'TOML' : 'JSON'} (${where}).`,
      fix: `Open ${target.file} and fix ${where}; ${location.label} cannot read it either. MCPier never writes a file it cannot read.`,
    };
  }
  if (document.parsed.unsupported) {
    const own = inputs.expected(location.client, 'default');
    return {
      ...base,
      status: 'warn',
      message: `${location.label}: ${target.file}: ${document.parsed.unsupported}`,
      fix: `MCPier does not write this file. Add it yourself under "mcp", "servers": "mcpier": ${JSON.stringify(own && typeof own !== 'string' ? own.value : {})}.`,
    };
  }
  const recognised = recognise(document.parsed.entries);
  if (recognised.length === 0) {
    return {
      ...base,
      status: 'warn',
      message: `${location.label}: ${target.file} has no MCPier entry.`,
      fix: `Run "${apply}" to add it (it shows the change first), or "${connect}" to paste it yourself.`,
    };
  }
  const states = entryStates({
    recognised,
    expected: (profile) => {
      const expected = inputs.expected(location.client, profile);
      if (expected !== undefined) return expected;
      const entry = recognised.find((candidate) => candidate.profile === profile)?.value as
        { command?: unknown; args?: unknown } | undefined;
      const command = typeof entry?.command === 'string' ? entry.command : '';
      const args = Array.isArray(entry?.args)
        ? entry.args.filter((arg): arg is string => typeof arg === 'string')
        : [];
      const missing: string[] = [];
      if (!findCommand(command, inputs.env, dirname(target.file)))
        missing.push(`runs ${command}, which does not exist`);
      const script = args.find((arg) => /mcpier\.js$/i.test(arg));
      if (script && !existsSync(script)) missing.push(`points at ${script}, which does not exist`);
      if (missing.length > 0) return missing.join('; ');
      return { container: target.container, key: '', value: { command, args } };
    },
    profileExists: inputs.profileExists,
  });
  const outdated = states.filter((entry) => entry.state === 'outdated');
  if (outdated.length > 0) {
    const details = outdated.map((entry) => `entry "${entry.name}" ${entry.reasons.join('; ')}`).join('; ');
    const others = outdated
      .filter((entry) => entry.otherName)
      .map((entry) => ` --entry ${entry.name}`)
      .join('');
    return {
      ...base,
      status: 'warn',
      message: `${location.label}: ${target.file}: ${details}.`,
      fix: `Run "${apply}${others}": it previews the change (the entry is rewritten with this MCPier's command and port), backs the file up, then writes it. Or "${connect}" to paste it yourself.`,
    };
  }
  const names = states
    .filter((entry) => entry.state === 'set_up')
    .map((entry) => `"${entry.name}"`)
    .join(', ');
  return {
    ...base,
    status: 'pass',
    message: `${location.label}: MCPier entry ${names} in ${target.file} is set up.`,
  };
}
