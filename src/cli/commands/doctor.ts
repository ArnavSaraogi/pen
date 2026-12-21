import { CheckStatus, checkPenSetup, type CheckResult } from '../../modules/check-pen-setup/index.js';
import { ExitCode } from '../../platform/errors/index.js';
import { assertNever } from '../../platform/enums/index.js';
import { printResult } from '../terminal/index.js';
import type { Command } from './types.js';

function markFor(status: CheckStatus): string {
    switch (status) {
        case CheckStatus.Ok:
            return '✓';
        case CheckStatus.Warning:
            return '!';
        case CheckStatus.Failure:
            return '✗';
        default:
            return assertNever(status);
    }
}

function printCheckResult(result: CheckResult): void {
    printResult(`${markFor(result.status)} ${result.message}`);
    if (result.fix !== undefined && result.status !== CheckStatus.Ok) printResult(`  ${result.fix}`);
}

export const doctorCommand: Command = {
    name: 'doctor',
    usage: 'doctor',
    summary: 'Check everything pen needs, and say how to fix what is wrong',
    positionals: { min: 0, max: 0 },
    async run() {
        const results = await checkPenSetup({ onResult: printCheckResult });
        const failures = results.filter((result) => result.status === CheckStatus.Failure).length;
        printResult(failures === 0 ? '\nAll good.' : `\n${failures} problem${failures === 1 ? '' : 's'} to fix.`);
        return failures === 0 ? ExitCode.Success : ExitCode.Failure;
    },
};
