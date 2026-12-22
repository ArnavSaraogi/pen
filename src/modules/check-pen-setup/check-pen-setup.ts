import * as claude from '../../integrations/claude/index.js';
import * as docker from '../../integrations/docker/index.js';
import * as git from '../../integrations/git/index.js';
import * as github from '../../integrations/github/index.js';
import { PenError } from '../../platform/errors/index.js';
import { assertNever } from '../../platform/enums/index.js';
import { secretsFile } from '../../platform/paths/index.js';
import { BASE_IMAGE, PEN_USER, checkMachine, hasBaseImage } from '../base-image/index.js';
import { readConfig } from '../config/index.js';
import { checkDotfiles, findDotfiles } from '../dotfiles/index.js';
import { findInstalledClaudeVersion } from '../install-claude/index.js';
import {
    findClaudeToken,
    findGitHubToken,
    isSecretsFileReadableByOthers,
    readSecrets,
    type Secrets,
} from '../secrets/index.js';
import {
    CheckStatus,
    type CheckResult,
    type CheckPenSetupParams,
    type IsVersionAtLeastParams,
    type SetupCheck,
    type SetupFiles,
} from './types.js';

const MINIMUM_GIT = '2.36';
const MINIMUM_NODE = '22.12';
const INSTALL_HELP = 'The first pen does this, or run `pen update` now.';
const DOCKER_INSTALL = 'Install Docker Engine: https://docs.docker.com/engine/install/';

export function isVersionAtLeast({ version, minimum }: IsVersionAtLeastParams): boolean {
    const have = version.split('.').map((part) => Number.parseInt(part, 10) || 0);
    const need = minimum.split('.').map((part) => Number.parseInt(part, 10) || 0);
    for (let index = 0; index < Math.max(have.length, need.length); index++) {
        const difference = (have[index] ?? 0) - (need[index] ?? 0);
        if (difference !== 0) return difference > 0;
    }
    return true;
}

function failureFrom(error: unknown): CheckResult {
    if (!(error instanceof PenError)) throw error;
    return { status: CheckStatus.Failure, message: error.message, fix: error.hint };
}

export function checkThisMachine(): Promise<readonly CheckResult[]> {
    try {
        checkMachine();
    } catch (error) {
        return Promise.resolve([failureFrom(error)]);
    }
    return Promise.resolve([{ status: CheckStatus.Ok, message: `Linux x86_64, user ID ${PEN_USER.id}` }]);
}

async function checkBaseImage(): Promise<CheckResult> {
    if (await hasBaseImage()) return { status: CheckStatus.Ok, message: `base image ${BASE_IMAGE}` };
    return { status: CheckStatus.Warning, message: "the base image isn't downloaded yet", fix: INSTALL_HELP };
}

export async function checkDocker(): Promise<readonly CheckResult[]> {
    const status = await docker.readStatus();
    switch (status.access) {
        case docker.Access.Working:
            return [{ status: CheckStatus.Ok, message: `Docker ${status.version}` }, await checkBaseImage()];
        case docker.Access.NotInstalled:
            return [{ status: CheckStatus.Failure, message: "Docker isn't installed", fix: DOCKER_INSTALL }];
        case docker.Access.NeedsSudo:
            return [
                {
                    status: CheckStatus.Failure,
                    message: 'Docker needs sudo',
                    fix: 'Add yourself to the docker group (`sudo usermod -aG docker $USER`), then log out and back in.',
                },
            ];
        case docker.Access.NotRunning:
            return [
                {
                    status: CheckStatus.Failure,
                    message: "Docker isn't running",
                    fix: 'Start it with `sudo systemctl start docker`.',
                },
            ];
        case docker.Access.Broken:
            return [
                {
                    status: CheckStatus.Failure,
                    message: `Docker isn't working: ${status.error}`,
                    fix: DOCKER_INSTALL,
                },
            ];
        default:
            return assertNever(status);
    }
}

function checkGit(version: string | undefined): CheckResult {
    const fix = `Install git ${MINIMUM_GIT} or newer.`;
    if (version === undefined) return { status: CheckStatus.Failure, message: "git isn't installed", fix };
    if (!isVersionAtLeast({ version, minimum: MINIMUM_GIT })) {
        return { status: CheckStatus.Failure, message: `git ${version} is too old`, fix };
    }
    return { status: CheckStatus.Ok, message: `git ${version}` };
}

