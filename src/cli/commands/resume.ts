import { CLAUDE, ChatMode } from '../../modules/claude-in-pen/index.js';
import { resumePen } from '../../modules/resume-pen/index.js';
import { openClaudeInTerminal } from './open-claude-in-terminal.js';
import { printProgress } from './progress-messages.js';
import { ArgumentKind } from '../arguments/index.js';
import type { Command } from './types.js';

export const resumeCommand: Command = {
    name: 'resume',
    usage: 'resume <name> [--pick]',
    summary: `Reopen ${CLAUDE} in a pen`,
    details: ['--pick lets you choose an older chat instead of the latest.'],
    options: { pick: { type: 'boolean' } },
    positionals: { min: 1, max: 1, kind: ArgumentKind.CurrentOrRemovedPen },
    async run({ positionals, values }) {
        const pen = await resumePen({ name: positionals[0] ?? '', onProgress: printProgress });
        return openClaudeInTerminal({ pen, chatMode: values.pick === true ? ChatMode.Pick : ChatMode.Continue });
    },
};
