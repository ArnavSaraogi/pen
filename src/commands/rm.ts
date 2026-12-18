import { rmSync } from 'node:fs';
import { generatedDir } from '../devcontainer.js';
import { mainContainer, removeFolderAsRoot, removePenObjects } from '../docker.js';
import { PenError } from '../errors.js';
import { currentBranch, type Work } from '../git.js';
import { logEvent } from '../log.js';
import { buildLog } from '../paths.js';
import { cloneDir, cloneParent, penDir, requireRecord, writeRecord, type PenRecord } from '../record.js';
import { run } from '../run.js';
import { claudeRunning, hasClone, penWork } from '../state.js';
import { HELPER } from '../tools.js';
import type { Command } from './index.js';

/** Deletes a folder, from a helper container if some files in it were made as root. */
export async function deleteFolder(name: string, path: string): Promise<void> {
  try {
    rmSync(path, { recursive: true, force: true });
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code !== 'EACCES' && code !== 'EPERM') throw error;
    await removeFolderAsRoot(name, path);
  }
}

/** The work that isn't on GitHub, in words, or undefined if there's none. */
export function unsavedWork(work: Work): string | undefined {
  const parts: string[] = [];
  if (work.changedFiles > 0) {
    parts.push(`${work.changedFiles} changed file${work.changedFiles === 1 ? '' : 's'}`);
  }
  if (work.unpushed.length > 0) {
    const where = work.unpushed.map((u) => `${u.branch} (${u.commits} commit${u.commits === 1 ? '' : 's'})`).join(', ');
    parts.push(`commits that aren't on GitHub on ${where}`);
  }
  return parts.length === 0 ? undefined : parts.join(', and ');
}

/** Deletes everything of the pen but its record and Claude's folder, or everything with `purge`. */
export async function removePen(record: PenRecord, purge: boolean): Promise<void> {
  const { name } = record;
  await removePenObjects(name);
  rmSync(generatedDir(name), { recursive: true, force: true });
  await deleteFolder(name, cloneParent(name));
  if (purge) {
    rmSync(buildLog(name), { force: true });
    await deleteFolder(name, penDir(name));
  }
}

export async function penRm(name: string, force: boolean, purge: boolean): Promise<number> {
  const record = requireRecord(name);
  const clone = hasClone(record);
  const container = await mainContainer(name);
  const running = container?.state === 'running' ? container : undefined;
  const active = running ? await claudeRunning(running.id) : false;

  let unsaved: string | undefined;
  if (clone) {
    try {
      unsaved = unsavedWork(await penWork(record, container));
    } catch (error) {
      if (!force) {
        throw new PenError(
          `couldn't check ${name} for work that isn't on GitHub: ${(error as Error).message}`,
          `Look in \`pen shell ${name}\`, or add --force to remove it anyway.`,
        );
      }
      unsaved = 'unknown (git failed)';
    }
  }
  if (!force) {
    if (active) {
      throw new PenError(`Claude is working in ${name}.`, 'Let Claude finish and quit it, or add --force to remove the pen anyway.');
    }
    if (unsaved) {
      throw new PenError(
        `${name} has work that isn't on GitHub: ${unsaved}.`,
        `Commit and push it (in \`pen shell ${name}\`, or ask Claude), or add --force to delete it anyway.`,
      );
    }
  }

  // Remember the branch, so pen resume can return to it.
  let branch = record.removedBranch;
  if (clone && !purge) {
    branch = await currentBranch(cloneDir(record));
    const { removedBranch: _old, ...rest } = record;
    writeRecord(branch ? { ...rest, removedBranch: branch } : rest);
  }
  // Stop Claude through the helper first, so it isn't killed with its container.
  if (active && running) await run('docker', ['exec', running.id, HELPER, 'stop'], { check: false });
  await removePen(record, purge);

  const lost = force && (active || unsaved) ? ` (with --force: ${[active ? 'Claude was working' : '', unsaved ? `deleted ${unsaved}` : ''].filter(Boolean).join('; ')})` : '';
  if (purge) {
    logEvent(`purged pen ${name}${lost}`);
    process.stdout.write(`purged ${name}\n`);
  } else if (!clone) {
    process.stdout.write(`${name} is already removed. Its chats are kept; \`pen rm ${name} --purge\` deletes them.\n`);
  } else {
    logEvent(`removed pen ${name}${branch ? ` (on ${branch})` : ''}${lost}`);
    process.stdout.write(
      `removed ${name}. Its chats are kept: \`pen resume ${name}\` brings it back, \`pen rm ${name} --purge\` deletes them.\n`,
    );
  }
  return 0;
}

export const rmCommand: Command = {
  name: 'rm',
  usage: 'rm <name> [--force] [--purge]',
  summary: "Delete a pen's containers, image and clone, keeping its chats",
  details: [
    "It won't while Claude is working, or while there's work that isn't on GitHub, unless you add --force.",
    '--purge deletes everything, chats and build log included.',
  ],
  options: { force: { type: 'boolean' }, purge: { type: 'boolean' } },
  positionals: { min: 1, max: 1 },
  async run({ positionals, values }) {
    return penRm(positionals[0] ?? '', values.force === true, values.purge === true);
  },
};
