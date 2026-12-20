import { PenError } from '../../platform/errors/index.js';
import { Program, runProgram, type ProgramOutput } from '../../platform/run-program/index.js';
import { Access, type Versions } from './types.js';

function versionIn(text: string): string | undefined {
    return /(\d+\.\d+(?:\.\d+)?)/.exec(text)?.[1];
}

async function runDockerForCheck(args: readonly string[]): Promise<ProgramOutput | undefined> {
    try {
        return await runProgram({ program: Program.Docker, args, isFailureAllowed: true });
    } catch (error) {
        if (error instanceof PenError) return undefined;
        throw error;
    }
}

export async function readVersions(): Promise<Versions> {
    const server = await runDockerForCheck(['version', '--format', '{{.Server.Version}}']);
    if (!server) return { access: Access.NotInstalled };
    if (server.exitCode !== 0) {
        const error = server.stderr.toLowerCase();
        if (error.includes('permission denied')) return { access: Access.NeedsSudo };
        if (error.includes('cannot connect')) return { access: Access.NotRunning };
        return { access: Access.Broken, error: server.stderr.trim() };
    }
    const [buildx, compose] = await Promise.all([
        runDockerForCheck(['buildx', 'version']),
        runDockerForCheck(['compose', 'version', '--short']),
    ]);
    return {
        access: Access.Working,
        server: server.stdout.trim(),
        buildx: buildx?.exitCode === 0 ? versionIn(buildx.stdout) : undefined,
        compose: compose?.exitCode === 0 ? versionIn(compose.stdout) : undefined,
    };
}
