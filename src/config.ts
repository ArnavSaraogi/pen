import { chmodSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, isAbsolute, join } from 'node:path';
import { PenError } from './errors.js';
import { configFile, secretsFile } from './paths.js';
import { addSecret } from './run.js';

/** `~/.config/pen/config.json`. Every setting is optional. */
export interface Config {
  dotfiles?: {
    /** Your dotfiles folder, mounted at ~/dotfiles in each pen. */
    path?: string;
    /** The install command, run in that folder. Default `install.sh`. */
    install?: string;
  };
  /** The most pens running at once. */
  maxRunning?: number;
}

/** `~/.config/pen/secrets.json`: token names to values. */
export type Secrets = Record<string, string>;

/** The GitHub token, which pen itself uses and passes to pens. */
export const GITHUB_TOKEN = 'GH_TOKEN';

export const DEFAULT_INSTALL = 'install.sh';

function readJson(file: string): unknown {
  let text: string;
  try {
    text = readFileSync(file, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    throw new PenError(`couldn't read ${file}: ${(error as Error).message}`, 'Check that the file is yours and readable (ls -l), or run `pen setup` to write it again.');
  }
  try {
    return JSON.parse(text);
  } catch (error) {
    throw new PenError(
      `${file} isn't valid JSON: ${(error as Error).message}`,
      'Fix the file by hand, or delete it and run `pen setup`.',
    );
  }
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Expands a leading `~/`. */
export function expandHome(path: string): string {
  if (path === '~') return homedir();
  if (path.startsWith('~/')) return join(homedir(), path.slice(2));
  return path;
}

function settingError(message: string): PenError {
  return new PenError(
    `${configFile()}: ${message}`,
    'The settings are dotfiles.path, dotfiles.install and maxRunning (see docs/spec.md). Fix the file, or run `pen setup`.',
  );
}

/** Reads config.json. A missing file means all defaults. */
export function readConfig(): Config {
  const raw = readJson(configFile());
  if (raw === undefined) return {};
  if (!isObject(raw)) throw settingError('expected a JSON object.');

  const config: Config = {};
  for (const [key, value] of Object.entries(raw)) {
    if (key === 'dotfiles') {
      if (!isObject(value)) throw settingError('"dotfiles" should be an object, like {"path": "~/dotfiles"}.');
      config.dotfiles = {};
      for (const [inner, innerValue] of Object.entries(value)) {
        if (inner !== 'path' && inner !== 'install') throw settingError(`unknown setting "dotfiles.${inner}".`);
        if (typeof innerValue !== 'string' || innerValue.trim() === '') {
          throw settingError(`"dotfiles.${inner}" should be a non-empty string.`);
        }
        config.dotfiles[inner] = innerValue;
      }
      if (config.dotfiles.path !== undefined) {
        const path = expandHome(config.dotfiles.path);
        if (!isAbsolute(path)) throw settingError('"dotfiles.path" should be an absolute path, or start with ~/.');
      }
    } else if (key === 'maxRunning') {
      if (typeof value !== 'number' || !Number.isInteger(value) || value < 1) {
        throw settingError('"maxRunning" should be a whole number, 1 or more.');
      }
      config.maxRunning = value;
    } else {
      throw settingError(`unknown setting "${key}".`);
    }
  }
  return config;
}

/** The dotfiles folder and install command, if a folder is set. */
export function dotfiles(config: Config): { path: string; install: string } | undefined {
  if (!config.dotfiles?.path) return undefined;
  return { path: expandHome(config.dotfiles.path), install: config.dotfiles.install ?? DEFAULT_INSTALL };
}

/** Reads secrets.json and registers every value, so it's hidden from output and logs. */
export function readSecrets(): Secrets {
  const file = secretsFile();
  const raw = readJson(file);
  if (raw === undefined) return {};
  if (!isObject(raw)) throw new PenError(`${file} should be a JSON object of token names to values.`, 'Run `pen setup` to write it again.');
  const secrets: Secrets = {};
  for (const [key, value] of Object.entries(raw)) {
    if (typeof value !== 'string') {
      throw new PenError(`${file}: "${key}" should be a string.`, 'Run `pen setup` to write it again.');
    }
    addSecret(value);
    secrets[key] = value;
  }
  return secrets;
}

/** The GitHub token, or an error saying how to add one. */
export function githubToken(secrets: Secrets): string {
  const token = secrets[GITHUB_TOKEN];
  if (!token) {
    throw new PenError(`there's no GitHub token in ${secretsFile()}.`, 'Run `pen setup` to add one.');
  }
  return token;
}

/** Whether the secrets file can be read by anyone but you. */
export function secretsFileIsPrivate(): boolean | undefined {
  try {
    return (statSync(secretsFile()).mode & 0o077) === 0;
  } catch {
    return undefined;
  }
}

/** Writes a file atomically, readable only by you when `mode` is 0o600. */
function writeAtomic(file: string, text: string, mode: number): void {
  mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
  const temporary = `${file}.${process.pid}.tmp`;
  writeFileSync(temporary, text, { mode });
  chmodSync(temporary, mode);
  renameSync(temporary, file);
}

export function writeSecrets(secrets: Secrets): void {
  for (const value of Object.values(secrets)) addSecret(value);
  writeAtomic(secretsFile(), JSON.stringify(secrets, null, 2) + '\n', 0o600);
}

export function writeConfig(config: Config): void {
  writeAtomic(configFile(), JSON.stringify(config, null, 2) + '\n', 0o644);
}
