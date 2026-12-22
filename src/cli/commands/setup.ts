import {
    REMOVE_DOTFILES_ANSWER,
    checkClaudeTokenAnswer,
    checkDotfilesAnswer,
    checkGitHubTokenAnswer,
    writeSetupAnswers,
    type CheckedAnswer,
} from '../../modules/set-up-pen/index.js';
import { readConfig } from '../../modules/config/index.js';
import { findClaudeToken, findGitHubToken, readSecrets } from '../../modules/secrets/index.js';
import { ExitCode, PenError } from '../../platform/errors/index.js';
import { createPrompter, printMessage, type Prompter } from '../terminal/index.js';
import type { Command } from './types.js';

const MAX_ATTEMPTS = 5;
const KEEP_NOTE = ' (Enter keeps existing)';

interface AskUntilAcceptedParams<Answer> {
    readonly prompter: Prompter;
    readonly ask: () => Promise<string>;
    readonly check: (text: string) => CheckedAnswer<Answer>;
}

async function askUntilAccepted<Answer>({ prompter, ask, check }: AskUntilAcceptedParams<Answer>): Promise<Answer> {
    for (let attempt = 1; ; attempt++) {
        const checked = check(await ask());
        if ('answer' in checked) return checked.answer;
        if (!prompter.isInteractive || attempt >= MAX_ATTEMPTS) {
            throw new PenError({ message: checked.problem, hint: 'Run `pen setup` again.' });
        }
        printMessage(checked.problem);
    }
}

export async function runSetup(prompter: Prompter): Promise<void> {
    const secrets = readSecrets();
    const currentClaude = findClaudeToken(secrets);
    const currentGitHub = findGitHubToken(secrets);
    const currentDotfiles = readConfig().dotfiles?.path;

    const claudeToken = await askUntilAccepted({
        prompter,
        ask: () =>
            prompter.askHidden(
                currentClaude === undefined
                    ? 'Claude token (from `claude setup-token`): '
                    : `Claude token${KEEP_NOTE}: `,
            ),
        check: (text) => checkClaudeTokenAnswer({ text, current: currentClaude }),
    });
    const githubToken = await askUntilAccepted({
        prompter,
        ask: () => prompter.askHidden(`GitHub token${currentGitHub === undefined ? '' : KEEP_NOTE}: `),
        check: (text) => checkGitHubTokenAnswer({ text, current: currentGitHub }),
    });
    const dotfiles = await askUntilAccepted({
        prompter,
        ask: () =>
            prompter.ask(
                currentDotfiles === undefined
                    ? 'Dotfiles folder (Enter to skip): '
                    : `Dotfiles folder (Enter keeps ${currentDotfiles}, "${REMOVE_DOTFILES_ANSWER}" for no dotfiles): `,
            ),
        check: checkDotfilesAnswer,
    });

    const { changed } = writeSetupAnswers({ claudeToken, githubToken, dotfiles });
    printMessage(changed ? 'Saved.' : 'Nothing changed.');
}

export const setupCommand: Command = {
    name: 'setup',
    usage: 'setup',
    summary: 'Save the tokens, and optionally your dotfiles folder',
    positionals: { min: 0, max: 0 },
    async run() {
        const prompter = createPrompter();
        try {
            await runSetup(prompter);
            return ExitCode.Success;
        } finally {
            prompter.close();
        }
    },
};
