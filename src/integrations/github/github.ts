import { PenError } from '../../platform/errors/index.js';
import { HTTP_STATUS, httpGet } from '../../platform/http/index.js';
import type { RequestParams, TokenAccount, UnexpectedAnswerErrorParams } from './types.js';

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
