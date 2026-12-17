import { appendFileSync, mkdirSync, renameSync, statSync } from 'node:fs';
import { dirname } from 'node:path';
import { logFile } from './paths.js';
import { formatCommand, redact } from './run.js';

/** pen.log is rotated once it reaches about this size; one older copy (pen.log.1) is kept. */
export const LOG_LIMIT = 1_000_000;

let invocation = 'pen';
let warned = false;

/** Records the command line being run, which every pen.log line includes. */
export function setInvocation(argv: string[]): void {
  invocation = formatCommand('pen', argv);
}

/**
 * Appends one line to pen.log for a change pen made (or an error), with the
 * time and the command. Tokens are hidden. A log that can't be written is
 * reported once and doesn't stop the command.
 */
export function logEvent(message: string, now: Date = new Date()): void {
  const file = logFile();
  try {
    mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
    try {
      if (statSync(file).size >= LOG_LIMIT) renameSync(file, `${file}.1`);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
    const line = `${now.toISOString()} ${invocation}: ${message.replaceAll('\n', ' ')}`;
    appendFileSync(file, redact(line) + '\n');
  } catch (error) {
    if (!warned) {
      warned = true;
      process.stderr.write(`pen: couldn't write ${file}: ${(error as Error).message}\n`);
    }
  }
}
