import { mkdirSync } from 'node:fs';
import * as claude from '../agents/claude.js';
import { readConfig, readSecrets } from '../config.js';
import { gitIdentity, imageName, penSpec, startContainer } from '../devcontainer.js';
import { mainContainer } from '../docker.js';
import { PenError } from '../errors.js';
import { clone } from '../git.js';
import { branchExists } from '../github.js';
import { logEvent } from '../log.js';
import { buildLog, secretsFile } from '../paths.js';
import { agentDir, cloneParent, requireRecord, writeRecord, type PenRecord } from '../record.js';
import { claudeRunning, hasClone } from '../state.js';
import { ensureTools } from '../tools.js';
import type { Command } from './index.js';
import { checkMaxRunning, openClaude, requireTokens } from './new.js';
import { deleteFolder } from './rm.js';

/**
 * The branch to clone a removed pen from: the one it was on when removed, if
 * it's still on GitHub, else the one it started from.
 */
export async function branchToRestore(token: string, record: PenRecord): Promise<{ branch: string; note?: string }> {
  const wanted = record.removedBranch;
  if (!wanted || wanted === record.startBranch) return { branch: record.startBranch };
  if (await branchExists(token, record.repo, wanted)) return { branch: wanted };
  return {
    branch: record.startBranch,
    note: `${wanted} isn't on GitHub anymore (merged and deleted, perhaps), so ${record.name} starts again from ${record.startBranch}.`,
  };
}

export async function penResume(name: string, pick: boolean): Promise<number> {
  const record = requireRecord(name);
  const secrets = readSecrets();
  const token = requireTokens(secrets);
  const config = readConfig();
  const spec = penSpec(record, config);

  const container = await mainContainer(name);
  const running = container?.state === 'running';
  if (running && container && (await claudeRunning(container.id))) {
    throw new PenError(
      `Claude is already open for ${name} in another terminal.`,
      `Switch to that terminal. To stop Claude from here instead, run \`pen stop ${name} --force\`.`,
    );
  }
  if (!running) await checkMaxRunning(config, name);

  // Removed (or pen new was interrupted before the clone was done): clone again.
  if (!hasClone(record)) {
    const { branch, note } = await branchToRestore(token, record);
    if (note) process.stderr.write(`${note}\n`);
    await deleteFolder(name, cloneParent(name));
    mkdirSync(cloneParent(name), { recursive: true });
    process.stderr.write(`cloning ${record.repo} (${branch})\n`);
    await clone({ token, repo: record.repo, branch, dir: spec.clone });
    logEvent(`cloned ${record.repo} (${branch}) again for pen ${name}`);
  }

  await ensureTools(token);
  const started = await startContainer(spec, {
    log: buildLog(name),
    secretsFile: secretsFile(),
    secrets,
    gitIdentity: await gitIdentity(spec),
    // pen new records the image once the container is up and the dotfiles installed.
    dotfilesPending: record.image === undefined,
  });
  if (!running) logEvent(`started pen ${name}`);
  const { removedBranch: _removed, ...rest } = record;
  const current: PenRecord = { ...rest, image: imageName(name) };
  writeRecord(current);

  let chat: 'continue' | 'pick' | 'new' = pick ? 'pick' : 'continue';
  if (!claude.hasChat(agentDir(name), started.workspace)) {
    process.stderr.write(`no chats in ${name} yet, so ${claude.name} starts a new one.\n`);
    chat = 'new';
  }
  return openClaude(current, spec, started, secrets, chat);
}

export const resumeCommand: Command = {
  name: 'resume',
  usage: 'resume <name> [--pick]',
  summary: `Open ${claude.name} in a pen again, continuing the latest chat`,
  details: [
    'It rebuilds whatever is missing first: starts a stopped container, or clones and builds a removed pen again.',
    '--pick lets you choose an older chat instead of the latest.',
  ],
  options: { pick: { type: 'boolean' } },
  positionals: { min: 1, max: 1 },
  async run({ positionals, values }) {
    return penResume(positionals[0] ?? '', values.pick === true);
  },
};
