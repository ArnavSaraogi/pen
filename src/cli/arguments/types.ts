import type { ParseArgsOptionsConfig } from 'node:util';

/** What a command's arguments name, for tab completion. */
export enum ArgumentKind {
    CurrentPen = 'current-pen',
    /** Removed pens too. */
    AnyPen = 'any-pen',
}

export interface CommandHelp {
    readonly usage: string;
    readonly summary: string;
    readonly details?: readonly string[];
}

export interface SplitCommandLineResult {
    readonly globalArguments: readonly string[];
    readonly commandName: string | undefined;
    readonly commandArguments: readonly string[];
}

export interface ParseOptionsParams {
    readonly args: readonly string[];
    readonly options: ParseArgsOptionsConfig;
}

export interface ParseOptionsResult {
    readonly positionals: readonly string[];
    readonly values: Readonly<Record<string, string | boolean | undefined>>;
}

export interface FormatHelpParams {
    readonly commands: readonly CommandHelp[];
}
