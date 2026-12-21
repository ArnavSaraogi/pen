import { PenError } from '../../platform/errors/index.js';
import { Program, RunError, runProgram } from '../../platform/run-program/index.js';
import type {
    CloneRepositoryParams,
    CredentialEnvironmentParams,
    Identity,
    RunHostGitParams,
    Setting,
} from './types.js';

const TOKEN_CREDENTIAL_HELPER =
    '!f() { test "$1" = get && echo username=x-access-token && echo "password=$GH_TOKEN"; }; f';

/** An empty helper clears the helpers set in your own git config. */
export function credentialEnvironment({
    token,
    extraSettings = [],
}: CredentialEnvironmentParams): Record<string, string> {
    const settings: readonly Setting[] = [
        { key: 'credential.https://github.com.helper', value: '' },
        { key: 'credential.https://github.com.helper', value: TOKEN_CREDENTIAL_HELPER },
        ...extraSettings,
    ];
    const environment: Record<string, string> = { GIT_CONFIG_COUNT: String(settings.length), GIT_TERMINAL_PROMPT: '0' };
    settings.forEach(({ key, value }, index) => {
        environment[`GIT_CONFIG_KEY_${index}`] = key;
        environment[`GIT_CONFIG_VALUE_${index}`] = value;
    });
    if (token !== undefined) environment.GH_TOKEN = token;
    return environment;
}

export function repositoryUrl(repo: string): string {
    return `https://github.com/${repo}.git`;
}

export async function cloneRepository({ token, repo, branch, folder }: CloneRepositoryParams): Promise<void> {
    try {
        await runProgram({
            program: Program.Git,
            args: ['clone', '--filter=blob:none', '--branch', branch, '--', repositoryUrl(repo), folder],
            env: credentialEnvironment({ token }),
        });
    } catch (error) {
        if (error instanceof RunError) {
            throw new PenError({ message: `couldn't clone ${repo} (${branch}): ${error.message}`, hint: error.hint });
        }
        throw error;
    }
}

/**
 * `core.fsmonitor=false` stops repo config written in the pen from running programs on the machine,
 * and GIT_OPTIONAL_LOCKS=0 keeps `git status` from taking locks Claude might need.
 */
export async function runHostGit({ args, folder }: RunHostGitParams): Promise<string> {
    const output = await runProgram({
        program: Program.Git,
        args: ['-c', 'core.fsmonitor=false', ...args],
        cwd: folder,
        env: { GIT_OPTIONAL_LOCKS: '0' },
    });
    return output.stdout;
}

export async function findCurrentBranch(folder: string): Promise<string | undefined> {
    try {
        const branch = (await runHostGit({ args: ['symbolic-ref', '--quiet', '--short', 'HEAD'], folder })).trim();
        return branch === '' ? undefined : branch;
    } catch (error) {
        if (error instanceof RunError) return undefined;
        throw error;
    }
}

export async function findHostIdentity(): Promise<Identity | undefined> {
    const readSetting = async (key: string) =>
        (
            await runProgram({ program: Program.Git, args: ['config', '--get', key], isFailureAllowed: true })
        ).stdout.trim();
    const [name, email] = await Promise.all([readSetting('user.name'), readSetting('user.email')]);
    return name !== '' && email !== '' ? { name, email } : undefined;
}

export async function findVersion(): Promise<string | undefined> {
    try {
        const output = await runProgram({ program: Program.Git, args: ['--version'], isFailureAllowed: true });
        return output.exitCode === 0 ? /(\d+\.\d+(?:\.\d+)?)/.exec(output.stdout)?.[1] : undefined;
    } catch (error) {
        if (error instanceof PenError) return undefined;
        throw error;
    }
}
