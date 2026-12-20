import { listPens } from '../../modules/list-pens/index.js';
import { PenState } from '../../modules/read-pen-status/index.js';
import { describeUnsavedWork } from '../../modules/count-unsaved-work/index.js';
import { ExitCode } from '../../platform/errors/index.js';
import { formatTable, formatTimeAgo, printMessage, printResult } from '../terminal/index.js';
import type { Command, FormatPenRowParams } from './types.js';

const HEADINGS = ['NAME', 'REPO', 'STATE', 'WORK', 'LAST USED'];

export function formatPenRow({ status, now }: FormatPenRowParams): readonly string[] {
    const { record, state, unsavedWork, unsavedWorkProblem } = status;
    let work = '-';
    if (unsavedWork !== undefined) work = describeUnsavedWork(unsavedWork);
    else if (unsavedWorkProblem !== undefined) work = "couldn't count";
    const used = state === PenState.Active ? 'now' : formatTimeAgo({ then: new Date(record.lastUsed), now });
    return [record.name, record.repo, state, work, used];
}

export const lsCommand: Command = {
    name: 'ls',
    usage: 'ls [--all]',
    summary: 'List pens with their state, unsaved work and when they were last used',
    details: ['--all also lists removed pens whose chats are kept.'],
    options: { all: { type: 'boolean' } },
    positionals: { min: 0, max: 0 },
    async run({ values }) {
        const { pens, hiddenCount, unreadable } = await listPens({ isRemovedIncluded: values.all === true });
        for (const { name, problem } of unreadable) printMessage(`pen: skipping ${name}: ${problem}`);
        for (const { record, unsavedWorkProblem } of pens) {
            if (unsavedWorkProblem !== undefined) {
                printMessage(`pen: couldn't count unsaved work in ${record.name}: ${unsavedWorkProblem}`);
            }
        }
        if (pens.length === 0 && hiddenCount === 0) printMessage('No pens yet. Make one with `pen new <repo> <name>`.');
        if (pens.length > 0) {
            const now = new Date();
            printResult(formatTable([HEADINGS, ...pens.map((status) => formatPenRow({ status, now }))]).join('\n'));
        }
        if (hiddenCount > 0) {
            printMessage(
                `${hiddenCount} removed pen${hiddenCount === 1 ? '' : 's'} with kept chats not shown: \`pen ls --all\` lists ${hiddenCount === 1 ? 'it' : 'them'}.`,
            );
        }
        return ExitCode.Success;
    },
};
