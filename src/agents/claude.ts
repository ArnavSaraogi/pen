// Everything specific to Claude Code lives here: the agent profile.

import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import type { Secrets } from '../config.js';
import { PenError } from '../errors.js';
import { isVerbose, redact } from '../run.js';

export const name = 'Claude';

// ---------------------------------------------------------------------------
// State

/** Claude's folder in each pen's folder on the machine: pens/<name>/claude. */
export const STATE_FOLDER = 'claude';
/** Where that folder is mounted in the pen, under the user's home. */
export const STATE_MOUNT = '.claude';
/** The variable that points Claude at it, so all its state (.claude.json included) stays there. */
export const STATE_VARIABLE = 'CLAUDE_CONFIG_DIR';

// ---------------------------------------------------------------------------
// Starting

/** The program's name in the tools volume's bin/. */
export const PROGRAM = 'claude';

/**
 * Claude's own variables in a pen: its folder (so all its state, .claude.json
 * included, stays in the pen's folder) and its updater off, since pen updates
 * the shared copy.
 */
export function env(home: string): Record<string, string> {
  return {
    [STATE_VARIABLE]: `${home}/${STATE_MOUNT}`,
    DISABLE_AUTOUPDATER: '1',
  };
}

/**
 * Arguments that start Claude without permission prompts: the flag, plus the
 * documented setting that skips the warning about it, passed on the command
 * line so nothing is written to Claude's folder.
 */
export function startArgs(chat: 'new' | 'continue' | 'pick'): string[] {
  const args = ['--dangerously-skip-permissions', '--settings', JSON.stringify({ skipDangerousModePermissionPrompt: true })];
  if (chat === 'continue') args.push('--continue');
  if (chat === 'pick') args.push('--resume');
  return args;
}

/**
 * Where Claude keeps the chats for a folder: projects/ in its own folder,
 * then the folder's path with every character but letters and digits as -.
 */
export function chatsFolder(stateDir: string, workspace: string): string {
  return join(stateDir, 'projects', workspace.replace(/[^a-zA-Z0-9]/g, '-'));
}

/**
 * Whether Claude has a chat to continue in the workspace. Without one,
 * `claude --continue` stops with "No conversation found to continue".
 * pen only looks at the file names: it never changes Claude's folder.
 */
export function hasChat(stateDir: string, workspace: string): boolean {
  try {
    return readdirSync(chatsFolder(stateDir, workspace)).some((file) => file.endsWith('.jsonl'));
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------------------
// Installing

export const PRODUCT = 'Claude Code';

/** The newest Claude Code release. npm's registry lists the same versions as the native installer. */
export async function latestVersion(): Promise<string> {
  const url = 'https://registry.npmjs.org/@anthropic-ai/claude-code/latest';
  if (isVerbose()) process.stderr.write(`> GET ${url}\n`);
  let response: Response;
  try {
    response = await fetch(url, { signal: AbortSignal.timeout(30_000) });
  } catch (error) {
    const cause = (error as Error & { cause?: Error }).cause?.message ?? (error as Error).message;
    throw new PenError(`couldn't check for a new Claude Code: ${redact(cause)}`, 'Check the network connection, then try again.');
  }
  if (!response.ok) throw new PenError(`couldn't check for a new Claude Code (HTTP ${response.status}).`, 'Try again in a minute.');
  const { version } = (await response.json()) as { version: string };
  if (!/^\d+\.\d+\.\d+/.test(version)) {
    throw new PenError(`npm reported an odd Claude Code version: ${version}`, 'Pens keep the current one. Run `pen update` again later.');
  }
  return version;
}

/**
 * Bash, run as root in a helper container with the tools volume at `root`,
 * that installs Claude Code `version` with the official installer as
 * `<root>/claude/<version>` and prints the version installed. The installer
 * works in a scratch home inside the volume, so the binary only has to be
 * renamed into place, and the scratch home (with the installer's own Claude
 * state) is deleted.
 */
export function installScript(root: string, version: string): string {
  return `
home=${root}/.install-home
rm -rf "$home" && mkdir -p "$home" ${root}/claude
curl -fsSL https://claude.ai/install.sh | HOME="$home" bash -s -- ${version} >&2
installed=$(basename "$(readlink "$home/.local/bin/claude")")
mv "$home/.local/share/claude/versions/$installed" "${root}/claude/$installed"
touch "${root}/claude/$installed"
rm -rf "$home"
echo "$installed"
`;
}

// ---------------------------------------------------------------------------
// Tokens

export const OAUTH_TOKEN = 'CLAUDE_CODE_OAUTH_TOKEN';
export const API_KEY = 'ANTHROPIC_API_KEY';
export const TOKEN_NAMES = [OAUTH_TOKEN, API_KEY] as const;
export type TokenName = (typeof TOKEN_NAMES)[number];

export const TOKEN_PROMPT = 'Claude token, from `claude setup-token` (or an Anthropic API key)';
export const TOKEN_HELP = 'Run `claude setup-token` on any machine where you use Claude, then `pen setup`.';

/** Which variable a token goes in, from its shape. */
export function tokenName(value: string): TokenName | undefined {
  if (value.startsWith('sk-ant-oat')) return OAUTH_TOKEN;
  if (value.startsWith('sk-ant-api')) return API_KEY;
  return undefined;
}

/** The Claude token in secrets.json, if there is one. */
export function token(secrets: Secrets): { name: TokenName; value: string } | undefined {
  for (const tokenName of TOKEN_NAMES) {
    const value = secrets[tokenName];
    if (value) return { name: tokenName, value };
  }
  return undefined;
}

export interface TokenCheck {
  ok: boolean;
  message: string;
  fix?: string;
}

/** Checks the token against the Anthropic API's model list, which costs nothing. */
export async function checkToken(secrets: Secrets): Promise<TokenCheck> {
  const found = token(secrets);
  if (!found) return { ok: false, message: 'no Claude token', fix: TOKEN_HELP };

  const headers: Record<string, string> = { 'anthropic-version': '2023-06-01' };
  if (found.name === OAUTH_TOKEN) headers.authorization = `Bearer ${found.value}`;
  else headers['x-api-key'] = found.value;

  const url = 'https://api.anthropic.com/v1/models?limit=1';
  if (isVerbose()) process.stderr.write(`> GET ${url}\n`);
  let response: Response;
  try {
    response = await fetch(url, { headers, signal: AbortSignal.timeout(30_000) });
  } catch (error) {
    const cause = (error as Error & { cause?: Error }).cause?.message ?? (error as Error).message;
    return { ok: false, message: `couldn't reach the Anthropic API: ${redact(cause)}`, fix: 'Check the network connection.' };
  }
  if (isVerbose()) process.stderr.write(`< ${response.status} ${response.statusText}\n`);
  if (response.ok) {
    const kind = found.name === OAUTH_TOKEN ? 'subscription token' : 'API key';
    return { ok: true, message: `Claude ${kind} works` };
  }
  if (response.status === 401 || response.status === 403) {
    return { ok: false, message: `the Anthropic API refused the Claude token (HTTP ${response.status})`, fix: TOKEN_HELP };
  }
  return {
    ok: false,
    message: `the Anthropic API answered HTTP ${response.status} when checking the Claude token`,
    fix: 'Try again in a minute.',
  };
}
