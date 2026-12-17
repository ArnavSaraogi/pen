import { homedir } from 'node:os';
import { isAbsolute, join } from 'node:path';

/** An XDG base folder, falling back to the default when the variable is unset or relative. */
function xdg(variable: string, fallback: string): string {
  const value = process.env[variable];
  return value && isAbsolute(value) ? value : join(homedir(), fallback);
}

/** `~/.config/pen`: config.json and secrets.json. */
export function configDir(): string {
  return join(xdg('XDG_CONFIG_HOME', '.config'), 'pen');
}

export function configFile(): string {
  return join(configDir(), 'config.json');
}

export function secretsFile(): string {
  return join(configDir(), 'secrets.json');
}

/** `~/.local/share/pen`: the pens. */
export function dataDir(): string {
  return join(xdg('XDG_DATA_HOME', '.local/share'), 'pen');
}

export function pensDir(): string {
  return join(dataDir(), 'pens');
}

/** `~/.local/state/pen`: pen.log, build logs and the once-a-day markers. */
export function stateDir(): string {
  return join(xdg('XDG_STATE_HOME', '.local/state'), 'pen');
}

export function logFile(): string {
  return join(stateDir(), 'pen.log');
}

export function buildsDir(): string {
  return join(stateDir(), 'builds');
}

export function buildLog(name: string): string {
  return join(buildsDir(), `${name}.log`);
}
