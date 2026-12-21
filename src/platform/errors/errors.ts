import { ExitCode, type PenErrorParams, type UsageErrorParams } from './types.js';

export class PenError extends Error {
    readonly hint: string | undefined;
    readonly exitCode: ExitCode;

    constructor({ message, hint, exitCode = ExitCode.Failure }: PenErrorParams) {
        super(message);
        this.name = 'PenError';
        this.hint = hint;
        this.exitCode = exitCode;
    }
}

export class UsageError extends PenError {
    constructor({ message, hint = 'Run `pen --help` to see the commands and their options.' }: UsageErrorParams) {
        super({ message, hint, exitCode: ExitCode.Usage });
        this.name = 'UsageError';
    }
}
