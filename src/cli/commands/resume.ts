import { CLAUDE, ChatMode } from '../../modules/claude-in-pen/index.js';
import { resumePen } from '../../modules/resume-pen/index.js';
import { openClaudeInTerminal } from './open-claude-in-terminal.js';
import { printProgress } from './progress-messages.js';
import type { Command } from './types.js';

export const resumeCommand: Command = {
    name: 'resume',
    usage: 'resume <name> [--pick]',
    summary: `Open ${CLAUDE} in a pen again, continuing the latest chat`,
    details: [
        'It rebuilds whatever is missing first: starts a stopped container, or clones and builds a removed pen again.',
        '--pick lets you choose an older chat instead of the latest.',
    ],
    options: { pick: { type: 'boolean' } },
    positionals: { min: 1, max: 1 },
    async run({ positionals, values }) {
        const started = await resumePen({ name: positionals[0] ?? '', onProgress: printProgress });
        return openClaudeInTerminal({ started, chatMode: values.pick === true ? ChatMode.Pick : ChatMode.Continue });
    },
};
