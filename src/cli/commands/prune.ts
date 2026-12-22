import { KEEP_DAYS, purgeUnusedPens } from '../../modules/purge-unused-pens/index.js';
import { ExitCode } from '../../platform/errors/index.js';
import { printResult } from '../terminal/index.js';
import type { Command } from './types.js';

export const pruneCommand: Command = {
    name: 'prune',
    usage: 'prune',
    summary: `Purge removed pens not used for ${KEEP_DAYS} days`,
    details: ['pen also does this on its own, once a day.'],
    positionals: { min: 0, max: 0 },
    isDailyPurgeSkipped: true,
    async run() {
        const purged = await purgeUnusedPens({ keptNames: [], isAutomatic: false });
        printResult(purged.length > 0 ? `purged ${purged.join(', ')}` : 'Nothing to purge.');
        return ExitCode.Success;
    },
};
