import { describeWork } from '../git.js';
import { listRecords } from '../record.js';
import { mainContainers, penStatus, timeAgo, type PenStatus } from '../state.js';
import type { Command } from './index.js';

/** Lines of a table, columns padded to fit, three spaces apart. */
export function table(rows: string[][]): string[] {
  const widths = rows[0]?.map((_, column) => Math.max(...rows.map((row) => row[column]?.length ?? 0))) ?? [];
  return rows.map((row) =>
    row
      .map((cell, column) => (column === row.length - 1 ? cell : cell.padEnd(widths[column] ?? 0)))
      .join('   ')
      .trimEnd(),
  );
}

export function row(status: PenStatus, now: Date = new Date()): string[] {
  const work = status.work ? describeWork(status.work) : status.workError ? "couldn't count" : '-';
  const used = status.state === 'active' ? 'now' : timeAgo(new Date(status.record.lastUsed), now);
  return [status.record.name, status.record.repo, status.state, work, used];
}

export async function ls(all: boolean): Promise<void> {
  const records = listRecords().sort((a, b) => a.created.localeCompare(b.created));
  const containers = await mainContainers();
  const statuses = await Promise.all(records.map((record) => penStatus(record, containers.get(record.name))));
  const shown = statuses.filter((status) => all || status.state !== 'removed');

  for (const status of shown) {
    if (status.workError) process.stderr.write(`pen: couldn't count unsaved work in ${status.record.name}: ${status.workError}\n`);
  }
  if (shown.length === 0) {
    process.stderr.write(records.length === 0 ? 'No pens yet. Make one with `pen new <repo> <name>`.\n' : '');
  } else {
    const lines = table([['NAME', 'REPO', 'STATE', 'WORK', 'LAST USED'], ...shown.map((status) => row(status))]);
    process.stdout.write(lines.join('\n') + '\n');
  }
  const hidden = statuses.length - shown.length;
  if (hidden > 0) {
    process.stderr.write(`${hidden} removed pen${hidden === 1 ? '' : 's'} with kept chats not shown: \`pen ls --all\` lists ${hidden === 1 ? 'it' : 'them'}.\n`);
  }
}

export const lsCommand: Command = {
  name: 'ls',
  usage: 'ls [--all]',
  summary: 'List pens with their state, unsaved work and when they were last used',
  details: ['--all also lists removed pens whose chats are kept.'],
  options: { all: { type: 'boolean' } },
  positionals: { min: 0, max: 0 },
  async run({ values }) {
    await ls(values.all === true);
  },
};
