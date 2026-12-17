// Everything specific to Claude Code lives here: the agent profile.

import type { Secrets } from '../config.js';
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
