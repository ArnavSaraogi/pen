import { CLAUDE } from '../../modules/claude-in-pen/index.js';
import { openPenShell } from '../../modules/open-pen-shell/index.js';
import { printProgress } from './progress-messages.js';
import type { Command } from './types.js';

export const shellCommand: Command = {
    name: 'shell',
    usage: 'shell <name>',
    summary: `Open a shell in a pen's container, next to ${CLAUDE}`,
    details: ["It starts the container if it's stopped. You can open as many as you like."],
    positionals: { min: 1, max: 1 },
    run({ positionals }) {
        return openPenShell({ name: positionals[0] ?? '', onProgress: printProgress });
    },
};
