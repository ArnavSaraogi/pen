import { statSync } from 'node:fs';
import { isAbsolute } from 'node:path';
import { createInterface, type Interface } from 'node:readline';
import * as claude from '../agents/claude.js';
import {
  GITHUB_TOKEN,
  expandHome,
  readConfig,
  readSecrets,
  writeConfig,
  writeSecrets,
  type Config,
  type Secrets,
} from '../config.js';
import { PenError } from '../errors.js';
import { TOKEN_HELP } from '../github.js';
import { logEvent } from '../log.js';
import { configFile, secretsFile } from '../paths.js';
import type { Command } from './index.js';

/** Asks questions. Answers to hidden questions aren't shown as they're typed. */
export interface Prompter {
  ask(question: string): Promise<string>;
  askHidden(question: string): Promise<string>;
  close(): void;
  /** Whether a wrong answer can be asked again (a person is typing). */
  readonly interactive: boolean;
}

function cancelled(): PenError {
  return new PenError('setup was cancelled; nothing was saved.', 'Run `pen setup` again when ready.');
}

/** Reads answers one line at a time from piped input, for scripts and tests. */
class LinePrompter implements Prompter {
  readonly interactive = false;
  private readonly lines: string[] = [];
  private waiting: ((line: string | undefined) => void) | undefined;
  private ended = false;
  private readonly reader: Interface;

  constructor() {
    this.reader = createInterface({ input: process.stdin, terminal: false });
    this.reader.on('line', (line) => {
      if (this.waiting) {
        const resolve = this.waiting;
        this.waiting = undefined;
        resolve(line);
      } else {
        this.lines.push(line);
      }
    });
    this.reader.on('close', () => {
      this.ended = true;
      this.waiting?.(undefined);
    });
  }

  private next(): Promise<string | undefined> {
    if (this.lines.length > 0) return Promise.resolve(this.lines.shift());
    if (this.ended) return Promise.resolve(undefined);
    return new Promise((resolve) => (this.waiting = resolve));
  }

  async ask(question: string): Promise<string> {
    process.stderr.write(question);
    const line = await this.next();
    process.stderr.write('\n');
    if (line === undefined) throw cancelled();
    return line.trim();
  }

  askHidden(question: string): Promise<string> {
    return this.ask(question);
  }

  close(): void {
    this.reader.close();
  }
}

/** Asks a person at a terminal; hidden answers use raw mode and echo nothing. */
class TerminalPrompter implements Prompter {
  readonly interactive = true;

  ask(question: string): Promise<string> {
    const reader = createInterface({ input: process.stdin, output: process.stderr });
    return new Promise((resolve, reject) => {
      let answered = false;
      reader.on('SIGINT', () => {
        reader.close();
        process.stderr.write('\n');
      });
      reader.on('close', () => {
        if (!answered) reject(cancelled());
      });
      reader.question(question, (answer) => {
        answered = true;
        reader.close();
        resolve(answer.trim());
      });
    });
  }

  askHidden(question: string): Promise<string> {
    const input = process.stdin;
    process.stderr.write(question);
    return new Promise((resolve, reject) => {
      let value = '';
      const finish = () => {
        input.off('data', onData);
        input.setRawMode(false);
        input.pause();
        process.stderr.write('\n');
      };
      const onData = (chunk: string) => {
        // Drop escape sequences (arrow keys and the like).
        for (const char of chunk.replace(/\x1b\[[0-9;?]*[A-Za-z~]/g, '')) {
          if (char === '\r' || char === '\n') {
            finish();
            resolve(value.trim());
            return;
          }
          if (char === '\u0003' || char === '\u0004') {
            finish();
            reject(cancelled());
            return;
          }
          if (char === '\u007f' || char === '\b') value = value.slice(0, -1);
          else if (char >= ' ') value += char;
        }
      };
      input.setRawMode(true);
      input.setEncoding('utf8');
      input.on('data', onData);
      input.resume();
    });
  }

  close(): void {}
}

export function defaultPrompter(): Prompter {
  return process.stdin.isTTY ? new TerminalPrompter() : new LinePrompter();
}

/** A wrong answer, and why. */
interface Problem {
  problem: string;
}

function isProblem(value: unknown): value is Problem {
  return typeof value === 'object' && value !== null && 'problem' in value;
}

/** Asks until `accept` returns a value, or fails after one try when no person is typing. */
async function askUntil<T>(
  prompter: Prompter,
  ask: () => Promise<string>,
  accept: (answer: string) => T | Problem,
): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    const result = accept(await ask());
    if (!isProblem(result)) return result;
    if (!prompter.interactive || attempt >= 4) throw new PenError(result.problem, 'Run `pen setup` again.');
    process.stderr.write(`${result.problem}\n`);
  }
}

