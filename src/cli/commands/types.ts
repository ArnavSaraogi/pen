import type { ParseArgsOptionsConfig } from 'node:util';
import type { CommandHelp, ParseOptionsResult } from '../arguments/index.js';

export interface Command extends CommandHelp {
    readonly name: string;
    readonly options?: ParseArgsOptionsConfig;
    readonly positionals: { readonly min: number; readonly max: number };
    run(parsed: ParseOptionsResult): Promise<number>;
}
