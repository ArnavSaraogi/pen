import { HELPER } from '../tools.js';
import { penContainers, stopContainers } from '../docker.js';
import { PenError, UsageError } from '../errors.js';
import { logEvent } from '../log.js';
import { listRecords, requireRecord, type PenRecord } from '../record.js';
import { run } from '../run.js';
import { claudeRunning, hasClone } from '../state.js';
import type { Command } from './index.js';

export type StopOutcome = 'stopped' | 'not running' | 'active';

/**
 * Stops every running container of the pen (with Compose, its services too).
 * An active pen is left alone unless `force` is given; then pen's helper
 * stops Claude first, so it isn't killed with its container.
 */
export async function stopPen(record: PenRecord, force: boolean): Promise<StopOutcome> {
  const containers = await penContainers(record.name);
  const running = containers.filter((container) => container.state === 'running');
  if (running.length === 0) return 'not running';
  const main = running.find((container) => container.main);
  const active = main ? await claudeRunning(main.id) : false;
  if (active && !force) return 'active';
  if (active && main) await run('docker', ['exec', main.id, HELPER, 'stop'], { check: false });
  await stopContainers(running.map((container) => container.id));
  logEvent(`stopped pen ${record.name}${active ? ' (Claude was working, --force)' : ''}`);
  return 'stopped';
}

function activeError(names: string[]): PenError {
  const which = names.length === 1 ? `Claude is working in ${names[0]}` : `Claude is working in ${names.join(', ')}`;
  return new PenError(`${which}, and stopping would stop it mid-task.`, 'Let Claude finish, or add --force to stop it anyway.');
}

export async function penStop(name: string | undefined, all: boolean, force: boolean): Promise<number> {
  if (all === (name !== undefined)) throw new UsageError('give the name of a pen to stop, or --all, but not both.');

  if (name !== undefined) {
    const record = requireRecord(name);
    const outcome = await stopPen(record, force);
    if (outcome === 'active') throw activeError([name]);
    if (outcome === 'not running') {
      process.stdout.write(hasClone(record) ? `${name} is already stopped.\n` : `${name} is removed, so there's nothing to stop.\n`);
    } else {
      process.stdout.write(`stopped ${name}\n`);
    }
    return 0;
  }

  const stopped: string[] = [];
  const active: string[] = [];
  for (const record of listRecords()) {
    const outcome = await stopPen(record, force);
    if (outcome === 'stopped') stopped.push(record.name);
    if (outcome === 'active') active.push(record.name);
  }
  if (stopped.length > 0) process.stdout.write(`stopped ${stopped.join(', ')}\n`);
  else if (active.length === 0) process.stdout.write('No pens are running.\n');
  if (active.length > 0) throw activeError(active);
  return 0;
}

export const stopCommand: Command = {
  name: 'stop',
  usage: 'stop <name> | --all [--force]',
  summary: 'Stop containers to free memory',
  details: [
    '--all stops every pen on this machine.',
    "It won't stop a pen while Claude is working in it, unless you add --force.",
  ],
  options: { all: { type: 'boolean' }, force: { type: 'boolean' } },
  positionals: { min: 0, max: 1 },
  async run({ positionals, values }) {
    return penStop(positionals[0], values.all === true, values.force === true);
  },
};
