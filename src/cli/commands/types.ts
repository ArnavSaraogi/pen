import type { ParseArgsOptionsConfig } from 'node:util';
import type { ChatMode } from '../../modules/claude-in-pen/index.js';
import type { PenStatus } from '../../modules/read-pen-status/index.js';
import type { StartedContainer } from '../../modules/start-pen-container/index.js';
import type { CommandHelp, ParseOptionsResult } from '../arguments/index.js';

export interface Command extends CommandHelp {
    readonly name: string;
    readonly options?: ParseArgsOptionsConfig;
    readonly positionals: { readonly min: number; readonly max: number };
    readonly isDailyPurgeSkipped?: boolean;
    run(parsed: ParseOptionsResult): Promise<number>;
}

export interface OpenClaudeInTerminalParams {
    readonly started: StartedContainer;
    readonly chatMode: ChatMode;
}

export interface FormatPenRowParams {
    readonly status: PenStatus;
    readonly now: Date;
}
