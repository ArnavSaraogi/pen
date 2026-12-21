import { Program, runProgram } from '../../platform/run-program/index.js';

export async function findVersion(): Promise<string | undefined> {
    try {
        const output = await runProgram({ program: Program.Devcontainer, args: ['--version'], isFailureAllowed: true });
        return output.exitCode === 0 ? output.stdout.trim() : undefined;
    } catch {
        return undefined;
    }
}
