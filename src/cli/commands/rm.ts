import { CLAUDE } from '../../modules/claude-in-pen/index.js';
import { RemovePenOutcome, removePen } from '../../modules/remove-pen/index.js';
import { ExitCode } from '../../platform/errors/index.js';
import { assertNever } from '../../platform/enums/index.js';
import { printResult } from '../terminal/index.js';
import type { Command } from './types.js';

export const rmCommand: Command = {
    name: 'rm',
    usage: 'rm <name> [--force] [--purge]',
    summary: "Delete a pen's containers, image and clone, keeping its chats",
    details: [
        `It won't while ${CLAUDE} is working, or while there's work that isn't on GitHub, unless you add --force.`,
        '--purge deletes everything, chats and build log included.',
    ],
    options: { force: { type: 'boolean' }, purge: { type: 'boolean' } },
    positionals: { min: 1, max: 1 },
    async run({ positionals, values }) {
        const name = positionals[0] ?? '';
        const outcome = await removePen({ name, isForced: values.force === true, isPurged: values.purge === true });
        switch (outcome) {
            case RemovePenOutcome.Removed:
                printResult(
                    `removed ${name}. Its chats are kept: \`pen resume ${name}\` brings it back, \`pen rm ${name} --purge\` deletes them.`,
                );
                break;
            case RemovePenOutcome.AlreadyRemoved:
                printResult(`${name} is already removed. Its chats are kept; \`pen rm ${name} --purge\` deletes them.`);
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
