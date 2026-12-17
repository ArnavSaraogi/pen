import { rmSync } from 'node:fs';
import * as claude from '../agents/claude.js';
import { dotfiles, githubToken, readConfig, readSecrets, type Config, type Secrets } from '../config.js';
import { generatedDir, imageName, openAgent, penEnv, startContainer, type PenSpec, type Started } from '../devcontainer.js';
import { removePenObjects, runningPens } from '../docker.js';
import { PenError } from '../errors.js';
import { clone, hostGitIdentity } from '../git.js';
import { branchExists, findDevcontainerConfig, resolveRepo } from '../github.js';
import { logEvent } from '../log.js';
import { buildLog, secretsFile } from '../paths.js';
import {
  agentDir,
  checkName,
  cloneDir,
  createPen,
  deletePenFolder,
  nameTaken,
  newRecord,
  touch,
  writeRecord,
  type PenRecord,
} from '../record.js';
import { ensureTools } from '../tools.js';
import type { Command } from './index.js';

/** The tokens pen needs before it makes anything. */
export function requireTokens(secrets: Secrets): string {
  const token = githubToken(secrets);
  if (!claude.token(secrets)) {
    throw new PenError(`there's no ${claude.name} token in ${secretsFile()}.`, claude.TOKEN_HELP);
  }
  return token;
}

/** Refuses when `maxRunning` pens are already running. */
export async function checkMaxRunning(config: Config, starting: string): Promise<void> {
  if (config.maxRunning === undefined) return;
  const running = (await runningPens()).filter((name) => name !== starting);
  if (running.length >= config.maxRunning) {
    throw new PenError(
      `${running.length} pen${running.length === 1 ? ' is' : 's are'} running, the most maxRunning in config.json allows.`,
      `Stop one with \`pen stop <name>\` (running: ${running.join(', ')}), or raise maxRunning.`,
    );
  }
}

/** What pen needs to build and run the pen's container. */
export function penSpec(record: PenRecord, config: Config): PenSpec {
  return { name: record.name, clone: cloneDir(record), agentDir: agentDir(record.name), dotfiles: dotfiles(config) };
}

/** Your git identity for the pen: from your dotfiles if there are any, else from git on this machine. */
export async function gitIdentity(spec: PenSpec) {
  return spec.dotfiles ? undefined : await hostGitIdentity();
}

/** Opens Claude in your terminal, recording when the pen was last used. Returns Claude's exit code. */
export async function openClaude(
  record: PenRecord,
  spec: PenSpec,
  started: Started,
  secrets: Secrets,
  chat: 'new' | 'continue' | 'pick',
): Promise<number> {
  process.stderr.write(`starting ${claude.name}...\n`);
  const env = penEnv(secrets, started, await gitIdentity(spec));
  touch(record);
  try {
    return await openAgent(spec, started, { env, args: claude.startArgs(chat) });
  } finally {
    touch(record);
  }
}

export async function penNew(repoArg: string, name: string, from: string | undefined): Promise<number> {
  // 1. Check. Nothing exists yet, so a failure here leaves nothing behind.
  checkName(name);
  if (nameTaken(name)) {
    throw new PenError(
      `the name ${name} is already used on this machine.`,
      `Pick another name, or run \`pen ls --all\` to see the pens here (\`pen rm ${name} --purge\` frees a name).`,
    );
  }
  const secrets = readSecrets();
  const token = requireTokens(secrets);
  const config = readConfig();
  const repo = await resolveRepo(token, repoArg);
  const branch = from ?? repo.defaultBranch;
  if (from !== undefined && !(await branchExists(token, repo.fullName, from))) {
    throw new PenError(`${repo.fullName} has no branch ${from} on GitHub.`, 'Check the branch name, or leave out --from to start from the default branch.');
  }
  if (!(await findDevcontainerConfig(token, repo.fullName, branch))) {
    throw new PenError(
      `${repo.fullName} has no devcontainer config on ${branch}.`,
      "pen needs .devcontainer/devcontainer.json or .devcontainer.json in the repo; see the examples in pen's README.",
    );
  }
  await checkMaxRunning(config, name);

  // 2–4. Clone, container, dotfiles. An error removes what was made; an
  // interruption (Ctrl-C, or the terminal closing) leaves it for `pen resume`.
  const record = newRecord(name, repo.fullName, branch);
  createPen(record);
  const spec = penSpec(record, config);
  let interrupted = false;
  const onInterrupt = () => {
    interrupted = true;
  };
  process.on('SIGINT', onInterrupt);
  process.on('SIGHUP', onInterrupt);
  // A Ctrl-C between programs (during a network call, say) stops at the next step.
  const stopIfInterrupted = () => {
    if (interrupted) throw new PenError('interrupted');
  };
  let started: Started;
  try {
    process.stderr.write(`cloning ${repo.fullName} (${branch})\n`);
    await clone({ token, repo: repo.fullName, branch, dir: spec.clone });
    stopIfInterrupted();
    await ensureTools(token);
    stopIfInterrupted();
    started = await startContainer(spec, {
      log: buildLog(name),
      secretsFile: secretsFile(),
      secrets,
      ...(spec.dotfiles ? {} : { gitIdentity: await hostGitIdentity() }),
    });
    stopIfInterrupted();
    writeRecord({ ...record, image: imageName(name) });
  } catch (error) {
    if (interrupted) {
      logEvent(`pen new for ${name} was interrupted`);
      process.stderr.write(
        `\npen new was interrupted, so ${name} isn't finished. Run \`pen resume ${name}\` to finish it, or \`pen rm ${name} --purge\` to remove it.\n`,
      );
      return 130;
    }
    let cleanup = '';
    try {
      await removePenObjects(name);
      rmSync(generatedDir(name), { recursive: true, force: true });
      deletePenFolder(name);
    } catch (cleanupError) {
      cleanup = ` Cleaning up failed too (${(cleanupError as Error).message}): remove what's left with \`pen rm ${name} --force --purge\`.`;
    }
    logEvent(`pen new for ${name} failed, removed what it made: ${(error as Error).message}`);
    if (error instanceof PenError) {
      const hint = error.hint?.includes(buildLog(name)) ? error.hint : [error.hint, `The build log is ${buildLog(name)}`].filter(Boolean).join('\n');
      throw new PenError(error.message, hint + cleanup);
    }
    throw error;
  } finally {
    process.off('SIGINT', onInterrupt);
    process.off('SIGHUP', onInterrupt);
  }
  logEvent(`created pen ${name} from ${repo.fullName} (${branch})`);

  // 5. Claude.
  return openClaude({ ...record, image: imageName(name) }, spec, started, secrets, 'new');
}

export const newCommand: Command = {
  name: 'new',
  usage: 'new <repo> <name> [--from <branch>]',
  summary: `Create a pen and open ${claude.name} in it`,
  details: [
    '<repo> is owner/repo on GitHub, or just repo for one in the GitHub token\'s account.',
    '<name> is lowercase letters, digits and dashes, starting with a letter.',
    '--from <branch> starts from that branch instead of the default one.',
  ],
  options: { from: { type: 'string' } },
  positionals: { min: 2, max: 2 },
  async run({ positionals, values }) {
    const [repo = '', name = ''] = positionals;
    return penNew(repo, name, values.from as string | undefined);
  },
};
