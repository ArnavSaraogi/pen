/**
 * An error meant for the person running `pen`: what went wrong, and what to do next.
 * `pen` prints these without a stack trace.
 */
export class PenError extends Error {
  readonly hint: string | undefined;
  readonly exitCode: number;

  constructor(message: string, hint?: string, exitCode = 1) {
    super(message);
    this.name = 'PenError';
    this.hint = hint;
    this.exitCode = exitCode;
  }
}

/** A mistake in how a command was called. Exits with 2, like most CLIs. */
export class UsageError extends PenError {
  constructor(message: string, hint = 'Run `pen --help` to see the commands and their options.') {
    super(message, hint, 2);
    this.name = 'UsageError';
  }
}
