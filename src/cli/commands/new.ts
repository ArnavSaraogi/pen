import { CreatePenOutcome, createPen } from '../../modules/create-pen/index.js';
import { CLAUDE, ChatMode } from '../../modules/claude-in-pen/index.js';
import { ExitCode } from '../../platform/errors/index.js';
import { assertNever } from '../../platform/enums/index.js';
import { listenForSignals, printMessage } from '../terminal/index.js';
import { openClaudeInTerminal } from './open-claude-in-terminal.js';
import { printProgress } from './progress-messages.js';
import type { Command } from './types.js';

export const newCommand: Command = {
    name: 'new',
    usage: 'new <repo> <name> [--from <branch>]',
    summary: `Create a pen and open ${CLAUDE} in it`,
    details: [
        "<repo> is owner/repo on GitHub, or just repo for one in the GitHub token's account.",
        '<name> is lowercase letters, digits and dashes, starting with a letter.',
        '--from <branch> starts from that branch instead of the default one.',
    ],
    options: { from: { type: 'string' } },
    positionals: { min: 2, max: 2 },
    async run({ positionals, values }) {
        const [repo = '', name = ''] = positionals;
        const fromBranch = typeof values.from === 'string' ? values.from : undefined;
        const interruption = listenForSignals(['SIGINT', 'SIGHUP']);
        let result;
        try {
            result = await createPen({
                repo,
                name,
                fromBranch,
                signal: interruption.signal,
                onProgress: printProgress,
            });
        } finally {
            interruption.stop();
        }
        switch (result.outcome) {
            case CreatePenOutcome.Interrupted:
                printMessage(
                    `\npen new was interrupted, so ${name} isn't finished. Run \`pen resume ${name}\` to finish it, or \`pen rm ${name} --purge\` to remove it.`,
                );
                return ExitCode.Interrupted;
            case CreatePenOutcome.Created:
                return openClaudeInTerminal({ started: result.started, chatMode: ChatMode.New });
            default:
                return assertNever(result);
        }
    },
};