function checkNode(version: string): CheckResult {
    if (!isVersionAtLeast({ version, minimum: MINIMUM_NODE })) {
        return {
            status: CheckStatus.Failure,
            message: `Node ${version} is too old`,
            fix: `Install Node ${MINIMUM_NODE} or newer.`,
        };
    }
    return { status: CheckStatus.Ok, message: `Node ${version}` };
}

export async function checkPrograms(): Promise<readonly CheckResult[]> {
    return [checkGit(await git.findVersion()), checkNode(process.versions.node)];
}

export function checkClaudeInstall(): readonly CheckResult[] {
    const version = findInstalledClaudeVersion();
    if (version !== undefined) return [{ status: CheckStatus.Ok, message: `${claude.PRODUCT_NAME} ${version}` }];
    return [{ status: CheckStatus.Warning, message: `${claude.PRODUCT_NAME} isn't installed yet`, fix: INSTALL_HELP }];
}

async function checkGitHubToken(secrets: Secrets): Promise<CheckResult> {
    const token = findGitHubToken(secrets);
    if (token === undefined) return { status: CheckStatus.Failure, message: 'no GitHub token', fix: github.TOKEN_HELP };
    try {
        const account = await github.readTokenAccount(token);
        const expires = account.expires === undefined ? '' : `, expires ${account.expires}`;
        return { status: CheckStatus.Ok, message: `GitHub token works, for ${account.login}${expires}` };
    } catch (error) {
        return failureFrom(error);
    }
}

async function checkClaudeTokenWorks(secrets: Secrets): Promise<CheckResult> {
    const token = findClaudeToken(secrets);
    if (token === undefined) return { status: CheckStatus.Failure, message: 'no Claude token', fix: claude.TOKEN_HELP };
    try {
        await claude.checkToken(token);
    } catch (error) {
        return failureFrom(error);
    }
    switch (token.name) {
        case claude.TokenName.OauthToken:
            return { status: CheckStatus.Ok, message: 'Claude subscription token works' };
        case claude.TokenName.ApiKey:
            return { status: CheckStatus.Ok, message: 'Claude API key works' };
        default:
            return assertNever(token.name);
    }
}

export async function checkTokens({ secrets }: SetupFiles): Promise<readonly CheckResult[]> {
    if (secrets === undefined) return [];
    const results = await Promise.all([checkGitHubToken(secrets), checkClaudeTokenWorks(secrets)]);
    if (!isSecretsFileReadableByOthers()) return results;
    return [
        ...results,
        {
            status: CheckStatus.Failure,
            message: `${secretsFile()} can be read by other users`,
            fix: `Run \`chmod 600 ${secretsFile()}\`.`,
        },
    ];
}

export function checkDotfilesSetup({ config }: SetupFiles): readonly CheckResult[] {
    if (config === undefined) return [];
    const dotfiles = findDotfiles(config);
    if (dotfiles === undefined) {
        return [{ status: CheckStatus.Warning, message: 'no dotfiles folder (optional: `pen setup` adds one)' }];
    }
    try {
        checkDotfiles(dotfiles);
    } catch (error) {
        return [failureFrom(error)];
    }
    return [{ status: CheckStatus.Ok, message: `dotfiles: ${dotfiles.path}, installed with \`${dotfiles.install}\`` }];
}

const SETUP_CHECKS: readonly SetupCheck[] = [
    checkThisMachine,
    checkDocker,
    checkPrograms,
    checkClaudeInstall,
    checkTokens,
    checkDotfilesSetup,
];

export async function checkPenSetup({ onResult }: CheckPenSetupParams): Promise<readonly CheckResult[]> {
    const results: CheckResult[] = [];
    const report = (found: readonly CheckResult[]) => {
        for (const result of found) {
            results.push(result);
            onResult(result);
        }
    };
    let config;
    let secrets;
    try {
        config = readConfig();
    } catch (error) {
        report([failureFrom(error)]);
    }
    try {
        secrets = readSecrets();
    } catch (error) {
        report([failureFrom(error)]);
    }
    for (const check of SETUP_CHECKS) report(await check({ config, secrets }));
    return results;
}
