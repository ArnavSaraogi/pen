import type { ParseArgsOptionsConfig } from 'node:util';
import { doctorCommand } from './doctor.js';
import { lsCommand } from './ls.js';
import { newCommand } from './new.js';
import { pruneCommand } from './prune.js';
import { resumeCommand } from './resume.js';
import { rmCommand } from './rm.js';
import { setupCommand } from './setup.js';
import { shellCommand } from './shell.js';
import { stopCommand } from './stop.js';
import { updateCommand } from './update.js';

export interface CommandArgs {
  positionals: string[];
  values: Record<string, string | boolean | undefined>;
}

export interface Command {
  name: string;
  /** Shown in help, after `pen `. */
  usage: string;
  summary: string;
  /** Lines shown by `pen <command> --help`, after the usage. */
  details?: string[];
  options?: ParseArgsOptionsConfig;
  /** How many positional arguments the command takes. */
  positionals: { min: number; max: number };
  run(args: CommandArgs): Promise<number | void>;
}

/** Every command, in the order `pen --help` lists them. */
export const commands: Command[] = [newCommand, resumeCommand, shellCommand, lsCommand, stopCommand, rmCommand, pruneCommand, setupCommand, doctorCommand, updateCommand];

export function findCommand(name: string): Command | undefined {
  return commands.find((c) => c.name === name);
}
