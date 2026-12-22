import { formatCount } from '../../platform/text/index.js';
import type { FormatTimeAgoParams } from './types.js';

export function formatTable(rows: readonly (readonly string[])[]): readonly string[] {
    const widths = rows[0]?.map((_, column) => Math.max(...rows.map((row) => row[column]?.length ?? 0))) ?? [];
    return rows.map((row) =>
        row
            .map((cell, column) => (column === row.length - 1 ? cell : cell.padEnd(widths[column] ?? 0)))
            .join('   ')
            .trimEnd(),
    );
}

export function formatTimeAgo({ then, now }: FormatTimeAgoParams): string {
    const minutes = Math.floor((now.getTime() - then.getTime()) / 60_000);
    if (minutes < 1) return 'now';
    if (minutes < 60) return `${minutes} min ago`;
    const hours = Math.floor(minutes / 60);
    if (hours < 24) return `${formatCount({ count: hours, noun: 'hour' })} ago`;
    const days = Math.floor(hours / 24);
    return `${formatCount({ count: days, noun: 'day' })} ago`;
}
