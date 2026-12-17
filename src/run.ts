import { spawn, type ChildProcess } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { constants } from 'node:os';
import { dirname, join } from 'node:path';
import { PenError } from './errors.js';

/** The programs `pen` runs. `--verbose` shows each run and its output. */
export type Program = 'docker' | 'git' | 'devcontainer';

let verbose = false;

export function setVerbose(on: boolean): void {
  verbose = on;
}

export function isVerbose(): boolean {
  return verbose;
}

// ---------------------------------------------------------------------------
// Hiding tokens

export const HIDDEN = '[hidden]';

const secrets = new Set<string>();

/** Token shapes, hidden even when `pen` wasn't told the value. */
const tokenPatterns = [
  /\bgh[pousr]_[A-Za-z0-9]{20,}/g,
  /\bgithub_pat_[A-Za-z0-9_]{20,}/g,
  /\bsk-ant-[A-Za-z0-9_-]{16,}/g,
];

/** Registers a token value so that `redact` hides it everywhere. */
export function addSecret(value: string | undefined): void {
  if (value && value.length >= 8) secrets.add(value);
}

/** Replaces every known token, and anything shaped like one, with `[hidden]`. */
export function redact(text: string): string {
  let out = text;
  for (const secret of secrets) out = out.split(secret).join(HIDDEN);
  for (const pattern of tokenPatterns) out = out.replace(pattern, HIDDEN);
  return out;
}

// ---------------------------------------------------------------------------
// Showing commands

function quote(arg: string): string {
  return /^[A-Za-z0-9_@%+=:,./-]+$/.test(arg) ? arg : `'${arg.replaceAll("'", `'\\''`)}'`;
}

/** The command as a shell line, with tokens hidden. */
export function formatCommand(program: string, args: string[]): string {
  return redact([program, ...args].map(quote).join(' '));
}

/** Writes whole lines to `sink`, each with tokens hidden, so a token split across chunks is still caught. */
export class LineWriter {
  private pending = '';

  constructor(private readonly sink: (text: string) => void) {}

  write(chunk: string): void {
    this.pending += chunk;
    const end = this.pending.lastIndexOf('\n');
    if (end === -1) return;
    this.sink(redact(this.pending.slice(0, end + 1)));
    this.pending = this.pending.slice(end + 1);
  }

  flush(): void {
    if (this.pending) this.sink(redact(this.pending + '\n'));
    this.pending = '';
  }
}

// ---------------------------------------------------------------------------
// Running

/** The devcontainer CLI that comes with `pen`, run with the same Node as `pen`. */
export function devcontainerScript(): string {
  const require = createRequire(import.meta.url);
  return join(dirname(require.resolve('@devcontainers/cli/package.json')), 'devcontainer.js');
}

function resolveProgram(program: Program): { command: string; prefix: string[] } {
  if (program === 'devcontainer') return { command: process.execPath, prefix: [devcontainerScript()] };
  return { command: program, prefix: [] };
}

export interface RunOptions {
  cwd?: string;
  /** Extra environment variables, added to pen's own. They're never shown. */
  env?: Record<string, string | undefined>;
  /** Text to send on stdin. */
  input?: string;
  /** Throw a RunError when the exit code isn't 0. Default true. */
  check?: boolean;
  /** Connect the program to the terminal (Claude, shells). Nothing is captured. */
  interactive?: boolean;
  /** Also append the command and its output to this file, with tokens hidden. */
  logFile?: string;
  /** Called once the program has started. */
  onSpawn?: (child: ChildProcess) => void;
}

export interface RunResult {
  code: number;
  stdout: string;
  stderr: string;
}

/** A program `pen` ran exited with an error. */
export class RunError extends PenError {
  constructor(
    readonly command: string,
    readonly result: RunResult,
  ) {
    const output = redact(result.stderr.trim() || result.stdout.trim());
    const tail = output.split('\n').slice(-5).join('\n');
    super(
      `\`${command}\` failed with exit code ${result.code}${tail ? `:\n${tail}` : '.'}`,
      'Rerun with --verbose to see every command pen runs and its output.',
    );
    this.name = 'RunError';
  }
}

function exitCode(code: number | null, signal: NodeJS.Signals | null): number {
  if (code !== null) return code;
  const number = signal ? constants.signals[signal] : undefined;
  return 128 + (number ?? 0);
}

/** Runs docker, git or the devcontainer CLI, showing it with `--verbose` and hiding tokens. */
export function run(program: Program, args: string[], options: RunOptions = {}): Promise<RunResult> {
  const display = formatCommand(program, args);
  const { command, prefix } = resolveProgram(program);
  const log = options.logFile;

  if (verbose) process.stderr.write(`$ ${display}\n`);
  if (log) appendFileSync(log, `$ ${display}\n`);

  return new Promise((resolve, reject) => {
    let child: ChildProcess;
    try {
      child = spawn(command, [...prefix, ...args], {
        cwd: options.cwd,
        env: { ...process.env, ...options.env },
        stdio: options.interactive
          ? 'inherit'
          : [options.input === undefined ? 'ignore' : 'pipe', 'pipe', 'pipe'],
      });
    } catch (error) {
      reject(error);
      return;
    }
    options.onSpawn?.(child);

    let stdout = '';
    let stderr = '';
    const writers: LineWriter[] = [];
    const attach = (stream: NodeJS.ReadableStream | null, collect: (text: string) => void) => {
      if (!stream) return;
      const shown = verbose ? new LineWriter((text) => process.stderr.write(text)) : undefined;
      const logged = log ? new LineWriter((text) => appendFileSync(log, text)) : undefined;
      for (const writer of [shown, logged]) if (writer) writers.push(writer);
      stream.setEncoding('utf8');
      stream.on('data', (chunk: string) => {
        collect(chunk);
        shown?.write(chunk);
        logged?.write(chunk);
      });
    };
    attach(child.stdout, (text) => (stdout += text));
    attach(child.stderr, (text) => (stderr += text));

    if (options.input !== undefined && child.stdin) {
      child.stdin.on('error', () => {});
      child.stdin.end(options.input);
    }

    child.on('error', (error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT') {
        reject(
          new PenError(
            `${program} isn't installed, or isn't on your PATH.`,
            'Run `pen doctor` to check everything pen needs.',
          ),
        );
      } else {
        reject(error);
      }
    });

    child.on('close', (code, signal) => {
      for (const writer of writers) writer.flush();
      const result = { code: exitCode(code, signal), stdout, stderr };
      if (options.check !== false && result.code !== 0) reject(new RunError(display, result));
      else resolve(result);
    });
  });
}