function keep(current: boolean): string {
  return current ? ' (set; press Enter to keep it)' : '';
}

/** Asks for the tokens and the dotfiles folder, then writes secrets.json and config.json. */
export async function setup(prompter: Prompter): Promise<void> {
  const secrets = readSecrets();
  const config = readConfig();

  process.stderr.write(
    [
      `pen setup saves your tokens in ${secretsFile()} (readable only by you)`,
      `and your settings in ${configFile()}.`,
      '',
      '',
    ].join('\n'),
  );

  // The Claude token.
  const currentClaude = claude.token(secrets);
  const claudeAnswer = await askUntil(
    prompter,
    () => prompter.askHidden(`${claude.TOKEN_PROMPT}${keep(currentClaude !== undefined)}: `),
    (answer): { name: claude.TokenName; value: string } | 'keep' | Problem => {
      if (answer === '') {
        return currentClaude ? 'keep' : { problem: `pen needs a Claude token. ${claude.TOKEN_HELP}` };
      }
      const tokenName = claude.tokenName(answer);
      if (!tokenName) return { problem: "That doesn't look like a Claude token (they start with sk-ant-)." };
      return { name: tokenName, value: answer };
    },
  );

  // The GitHub token.
  const currentGitHub = secrets[GITHUB_TOKEN];
  const githubAnswer = await askUntil(
    prompter,
    () =>
      prompter.askHidden(
        `GitHub token, fine-grained, with read and write on Contents and Pull requests${keep(currentGitHub !== undefined)}: `,
      ),
    (answer): { value: string } | 'keep' | Problem => {
      if (answer === '') return currentGitHub ? 'keep' : { problem: `pen needs a GitHub token. ${TOKEN_HELP}` };
      if (/\s/.test(answer)) return { problem: "That doesn't look like a GitHub token (it has spaces in it)." };
      return { value: answer };
    },
  );

  // The dotfiles folder.
  const currentDotfiles = config.dotfiles?.path;
  const dotfilesAnswer = await askUntil(
    prompter,
    () =>
      prompter.ask(
        currentDotfiles
          ? `Dotfiles folder, mounted in every pen (now ${currentDotfiles}; Enter keeps it, "none" removes it): `
          : 'Dotfiles folder, mounted in every pen (optional; Enter to skip): ',
      ),
    (answer): { path: string | undefined } | 'keep' | Problem => {
      if (answer === '') return 'keep';
      if (answer === 'none') return { path: undefined };
      const path = expandHome(answer);
      if (!isAbsolute(path)) return { problem: 'Give the full path, or one starting with ~/.' };
      try {
        if (!statSync(path).isDirectory()) return { problem: `${answer} isn't a folder.` };
      } catch {
        return { problem: `${answer} doesn't exist.` };
      }
      return { path: answer };
    },
  );

  // Save.
  const changed: string[] = [];
  const newSecrets: Secrets = { ...secrets };
  if (typeof claudeAnswer === 'object') {
    for (const tokenName of claude.TOKEN_NAMES) delete newSecrets[tokenName];
    newSecrets[claudeAnswer.name] = claudeAnswer.value;
    changed.push(claudeAnswer.name);
  }
  if (typeof githubAnswer === 'object') {
    newSecrets[GITHUB_TOKEN] = githubAnswer.value;
    changed.push(GITHUB_TOKEN);
  }
  if (changed.length > 0) {
    writeSecrets(newSecrets);
    logEvent(`saved ${changed.join(' and ')} in secrets.json`);
  }

  if (typeof dotfilesAnswer === 'object') {
    const newConfig: Config = { ...config };
    if (dotfilesAnswer.path === undefined) {
      delete newConfig.dotfiles;
    } else {
      newConfig.dotfiles = { ...config.dotfiles, path: dotfilesAnswer.path };
    }
    writeConfig(newConfig);
    logEvent(dotfilesAnswer.path ? `set the dotfiles folder to ${dotfilesAnswer.path}` : 'removed the dotfiles folder');
  }

  process.stderr.write(
    changed.length > 0 || typeof dotfilesAnswer === 'object'
      ? 'Saved. Run `pen doctor` to check that everything works.\n'
      : 'Nothing changed.\n',
  );
}

export const setupCommand: Command = {
  name: 'setup',
  usage: 'setup',
  summary: 'Save the tokens, and optionally your dotfiles folder',
  details: [
    'Asks for the Claude token (from `claude setup-token`) and a GitHub token, and',
    'writes them to ~/.config/pen/secrets.json, readable only by you. Run it again to',
    'replace a token.',
  ],
  positionals: { min: 0, max: 0 },
  async run() {
    const prompter = defaultPrompter();
    try {
      await setup(prompter);
    } finally {
      prompter.close();
    }
  },
};
