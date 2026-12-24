import type { ParseArgsOptionsConfig } from 'node:util';
import type { ChatMode } from '../../modules/claude-in-pen/index.js';
import type { ListedPen } from '../../modules/list-pens/index.js';
import type { RunningPen } from '../../modules/run-in-pen/index.js';
import type { ArgumentKind, CommandHelp, ParseOptionsResult, Subcommand } from '../arguments/index.js';

export interface Command extends CommandHelp {
    readonly name: string;
    readonly options?: ParseArgsOptionsConfig;
    readonly positionals: { readonly min: number; readonly max: number; readonly kind?: ArgumentKind };
    readonly subcommands?: readonly Subcommand[];
    readonly isDailyPurgeSkipped?: boolean;
    run(parsed: ParseOptionsResult): Promise<number>;
}

export interface OpenClaudeInTerminalParams {
    readonly pen: RunningPen;
    readonly chatMode: ChatMode;
}

export interface FormatPenRowParams {
    readonly pen: ListedPen;
    readonly now: Date;
}

export enum SecretsSubcommand {
    Set = 'set',
    Delete = 'rm',
    List = 'ls',
}
