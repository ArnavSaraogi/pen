import type { ParseArgsOptionsConfig } from 'node:util';

export enum ArgumentKind {
    CurrentPen = 'current-pen',
    CurrentOrRemovedPen = 'current-or-removed-pen',
    Secret = 'secret',
}

export interface Subcommand {
    readonly name: string;
    readonly summary: string;
    readonly kind?: ArgumentKind;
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
