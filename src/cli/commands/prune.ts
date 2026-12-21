import { KEEP_DAYS, purgeUnusedPens } from '../../modules/purge-unused-pens/index.js';
import { ExitCode } from '../../platform/errors/index.js';
import { printResult } from '../terminal/index.js';
import type { Command } from './types.js';

export const pruneCommand: Command = {
    name: 'prune',
    usage: 'prune',
    summary: `Purge removed pens not used for ${KEEP_DAYS} days`,
    details: [
        `Removed pens not used for more than ${KEEP_DAYS} days lose their chats and build log, as \`pen rm --purge\` would.`,
        'Any pen command does this at most once a day. Stopped pens are never purged.',
    ],
    positionals: { min: 0, max: 0 },
    isDailyPurgeSkipped: true,
    async run() {
        const purged = await purgeUnusedPens({ keptNames: [], isAutomatic: false });
        printResult(
            purged.length > 0
                ? `purged ${purged.join(', ')}`
                : `Nothing to purge: no removed pen has gone unused for ${KEEP_DAYS} days.`,
        );
        return ExitCode.Success;
    },
};
