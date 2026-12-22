import type { ParseArgsOptionsConfig } from 'node:util';
import type { ArgumentKind } from '../arguments/index.js';

export interface CompletableCommand {
    readonly name: string;
    readonly summary: string;
    readonly options?: ParseArgsOptionsConfig;
    readonly positionals: { readonly max: number; readonly kind?: ArgumentKind };
}

export interface CompletablePen {
    readonly name: string;
    readonly repo: string;
    readonly isRemoved: boolean;
}

export interface SuggestedWordsParams {
    /** What's typed after `pen`. The last one is still being typed, and may be empty. */
    readonly words: readonly string[];
    readonly commands: readonly CompletableCommand[];
    readonly pens: readonly CompletablePen[];
}

export interface Suggestion {
    readonly word: string;
    readonly description?: string;
}

export interface SuggestedPensParams {
    readonly kind: ArgumentKind;
    readonly pens: readonly CompletablePen[];
}
