import { ArgumentKind, GLOBAL_OPTIONS, splitCommandLine } from '../arguments/index.js';
import { assertNever } from '../../platform/enums/index.js';
import type { CompletablePen, SuggestedPensParams, SuggestedWordsParams, Suggestion } from './types.js';

export const COMPLETE_COMMAND = 'complete';

export const ZSH_FUNCTION = `# Tab completion for pen, printed by \`pen completion\`.
_pen() {
  local -a suggestions
  suggestions=(\${(f)"$(pen ${COMPLETE_COMMAND} "\${(@)words[2,CURRENT]}" 2>/dev/null)"})
  _describe 'pen' suggestions
}
compdef _pen pen`;

function suggestedPens({ kind, pens }: SuggestedPensParams): readonly CompletablePen[] {
    switch (kind) {
        case ArgumentKind.CurrentPen:
            return pens.filter((pen) => !pen.isRemoved);
        case ArgumentKind.CurrentOrRemovedPen:
            return pens;
        default:
            return assertNever(kind);
    }
}

export function suggestedWords({ typedWords, commands, pens }: SuggestedWordsParams): readonly Suggestion[] {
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
    if (command === undefined) return commands.map(({ name, summary }) => ({ word: name, description: summary }));

    const { max, kind } = command.positionals;
    const isComplete = commandArguments.filter((argument) => !argument.startsWith('-')).length >= max;
    if (kind === undefined || isComplete) return [];
    return suggestedPens({ kind, pens }).map(({ name, repo, isRemoved }) => ({
        word: name,
        description: isRemoved ? `${repo} (removed)` : repo,
    }));
}

export function formatForZsh(suggestions: readonly Suggestion[]): string {
    return suggestions
        .map(({ word, description }) => (description === undefined ? word : `${word}:${description}`))
        .join('\n');
}
