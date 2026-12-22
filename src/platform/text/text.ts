import type { FormatCountParams } from './types.js';

export function formatCount({ count, noun }: FormatCountParams): string {
    return `${count} ${noun}${count === 1 ? '' : 's'}`;
}
