import { ClaudeWorkingError, StopPenOutcome, stopAllPens, stopPen } from '../../modules/stop-pen/index.js';
import { CLAUDE } from '../../modules/claude-in-pen/index.js';
import { ExitCode, UsageError } from '../../platform/errors/index.js';
import { assertNever } from '../../platform/enums/index.js';
import { printMessage, printResult } from '../terminal/index.js';
import { ArgumentKind } from '../arguments/index.js';
import type { Command } from './types.js';

export const stopCommand: Command = {
    name: 'stop',
    usage: 'stop <name> | --all [--force]',
    summary: 'Stop containers to free memory',
    details: [
        '--all stops every pen on this machine.',
        `It won't stop a pen while ${CLAUDE} is working in it, unless you add --force.`,
    ],
    options: { all: { type: 'boolean' }, force: { type: 'boolean' } },
    positionals: { min: 0, max: 1, kind: ArgumentKind.CurrentPen },
    async run({ positionals, values }) {
        const [name] = positionals;
        const isAll = values.all === true;
        const isForced = values.force === true;
        if (isAll === (name !== undefined)) {
            throw new UsageError({ message: 'give the name of a pen to stop, or --all, but not both.' });
        }
        if (name !== undefined) {
            const outcome = await stopPen({ name, isForced });
            switch (outcome) {
                case StopPenOutcome.Stopped:
                    printResult(`stopped ${name}`);
                    break;
                case StopPenOutcome.AlreadyStopped:
                    printResult(`${name} is already stopped.`);
                    break;
                case StopPenOutcome.Removed:
                    printResult(`${name} is removed.`);
                    break;
                default:
                    assertNever(outcome);
            }
            return ExitCode.Success;
        }
        const { stopped, working, busy } = await stopAllPens({ isForced });
        if (stopped.length > 0) printResult(`stopped ${stopped.join(', ')}`);
        else if (working.length === 0 && busy.length === 0) printResult('No pens are running.');
        if (busy.length > 0) printMessage(`skipped ${busy.join(', ')}: another pen command is working there.`);
        if (working.length > 0) throw new ClaudeWorkingError(working);
        return busy.length > 0 ? ExitCode.Failure : ExitCode.Success;
    },
};
