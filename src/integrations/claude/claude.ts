import { PenError } from '../../platform/errors/index.js';
import { assertNever } from '../../platform/enums/index.js';
import { HTTP_STATUS, httpGet } from '../../platform/http/index.js';
import { TokenName, type FormatInstallScriptParams, type Token } from './types.js';

export const PRODUCT_NAME = 'Claude Code';

export const TOKEN_NAMES: readonly TokenName[] = [TokenName.OauthToken, TokenName.ApiKey];

export const TOKEN_HELP = 'Run `claude setup-token` on any machine where you use Claude, then `pen setup`.';

const ANTHROPIC_API_VERSION = '2023-06-01';

export function identifyToken(value: string): TokenName | undefined {
    if (value.startsWith('sk-ant-oat')) return TokenName.OauthToken;
    if (value.startsWith('sk-ant-api')) return TokenName.ApiKey;
    return undefined;
}

function authorizationHeaders(token: Token): Record<string, string> {
    switch (token.name) {
        case TokenName.OauthToken:
            return { authorization: `Bearer ${token.value}` };
        case TokenName.ApiKey:
            return { 'x-api-key': token.value };
        default:
            return assertNever(token.name);
    }
}

/** The model list checks a token without costing anything. */
export async function checkToken(token: Token): Promise<void> {
    const response = await httpGet({
        url: 'https://api.anthropic.com/v1/models?limit=1',
        headers: { 'anthropic-version': ANTHROPIC_API_VERSION, ...authorizationHeaders(token) },
        serviceName: 'the Anthropic API',
    });
    if (response.ok) return;
    if (response.status === HTTP_STATUS.Unauthorized || response.status === HTTP_STATUS.Forbidden) {
        throw new PenError({
            message: `the Anthropic API refused the Claude token (HTTP ${response.status})`,
            hint: TOKEN_HELP,
        });
    }
    throw new PenError({
        message: `the Anthropic API answered HTTP ${response.status} when checking the Claude token`,
        hint: 'Try again in a minute.',
    });
}

export const FOLDER_IN_HOME = '.claude';

export const PROGRAM = 'claude';

const RELEASE_VERSION = /^\d+\.\d+\.\d+$/;

/** npm's registry lists the same versions as Claude Code's native installer. */
export async function readLatestVersion(): Promise<string> {
    const response = await httpGet({
        url: 'https://registry.npmjs.org/@anthropic-ai/claude-code/latest',
        serviceName: "npm's registry, to check for a new Claude Code",
    });
    if (!response.ok) {
        throw new PenError({
            message: `couldn't check for a new Claude Code (HTTP ${response.status}).`,
            hint: 'Try again in a minute.',
        });
    }
    const { version } = (await response.json()) as { version: unknown };
    if (typeof version !== 'string' || !RELEASE_VERSION.test(version)) {
        throw new PenError({
            message: `npm reported an odd Claude Code version: ${String(version)}`,
            hint: 'Pens keep the current one. Run `pen update` again later.',
        });
    }
    return version;
}

export function formatInstallScript({ toolsFolder, version }: FormatInstallScriptParams): string {
    return `
home=${toolsFolder}/.install-home
rm -rf "$home" && mkdir -p "$home" ${toolsFolder}/claude
curl -fsSL https://claude.ai/install.sh | HOME="$home" bash -s -- ${version} >&2
installed=$(basename "$(readlink "$home/.local/bin/claude")")
mv "$home/.local/share/claude/versions/$installed" "${toolsFolder}/claude/$installed"
touch "${toolsFolder}/claude/$installed"
rm -rf "$home"
echo "$installed"
`;
}
