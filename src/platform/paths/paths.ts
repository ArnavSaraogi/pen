import { homedir } from 'node:os';
import { isAbsolute, join } from 'node:path';

const PEN = 'pen';

function xdgFolder({ variable, fallback }: { variable: string; fallback: string }): string {
    const value = process.env[variable];
    return value !== undefined && isAbsolute(value) ? value : join(homedir(), fallback);
}

export function configFolder(): string {
    return join(xdgFolder({ variable: 'XDG_CONFIG_HOME', fallback: '.config' }), PEN);
}

export function configFile(): string {
    return join(configFolder(), 'config.json');
}

export function secretsFile(): string {
    return join(configFolder(), 'secrets.json');
}

export function dataFolder(): string {
    return join(xdgFolder({ variable: 'XDG_DATA_HOME', fallback: '.local/share' }), PEN);
}

export function pensFolder(): string {
    return join(dataFolder(), 'pens');
}

export function xdgStateFolder(): string {
    return join(xdgFolder({ variable: 'XDG_STATE_HOME', fallback: '.local/state' }), PEN);
}

export function logFile(): string {
    return join(xdgStateFolder(), 'pen.log');
}

export function startLogsFolder(): string {
    return join(xdgStateFolder(), 'start-logs');
}

export function expandHome(path: string): string {
    if (path === '~') return homedir();
    if (path.startsWith('~/')) return join(homedir(), path.slice(2));
    return path;
}
