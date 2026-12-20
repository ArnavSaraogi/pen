import { TOOL_NAMES, updateTools } from '../../modules/tools-volume/index.js';
import { findGitHubToken, readSecrets } from '../../modules/secrets/index.js';
import { ExitCode } from '../../platform/errors/index.js';
import { printResult } from '../terminal/index.js';
import { printProgress } from './progress-messages.js';
import type { Command } from './types.js';

export const updateCommand: Command = {
    name: 'update',
    usage: 'update',
    summary: `Update the ${Object.values(TOOL_NAMES).join(' and ')} that pens use`,
    details: [
        'Pens pick up the new versions the next time Claude starts. This also happens on',
        'its own, at most once a day, when pen starts Claude.',
    ],
    positionals: { min: 0, max: 0 },
    async run() {
        const updates = await updateTools({ githubToken: findGitHubToken(readSecrets()), onProgress: printProgress });
        for (const { tool, from, to } of updates) {
            const name = TOOL_NAMES[tool];
            printResult(from === to ? `${name} ${to} (already the newest)` : `${name} ${from ?? '(none)'} -> ${to}`);
        }
        return ExitCode.Success;
    },
};
