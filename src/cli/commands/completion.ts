import { ExitCode } from '../../platform/errors/index.js';
import { ZSH_FUNCTION } from '../completion/index.js';
import { printResult } from '../terminal/index.js';
import type { Command } from './types.js';

export const completionCommand: Command = {
    name: 'completion',
    usage: 'completion',
    summary: 'Print the zsh function for tab completion',
    details: ['Run `pen completion >> ~/.zshrc` once, then open a new terminal.'],
    positionals: { min: 0, max: 0 },
    isDailyPurgeSkipped: true,
    run() {
        printResult(ZSH_FUNCTION);
        return Promise.resolve(ExitCode.Success);
    },
};
