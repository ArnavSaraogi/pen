import { PenError } from './errors.js';
import { isVerbose, redact } from './run.js';

const API = 'https://api.github.com';

export const TOKEN_HELP =
  'Make a fine-grained token at https://github.com/settings/personal-access-tokens/new with read and write on Contents and Pull requests (and Workflows, if agents might edit GitHub Actions files), then run `pen setup`.';

/** Calls the GitHub API with the token. Returns the response for any HTTP status. */
export async function request(token: string, path: string): Promise<Response> {
  if (isVerbose()) process.stderr.write(`> GET ${API}${path}\n`);
  let response: Response;
  try {
    response = await fetch(`${API}${path}`, {
      headers: {
        accept: 'application/vnd.github+json',
        authorization: `Bearer ${token}`,
        'x-github-api-version': '2022-11-28',
        'user-agent': 'pen',
      },
      signal: AbortSignal.timeout(30_000),
    });
  } catch (error) {
    const cause = (error as Error & { cause?: Error }).cause?.message ?? (error as Error).message;
    throw new PenError(`couldn't reach GitHub: ${redact(cause)}`, 'Check the network connection, then try again.');
  }
  if (isVerbose()) process.stderr.write(`< ${response.status} ${response.statusText}\n`);
  return response;
}

/** The error for a token GitHub refused. */
export function refusedToken(status: number): PenError {
  return new PenError(`GitHub refused the token (HTTP ${status}); it may have expired or been revoked.`, TOKEN_HELP);
}

export interface TokenAccount {
  login: string;
  /** When a fine-grained token expires, as GitHub reports it. */
  expires: string | undefined;
}

/** The account the token belongs to. */
export async function tokenAccount(token: string): Promise<TokenAccount> {
  const response = await request(token, '/user');
  if (response.status === 401 || response.status === 403) throw refusedToken(response.status);
  if (!response.ok) {
    throw new PenError(`GitHub answered HTTP ${response.status} when looking up the token's account.`, 'Try again in a minute.');
  }
  const body = (await response.json()) as { login: string };
  return { login: body.login, expires: response.headers.get('github-authentication-token-expiration') ?? undefined };
}
