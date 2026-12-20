import { accessSync, constants, statSync } from 'node:fs';
import { join } from 'node:path';
import * as claude from '../../integrations/claude/index.js';
import * as devcontainer from '../../integrations/devcontainer/index.js';
import * as docker from '../../integrations/docker/index.js';
import * as git from '../../integrations/git/index.js';
import * as github from '../../integrations/github/index.js';
import { PenError } from '../../platform/errors/index.js';
import { assertNever } from '../../platform/enums/index.js';
import { secretsFile } from '../../platform/paths/index.js';
import { DEFAULT_DOTFILES_INSTALL, findDotfiles, readConfig } from '../config/index.js';
import { HELPER_VERSION, readToolVersions, toolsVolumeName } from '../tools-volume/index.js';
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
const DOCKER_INSTALL =
    'Install Docker Engine with the buildx and compose plugins: https://docs.docker.com/engine/install/';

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

export function checkPlatform(): Promise<readonly CheckResult[]> {
    const arch = process.arch === 'x64' ? 'x86_64' : process.arch;
    const supported = process.platform === 'linux' && (process.arch === 'x64' || process.arch === 'arm64');
    if (!supported) {
        return Promise.resolve([
            {
                status: CheckStatus.Failure,
                message: `${process.platform} ${arch} isn't supported`,
                fix: 'pen runs on Linux, on x86_64 or arm64.',
            },
        ]);
    }
    return Promise.resolve([{ status: CheckStatus.Ok, message: `Linux ${arch}` }]);
}

function checkDockerBuildx(version: string | undefined): CheckResult {
    if (version === undefined) {
        return { status: CheckStatus.Failure, message: "Docker's buildx plugin is missing", fix: DOCKER_INSTALL };
    }
    return { status: CheckStatus.Ok, message: `Docker buildx ${version}` };
}

function checkDockerCompose(version: string | undefined): CheckResult {
    if (version === undefined) {
        return { status: CheckStatus.Failure, message: "Docker's compose plugin is missing", fix: DOCKER_INSTALL };
    }
    return { status: CheckStatus.Ok, message: `Docker Compose ${version}` };
}

export async function checkDocker(): Promise<readonly CheckResult[]> {
    const versions = await docker.readVersions();
    switch (versions.access) {
        case docker.Access.Working:
            return [
                { status: CheckStatus.Ok, message: `Docker ${versions.server}, usable without sudo` },
                checkDockerBuildx(versions.buildx),
                checkDockerCompose(versions.compose),
            ];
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
                    message: `Docker isn't working: ${versions.error}`,
                    fix: DOCKER_INSTALL,
                },
            ];
        default:
            return assertNever(versions);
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

function checkDevcontainerCli(version: string | undefined): CheckResult {
    if (version === undefined) {
        return {
            status: CheckStatus.Failure,
            message: "the devcontainer CLI that comes with pen doesn't run",
            fix: 'Reinstall pen from its folder: `npm install && npm run build`.',
        };
    }
    return { status: CheckStatus.Ok, message: `devcontainer CLI ${version}` };
}

export async function checkPrograms(): Promise<readonly CheckResult[]> {
    const [gitVersion, devcontainerVersion] = await Promise.all([git.findVersion(), devcontainer.findVersion()]);
    return [checkGit(gitVersion), checkNode(process.versions.node), checkDevcontainerCli(devcontainerVersion)];
}

export async function checkToolsVolume(): Promise<readonly CheckResult[]> {
    let versions;
    try {
        versions = await readToolVersions();
    } catch (error) {
        const failure = failureFrom(error);
        return [{ ...failure, message: `couldn't read the ${toolsVolumeName()} volume: ${failure.message}` }];
    }
    if (versions?.claudeCode === undefined || versions.gh === undefined) {
        return [
            {
                status: CheckStatus.Warning,
                message: `${claude.PRODUCT_NAME} and gh for pens aren't installed yet`,
                fix: 'pen installs them with the first pen, or run `pen update` now.',
            },
        ];
    }
    const results: CheckResult[] = [
        {
            status: CheckStatus.Ok,
            message: `pens use ${claude.PRODUCT_NAME} ${versions.claudeCode} and gh ${versions.gh} (from the ${toolsVolumeName()} volume)`,
        },
    ];
    if (versions.helper !== HELPER_VERSION) {
        results.push({
            status: CheckStatus.Warning,
            message: "pen's helper in pens is out of date",
            fix: 'Run `pen update`.',
        });
    }
    return results;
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

function isFile(path: string): boolean {
    try {
        return statSync(path).isFile();
    } catch {
        return false;
    }
}

function isFolder(path: string): boolean {
    try {
        return statSync(path).isDirectory();
    } catch {
        return false;
    }
}

function isExecutable(path: string): boolean {
    try {
        accessSync(path, constants.X_OK);
        return true;
    } catch {
        return false;
    }
}

export function checkDotfiles({ config }: SetupFiles): Promise<readonly CheckResult[]> {
    if (config === undefined) return Promise.resolve([]);
    const dotfiles = findDotfiles(config);
    if (dotfiles === undefined) {
        return Promise.resolve([
            {
                status: CheckStatus.Warning,
                message: 'no dotfiles folder, so pens get plain Claude',
                fix: 'Optional: run `pen setup` to add one.',
            },
        ]);
    }
    if (!isFolder(dotfiles.path)) {
        return Promise.resolve([
            {
                status: CheckStatus.Failure,
                message: `the dotfiles folder ${dotfiles.path} doesn't exist`,
                fix: 'Run `pen setup` to change it, or create the folder.',
            },
        ]);
    }
    const script = dotfiles.install.trim().split(/\s+/)[0] ?? '';
    const scriptPath = join(dotfiles.path, script);
    if (!isFile(scriptPath)) {
        const isCommand = dotfiles.install !== DEFAULT_DOTFILES_INSTALL && !script.includes('/');
        if (isCommand) {
            return Promise.resolve([
                {
                    status: CheckStatus.Ok,
                    message: `dotfiles: ${dotfiles.path}, installed with \`${dotfiles.install}\``,
                },
            ]);
        }
        return Promise.resolve([
            {
                status: CheckStatus.Failure,
                message: `the dotfiles folder has no ${script}`,
                fix: `Add an install script at ${scriptPath}, or set "dotfiles.install" in config.json.`,
            },
        ]);
    }
    if (!isExecutable(scriptPath)) {
        return Promise.resolve([
            {
                status: CheckStatus.Failure,
                message: `${scriptPath} isn't executable`,
                fix: `Run \`chmod +x ${scriptPath}\`.`,
            },
        ]);
    }
    return Promise.resolve([
        { status: CheckStatus.Ok, message: `dotfiles: ${dotfiles.path}, installed with ${dotfiles.install}` },
    ]);
}

const SETUP_CHECKS: readonly SetupCheck[] = [
    checkPlatform,
    checkDocker,
    checkPrograms,
    checkToolsVolume,
    checkTokens,
    checkDotfiles,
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
