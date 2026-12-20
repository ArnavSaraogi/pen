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
import { configFile, secretsFile } from '../../platform/paths/index.js';
import { createPrompter, printMessage, type Prompter } from '../terminal/index.js';
import type { Command } from './types.js';

const MAX_ATTEMPTS = 5;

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

function keepNote(isSet: boolean): string {
    return isSet ? ' (set; press Enter to keep it)' : '';
}

export async function runSetup(prompter: Prompter): Promise<void> {
    const secrets = readSecrets();
    const currentClaude = findClaudeToken(secrets);
    const currentGitHub = findGitHubToken(secrets);
    const currentDotfiles = readConfig().dotfiles?.path;

    printMessage(
        `pen setup saves your tokens in ${secretsFile()} (readable only by you)\nand your settings in ${configFile()}.\n\n`,
    );
    const claudeToken = await askUntilAccepted({
        prompter,
        ask: () =>
            prompter.askHidden(
                `Claude token, from \`claude setup-token\` (or an Anthropic API key)${keepNote(currentClaude !== undefined)}: `,
            ),
        check: (text) => checkClaudeTokenAnswer({ text, current: currentClaude }),
    });
    const githubToken = await askUntilAccepted({
        prompter,
        ask: () =>
            prompter.askHidden(
                `GitHub token, fine-grained, with read and write on Contents and Pull requests${keepNote(currentGitHub !== undefined)}: `,
            ),
        check: (text) => checkGitHubTokenAnswer({ text, current: currentGitHub }),
    });
    const dotfiles = await askUntilAccepted({
        prompter,
        ask: () =>
            prompter.ask(
                currentDotfiles === undefined
                    ? 'Dotfiles folder, mounted in every pen (optional; Enter to skip): '
                    : `Dotfiles folder, mounted in every pen (now ${currentDotfiles}; Enter keeps it, "${REMOVE_DOTFILES_ANSWER}" removes it): `,
            ),
        check: checkDotfilesAnswer,
    });

    const { changed } = writeSetupAnswers({ claudeToken, githubToken, dotfiles });
    printMessage(changed ? 'Saved. Run `pen doctor` to check that everything works.' : 'Nothing changed.');
}

export const setupCommand: Command = {
    name: 'setup',
    usage: 'setup',
    summary: 'Save the tokens, and optionally your dotfiles folder',
    details: [
        'Asks for the Claude token (from `claude setup-token`) and a GitHub token, and',
        'writes them to ~/.config/pen/secrets.json, readable only by you. Run it again to',
        'replace a token.',
    ],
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
