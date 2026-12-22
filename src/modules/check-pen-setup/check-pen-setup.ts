import * as claude from '../../integrations/claude/index.js';
import * as docker from '../../integrations/docker/index.js';
import * as git from '../../integrations/git/index.js';
import * as github from '../../integrations/github/index.js';
import { assertNever } from '../../platform/enums/index.js';
import { PenError } from '../../platform/errors/index.js';
import { secretsFile } from '../../platform/paths/index.js';
import { BASE_IMAGE, PEN_USER, checkMachine, hasBaseImage } from '../base-image/index.js';
import { readConfig } from '../config/index.js';
import { checkDotfiles, findDotfiles } from '../dotfiles/index.js';
import { findErrorHint } from '../error-hints/index.js';
import { findInstalledClaudeVersion } from '../install-claude/index.js';
import {
    CLAUDE_TOKEN_HELP,
    GITHUB_TOKEN_HELP,
    findClaudeToken,
    findGitHubToken,
    isSecretsFileReadableByOthers,
    readSecrets,
    type Secrets,
} from '../secrets/index.js';
import {
    CheckStatus,
    type CheckPenSetupParams,
    type CheckResult,
    type CheckVersionParams,
    type IsVersionAtLeastParams,
    type ProblemParams,
    type SetupCheck,
} from './types.js';

const MINIMUM_GIT = '2.36';
const MINIMUM_NODE = '22.12';
const INSTALL_HELP = 'The first pen does this, or run `pen update` now.';
const DOCKER_INSTALL = 'Install Docker Engine: https://docs.docker.com/engine/install/';

function okResult(message: string): CheckResult {
    return { status: CheckStatus.Ok, message };
}

function warningResult(problem: ProblemParams): CheckResult {
    return { status: CheckStatus.Warning, ...problem };
}

function failureResult(problem: ProblemParams): CheckResult {
    return { status: CheckStatus.Failure, ...problem };
}

/** Reports an error as a failed check. */
async function runCheck(check: SetupCheck): Promise<readonly CheckResult[]> {
    try {
        return await check();
    } catch (error) {
        if (!(error instanceof PenError)) throw error;
        return [failureResult({ message: error.message, fix: findErrorHint(error) })];
    }
}

export function isVersionAtLeast({ version, minimum }: IsVersionAtLeastParams): boolean {
    const have = version.split('.').map((part) => Number.parseInt(part, 10) || 0);
    const need = minimum.split('.').map((part) => Number.parseInt(part, 10) || 0);
    for (let index = 0; index < Math.max(have.length, need.length); index++) {
        const difference = (have[index] ?? 0) - (need[index] ?? 0);
        if (difference !== 0) return difference > 0;
    }
    return true;
}

function checkThisMachine(): CheckResult {
    checkMachine();
    return okResult(`Linux x86_64, user ID ${PEN_USER.id}`);
}

async function checkDocker(): Promise<CheckResult> {
    const status = await docker.readStatus();
    switch (status.access) {
        case docker.Access.Working:
            return okResult(`Docker ${status.version}`);
        case docker.Access.NotInstalled:
            return failureResult({ message: "Docker isn't installed", fix: DOCKER_INSTALL });
        case docker.Access.NeedsSudo:
            return failureResult({
                message: 'Docker needs sudo',
                fix: 'Add yourself to the docker group (`sudo usermod -aG docker $USER`), then log out and back in.',
            });
        case docker.Access.NotRunning:
            return failureResult({
                message: "Docker isn't running",
                fix: 'Start it with `sudo systemctl start docker`.',
            });
        case docker.Access.Broken:
            return failureResult({ message: `Docker isn't working: ${status.error}`, fix: DOCKER_INSTALL });
        default:
            return assertNever(status);
    }
}

async function checkBaseImage(): Promise<CheckResult> {
    if (await hasBaseImage()) return okResult(`base image ${BASE_IMAGE}`);
    return warningResult({ message: "the base image isn't downloaded yet", fix: INSTALL_HELP });
}

function checkVersion({ program, version, minimum }: CheckVersionParams): CheckResult {
    const fix = `Install ${program} ${minimum} or newer.`;
    if (version === undefined) return failureResult({ message: `${program} isn't installed`, fix });
    if (isVersionAtLeast({ version, minimum })) return okResult(`${program} ${version}`);
    return failureResult({ message: `${program} ${version} is too old`, fix });
}

function checkClaudeInstall(): CheckResult {
    const version = findInstalledClaudeVersion();
    if (version !== undefined) return okResult(`${claude.PRODUCT_NAME} ${version}`);
    return warningResult({ message: `${claude.PRODUCT_NAME} isn't installed yet`, fix: INSTALL_HELP });
}

async function checkGitHubToken(secrets: Secrets): Promise<CheckResult> {
    const token = findGitHubToken(secrets);
    if (token === undefined) return failureResult({ message: 'no GitHub token', fix: GITHUB_TOKEN_HELP });
    const { login, expires } = await github.readTokenAccount(token);
    return okResult(`GitHub token works, for ${login}${expires === undefined ? '' : `, expires ${expires}`}`);
}

async function checkClaudeToken(secrets: Secrets): Promise<CheckResult> {
    const token = findClaudeToken(secrets);
    if (token === undefined) return failureResult({ message: 'no Claude token', fix: CLAUDE_TOKEN_HELP });
    await claude.checkToken(token);
    switch (token.name) {
        case claude.TokenName.OauthToken:
            return okResult('Claude subscription token works');
        case claude.TokenName.ApiKey:
            return okResult('Claude API key works');
        default:
            return assertNever(token.name);
    }
}

export async function checkTokens(): Promise<readonly CheckResult[]> {
    const secrets = readSecrets();
    const results = await Promise.all([
        runCheck(async () => [await checkGitHubToken(secrets)]),
        runCheck(async () => [await checkClaudeToken(secrets)]),
    ]);
    if (!isSecretsFileReadableByOthers()) return results.flat();
    const file = secretsFile();
    const fix = `Run \`chmod 600 ${file}\`.`;
    return [...results.flat(), failureResult({ message: `${file} can be read by other users`, fix })];
}

export function checkDotfilesSetup(): readonly CheckResult[] {
    const dotfiles = findDotfiles(readConfig());
    if (dotfiles === undefined) {
        return [warningResult({ message: 'no dotfiles folder (optional: `pen setup` adds one)' })];
    }
    checkDotfiles(dotfiles);
    return [okResult(`dotfiles: ${dotfiles.path}, installed with \`${dotfiles.install}\``)];
}

const SETUP_CHECKS: readonly SetupCheck[] = [
    () => [checkThisMachine()],
    async () => [await checkDocker()],
    async () => [await checkBaseImage()],
    async () => [checkVersion({ program: 'git', version: await git.findVersion(), minimum: MINIMUM_GIT })],
    () => [checkVersion({ program: 'Node', version: process.versions.node, minimum: MINIMUM_NODE })],
    () => [checkClaudeInstall()],
    checkTokens,
    checkDotfilesSetup,
];

export async function checkPenSetup({ onResult }: CheckPenSetupParams): Promise<readonly CheckResult[]> {
    const results: CheckResult[] = [];
    for (const check of SETUP_CHECKS) {
        for (const result of await runCheck(check)) {
            results.push(result);
            onResult(result);
        }
    }
    return results;
}
