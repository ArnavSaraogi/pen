import { CLAUDE } from '../../modules/claude-in-pen/index.js';
import { RemovePenOutcome, removePen } from '../../modules/remove-pen/index.js';
import { ExitCode } from '../../platform/errors/index.js';
import { assertNever } from '../../platform/enums/index.js';
import { printResult } from '../terminal/index.js';
import { ArgumentKind } from '../arguments/index.js';
import type { Command } from './types.js';

export const rmCommand: Command = {
    name: 'rm',
    usage: 'rm <name> [--force] [--purge]',
    summary: 'Remove a pen, keeping its chats',
    details: [
        `It won't while ${CLAUDE} is working, or while there's work that isn't on GitHub, unless you add --force.`,
        '--purge deletes everything, chats included.',
    ],
    options: { force: { type: 'boolean' }, purge: { type: 'boolean' } },
    positionals: { min: 1, max: 1, kind: ArgumentKind.CurrentOrRemovedPen },
    async run({ positionals, values }) {
        const name = positionals[0] ?? '';
        const outcome = await removePen({ name, isForced: values.force === true, isPurged: values.purge === true });
        const chatsKept = `(chats kept, delete them with \`pen rm ${name} --purge\`)`;
        switch (outcome) {
            case RemovePenOutcome.Removed:
                printResult(`removed ${name} ${chatsKept}`);
                break;
            case RemovePenOutcome.AlreadyRemoved:
                printResult(`${name} is already removed ${chatsKept}`);
                break;
            case RemovePenOutcome.Purged:
                printResult(`purged ${name}`);
                break;
            default:
                assertNever(outcome);
        }
        return ExitCode.Success;
    },
};
