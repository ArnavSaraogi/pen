import { PenError } from '../../platform/errors/index.js';
import { HTTP_STATUS, httpGet } from '../../platform/http/index.js';
import type {
    HasBranchParams,
    HasFileParams,
    ReadLatestReleaseParams,
    ReadRepositoryParams,
    Repository,
    RequestParams,
    TokenAccount,
    UnexpectedAnswerErrorParams,
} from './types.js';

const GITHUB_API = 'https://api.github.com';

/** gh reads the token from this variable, and it's also the token's name in secrets.json. */
export const TOKEN_VARIABLE = 'GH_TOKEN';

export const TOKEN_HELP =
    'Make a fine-grained token at https://github.com/settings/personal-access-tokens/new with read and write on Contents and Pull requests (and Workflows, if agents might edit GitHub Actions files), then run `pen setup`.';

export function request({ token, path }: RequestParams): Promise<Response> {
    return httpGet({
        url: `${GITHUB_API}${path}`,
        headers: {
            accept: 'application/vnd.github+json',
            ...(token === undefined ? {} : { authorization: `Bearer ${token}` }),
            'x-github-api-version': '2022-11-28',
            'user-agent': 'pen',
        },
        serviceName: 'GitHub',
    });
}

export function isTokenRefused(response: Response): boolean {
    return response.status === HTTP_STATUS.Unauthorized;
}

export function tokenRefusedError(response: Response): PenError {
    return new PenError({
        message: `GitHub refused the token (HTTP ${response.status}); it may have expired or been revoked.`,
        hint: TOKEN_HELP,
    });
}

export function unexpectedAnswerError({ response, what }: UnexpectedAnswerErrorParams): PenError {
    return new PenError({
        message: `GitHub answered HTTP ${response.status} when ${what}.`,
        hint: 'Try again in a minute.',
    });
}

export async function readTokenAccount(token: string): Promise<TokenAccount> {
    const response = await request({ token, path: '/user' });
    if (response.status === HTTP_STATUS.Unauthorized || response.status === HTTP_STATUS.Forbidden) {
        throw tokenRefusedError(response);
    }
    if (!response.ok) throw unexpectedAnswerError({ response, what: "looking up the token's account" });
    const body = (await response.json()) as { login: string };
    return { login: body.login, expires: response.headers.get('github-authentication-token-expiration') ?? undefined };
}

const REPO_NAME_PART = /^[A-Za-z0-9._-]+$/;

export async function readRepository({ token, repo }: ReadRepositoryParams): Promise<Repository> {
    const withoutSuffix = repo.replace(/\.git$/, '');
    const parts = withoutSuffix.split('/');
    if (parts.length > 2 || parts.some((part) => !REPO_NAME_PART.test(part))) {
        throw new PenError({
            message: `"${repo}" isn't a GitHub repo name.`,
            hint: 'Give it as owner/repo, or just repo for one in your account.',
        });
    }
    const fullName = parts.length === 2 ? withoutSuffix : `${(await readTokenAccount(token)).login}/${withoutSuffix}`;

    const response = await request({ token, path: `/repos/${fullName}` });
    if (isTokenRefused(response)) throw tokenRefusedError(response);
    if (response.status === HTTP_STATUS.NotFound || response.status === HTTP_STATUS.Forbidden) {
        throw new PenError({
            message: `can't find ${fullName} on GitHub, or the GitHub token can't reach it.`,
            hint: 'Check the name. A fine-grained token only reaches the repos chosen when it was made: edit it at https://github.com/settings/personal-access-tokens.',
        });
    }
    if (!response.ok) throw unexpectedAnswerError({ response, what: `looking up ${fullName}` });
    const body = (await response.json()) as { full_name: string; default_branch: string };
    return { fullName: body.full_name, defaultBranch: body.default_branch };
}

export async function hasBranch({ token, repo, branch }: HasBranchParams): Promise<boolean> {
    const response = await request({ token, path: `/repos/${repo}/branches/${encodeURIComponent(branch)}` });
    if (isTokenRefused(response)) throw tokenRefusedError(response);
    if (response.status === HTTP_STATUS.NotFound) return false;
    if (!response.ok) throw unexpectedAnswerError({ response, what: `looking up branch ${branch} of ${repo}` });
    return true;
}

export async function hasFile({ token, repo, branch, path }: HasFileParams): Promise<boolean> {
    const response = await request({
        token,
        path: `/repos/${repo}/contents/${path}?ref=${encodeURIComponent(branch)}`,
    });
    if (isTokenRefused(response)) throw tokenRefusedError(response);
    if (response.status === HTTP_STATUS.NotFound) return false;
    if (!response.ok) throw unexpectedAnswerError({ response, what: `looking for ${path} in ${repo}` });
    return true;
}

export async function readLatestRelease({ token, repo }: ReadLatestReleaseParams): Promise<string> {
    const response = await request({ token, path: `/repos/${repo}/releases/latest` });
    if (isTokenRefused(response)) throw tokenRefusedError(response);
    if (!response.ok) throw unexpectedAnswerError({ response, what: `looking up the latest release of ${repo}` });
    return ((await response.json()) as { tag_name: string }).tag_name;
}
