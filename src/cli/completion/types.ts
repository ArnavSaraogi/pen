import type { ParseArgsOptionsConfig } from 'node:util';
import type { ArgumentKind, Subcommand } from '../arguments/index.js';

export interface CompletableCommand {
    readonly name: string;
    readonly summary: string;
    readonly options?: ParseArgsOptionsConfig;
    readonly positionals: { readonly max: number; readonly kind?: ArgumentKind };
    readonly subcommands?: readonly Subcommand[];
}

export interface CompletablePen {
    readonly name: string;
    readonly repo: string;
    readonly isRemoved: boolean;
}

export interface SuggestedWordsParams {
    readonly typedWords: readonly string[];
    readonly commands: readonly CompletableCommand[];
    readonly pens: readonly CompletablePen[];
    readonly listSecretNames: () => readonly string[];
}

export interface Suggestion {
    readonly word: string;
    readonly description?: string;
}

export interface SuggestedArgumentsParams extends Pick<SuggestedWordsParams, 'pens' | 'listSecretNames'> {
    readonly kind: ArgumentKind | undefined;
}
