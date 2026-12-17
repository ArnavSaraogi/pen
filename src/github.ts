import { PenError } from './errors.js';
import { isVerbose, redact } from './run.js';

const API = 'https://api.github.com';

export const TOKEN_HELP =
  'Make a fine-grained token at https://github.com/settings/personal-access-tokens/new with read and write on Contents and Pull requests (and Workflows, if agents might edit GitHub Actions files), then run `pen setup`.';

/** Calls the GitHub API, with the token if there is one. Returns the response for any HTTP status. */
export async function request(token: string | undefined, path: string): Promise<Response> {
  if (isVerbose()) process.stderr.write(`> GET ${API}${path}\n`);
  let response: Response;
  try {
    response = await fetch(`${API}${path}`, {
      headers: {
        accept: 'application/vnd.github+json',
        ...(token === undefined ? {} : { authorization: `Bearer ${token}` }),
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

export interface Repo {
  /** owner/repo, as GitHub spells it. */
  fullName: string;
  defaultBranch: string;
}

/** Splits `owner/repo`, or takes a bare `repo` as one in the token's account. */
export async function resolveRepo(token: string, input: string): Promise<Repo> {
  const parts = input.replace(/\.git$/, '').split('/');
  if (parts.length > 2 || parts.some((part) => !/^[A-Za-z0-9._-]+$/.test(part))) {
    throw new PenError(`"${input}" isn't a GitHub repo name.`, 'Give it as owner/repo, or just repo for one in your account.');
  }
  const fullName = parts.length === 2 ? input.replace(/\.git$/, '') : `${(await tokenAccount(token)).login}/${parts[0]}`;

  const response = await request(token, `/repos/${fullName}`);
  if (response.status === 401) throw refusedToken(response.status);
  if (response.status === 404 || response.status === 403) {
    throw new PenError(
      `can't find ${fullName} on GitHub, or the GitHub token can't reach it.`,
      'Check the name. A fine-grained token only reaches the repos chosen when it was made: edit it at https://github.com/settings/personal-access-tokens.',
    );
  }
  if (!response.ok) throw new PenError(`GitHub answered HTTP ${response.status} when looking up ${fullName}.`, 'Try again in a minute.');
  const body = (await response.json()) as { full_name: string; default_branch: string };
  return { fullName: body.full_name, defaultBranch: body.default_branch };
}

function contentsPath(repo: string, path: string, branch: string): string {
  return `/repos/${repo}/contents/${path}?ref=${encodeURIComponent(branch)}`;
}

/** Whether the branch exists on GitHub. */
export async function branchExists(token: string, repo: string, branch: string): Promise<boolean> {
  const response = await request(token, `/repos/${repo}/branches/${encodeURIComponent(branch)}`);
  if (response.status === 401) throw refusedToken(response.status);
  if (response.status === 404) return false;
  if (!response.ok) throw new PenError(`GitHub answered HTTP ${response.status} when looking up branch ${branch} of ${repo}.`, 'Try again in a minute.');
  return true;
}

/** Where a devcontainer config can be, in the order the devcontainer CLI looks. */
export const CONFIG_PATHS = ['.devcontainer/devcontainer.json', '.devcontainer.json'];

/** The path of the branch's devcontainer config, or undefined if it has none. One request per location. */
export async function findDevcontainerConfig(token: string, repo: string, branch: string): Promise<string | undefined> {
  for (const path of CONFIG_PATHS) {
    const response = await request(token, contentsPath(repo, path, branch));
    if (response.status === 401) throw refusedToken(response.status);
    if (response.ok) return path;
    if (response.status !== 404) {
      throw new PenError(`GitHub answered HTTP ${response.status} when looking for ${path} in ${repo}.`, 'Try again in a minute.');
    }
  }
  return undefined;
}

/** The tag of a public repo's latest release, like v2.108.0. */
export async function latestRelease(token: string | undefined, repo: string): Promise<string> {
  const response = await request(token, `/repos/${repo}/releases/latest`);
  if (response.status === 401) throw refusedToken(response.status);
  if (!response.ok) {
    throw new PenError(`GitHub answered HTTP ${response.status} when looking up the latest release of ${repo}.`, 'Try again in a minute.');
  }
  return ((await response.json()) as { tag_name: string }).tag_name;
}
