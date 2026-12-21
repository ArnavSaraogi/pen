import { PenError } from '../../platform/errors/index.js';
import { Program, runProgram } from '../../platform/run-program/index.js';

export async function findVersion(): Promise<string | undefined> {
    try {
        const output = await runProgram({ program: Program.Git, args: ['--version'], isFailureAllowed: true });
        return output.exitCode === 0 ? /(\d+\.\d+(?:\.\d+)?)/.exec(output.stdout)?.[1] : undefined;
    } catch (error) {
        if (error instanceof PenError) return undefined;
        throw error;
    }
}
