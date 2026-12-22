import { mkdirSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { xdgStateFolder } from '../paths/index.js';

export const DAY_MS = 24 * 60 * 60 * 1000;

function lastDoneFile(name: string): string {
    return join(xdgStateFolder(), name);
}

export function isDailyJobDue(name: string): boolean {
    try {
        return Date.now() - statSync(lastDoneFile(name)).mtimeMs >= DAY_MS;
    } catch {
        return true;
    }
}

export function markDailyJobDone(name: string): void {
    const file = lastDoneFile(name);
    mkdirSync(xdgStateFolder(), { recursive: true });
    writeFileSync(file, '');
    const now = new Date();
    utimesSync(file, now, now);
}
