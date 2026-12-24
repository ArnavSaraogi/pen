import { ArgumentKind, GLOBAL_OPTIONS, splitCommandLine } from '../arguments/index.js';
import { assertNever } from '../../platform/enums/index.js';
import type {
    CompletableCommand,
    CompletablePen,
    SuggestedArgumentsParams,
    SuggestedWordsParams,
    Suggestion,
} from './types.js';

export const COMPLETE_COMMAND = 'complete';

export const ZSH_FUNCTION = `# Tab completion for pen, printed by \`pen completion\`.
_pen() {
  local -a suggestions
  suggestions=(\${(f)"$(pen ${COMPLETE_COMMAND} "\${(@)words[2,CURRENT]}" 2>/dev/null)"})
  _describe 'pen' suggestions
}
compdef _pen pen`;

function suggestedPens(pens: readonly CompletablePen[]): readonly Suggestion[] {
    return pens.map(({ name, repo, isRemoved }) => ({
        word: name,
        description: isRemoved ? `${repo} (removed)` : repo,
    }));
}

function suggestedArguments({ kind, pens, listSecretNames }: SuggestedArgumentsParams): readonly Suggestion[] {
    switch (kind) {
        case ArgumentKind.CurrentPen:
            return suggestedPens(pens.filter((pen) => !pen.isRemoved));
        case ArgumentKind.CurrentOrRemovedPen:
            return suggestedPens(pens);
        case ArgumentKind.Secret:
            return listSecretNames().map((name) => ({ word: name }));
        case undefined:
            return [];
        default:
            return assertNever(kind);
    }
}

function suggestedNames(named: readonly Pick<CompletableCommand, 'name' | 'summary'>[]): readonly Suggestion[] {
    return named.map(({ name, summary }) => ({ word: name, description: summary }));
}

export function suggestedWords({ typedWords, commands, ...available }: SuggestedWordsParams): readonly Suggestion[] {
    const finishedWords = typedWords.slice(0, -1);
    const currentWord = typedWords.at(-1) ?? '';
    const { commandName, commandArguments } = splitCommandLine(finishedWords);
    const command = commands.find(({ name }) => name === commandName);
    if (commandName !== undefined && command === undefined) return [];

    if (currentWord.startsWith('-')) {
        const options = command === undefined ? GLOBAL_OPTIONS : (command.options ?? {});
        return Object.keys(options)
            .map((option) => ({ word: `--${option}` }))
            .filter(({ word }) => !finishedWords.includes(word));
    }
    if (command === undefined) return suggestedNames(commands);

    const { positionals, subcommands } = command;
    const typedArguments = commandArguments.filter((argument) => !argument.startsWith('-'));
    if (typedArguments.length >= positionals.max) return [];
    if (subcommands === undefined) return suggestedArguments({ kind: positionals.kind, ...available });
    if (typedArguments.length === 0) return suggestedNames(subcommands);
    const subcommand = subcommands.find(({ name }) => name === typedArguments[0]);
    return suggestedArguments({ kind: subcommand?.kind, ...available });
}

export function formatForZsh(suggestions: readonly Suggestion[]): string {
    return suggestions
        .map(({ word, description }) => (description === undefined ? word : `${word}:${description}`))
        .join('\n');
}
