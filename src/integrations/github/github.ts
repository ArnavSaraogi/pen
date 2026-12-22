import { PenError } from '../../platform/errors/index.js';
import { HTTP_STATUS, httpGet } from '../../platform/http/index.js';
import { isJsonObject } from '../../platform/json-file/index.js';
import type {
    Answer,
    FindAnswerParams,
    HasBranchParams,
    ReadRepositoryParams,
    Repository,
    TokenAccount,
} from './types.js';

const GITHUB_API = 'https://api.github.com';
const RETRY_HINT = 'Try again in a minute.';

/** gh reads the token from this variable, and it's also the token's name in secrets.json. */
export const TOKEN_VARIABLE = 'GH_TOKEN';

export class TokenRefusedError extends PenError {
    constructor() {
        super({ message: 'GitHub refused the token; it may have expired or been revoked.' });
        this.name = 'TokenRefusedError';
    }
}

async function findAnswer({ token, path, action, missingStatuses }: FindAnswerParams): Promise<Answer | undefined> {
    const response = await httpGet({
        url: `${GITHUB_API}${path}`,
        headers: {
            accept: 'application/vnd.github+json',
            authorization: `Bearer ${token}`,
            'x-github-api-version': '2022-11-28',
            'user-agent': 'pen',
        },
        serviceName: 'GitHub',
    });
    if (response.status === HTTP_STATUS.Unauthorized) throw new TokenRefusedError();
    if (missingStatuses.includes(response.status)) return undefined;
    if (!response.ok) {
        throw new PenError({ message: `GitHub answered HTTP ${response.status} when ${action}.`, hint: RETRY_HINT });
    }
    const body: unknown = await response.json().catch(() => undefined);
    const readField = (name: string): string => {
        const value = isJsonObject(body) ? body[name] : undefined;
        if (typeof value === 'string') return value;
        throw new PenError({ message: `GitHub's answer has no "${name}" when ${action}.`, hint: RETRY_HINT });
    };
    return { headers: response.headers, readField };
}

export async function readTokenAccount(token: string): Promise<TokenAccount> {
    const answer = await findAnswer({
        token,
        path: '/user',
        action: "looking up the token's account",
        missingStatuses: [HTTP_STATUS.Forbidden],
    });
    if (answer === undefined) throw new TokenRefusedError();
    return {
        login: answer.readField('login'),
        expires: answer.headers.get('github-authentication-token-expiration') ?? undefined,
    };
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
    const answer = await findAnswer({
        token,
        path: `/repos/${fullName}`,
        action: `looking up ${fullName}`,
        missingStatuses: [HTTP_STATUS.NotFound, HTTP_STATUS.Forbidden],
    });
    if (answer === undefined) {
        throw new PenError({
            message: `can't find ${fullName} on GitHub, or the GitHub token can't reach it.`,
            hint: 'Check the name. A fine-grained token only reaches the repos chosen when it was made: edit it at https://github.com/settings/personal-access-tokens.',
        });
    }
    return { fullName: answer.readField('full_name'), defaultBranch: answer.readField('default_branch') };
}

export async function hasBranch({ token, repo, branch }: HasBranchParams): Promise<boolean> {
    const answer = await findAnswer({
        token,
        path: `/repos/${repo}/branches/${encodeURIComponent(branch)}`,
        action: `looking up branch ${branch} of ${repo}`,
        missingStatuses: [HTTP_STATUS.NotFound],
    });
    return answer !== undefined;
}
