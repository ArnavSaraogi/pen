import type { Command } from './types.js';

export const COMMANDS: readonly Command[] = [];

export function findCommand(name: string): Command | undefined {
    return COMMANDS.find((command) => command.name === name);
}
