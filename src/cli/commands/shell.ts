import { openPenShell } from '../../modules/open-pen-shell/index.js';
import { printProgress } from './progress-messages.js';
import { ArgumentKind } from '../arguments/index.js';
import type { Command } from './types.js';

export const shellCommand: Command = {
    name: 'shell',
    usage: 'shell <name>',
    summary: 'Open a shell in a pen',
    details: ["It starts the container if it's stopped. You can open as many as you like."],
    positionals: { min: 1, max: 1, kind: ArgumentKind.CurrentPen },
    run({ positionals }) {
        return openPenShell({ name: positionals[0] ?? '', onProgress: printProgress });
    },
};
