import { updateBaseImage } from '../../modules/base-image/index.js';
import { CLAUDE_PRODUCT } from '../../modules/claude-in-pen/index.js';
import { updateClaude } from '../../modules/install-claude/index.js';
import { ExitCode } from '../../platform/errors/index.js';
import { printResult } from '../terminal/index.js';
import { printProgress } from './progress-messages.js';
import type { Command } from './types.js';

export const updateCommand: Command = {
    name: 'update',
    usage: 'update',
    summary: `Update ${CLAUDE_PRODUCT} and the base image for new pens`,
    positionals: { min: 0, max: 0 },
    async run() {
        const { isChanged } = await updateBaseImage({ onProgress: printProgress });
        const { from, to } = await updateClaude({ onProgress: printProgress });
        printResult(isChanged ? 'base image updated' : 'base image (already the newest)');
        printResult(
            from === to
                ? `${CLAUDE_PRODUCT} ${to} (already the newest)`
                : `${CLAUDE_PRODUCT} ${from ?? '(none)'} -> ${to}`,
        );
        return ExitCode.Success;
    },
};
