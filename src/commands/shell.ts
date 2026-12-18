import { readConfig, readSecrets } from '../config.js';
import { exec, gitIdentity, penEnv, penSpec, startContainer } from '../devcontainer.js';
import { mainContainer } from '../docker.js';
import { PenError } from '../errors.js';
import { buildLog, secretsFile } from '../paths.js';
import { requireRecord, touch } from '../record.js';
import { hasClone } from '../state.js';
import { ensureTools } from '../tools.js';
import type { Command } from './index.js';

/** Runs the user's own shell from the container's passwd, or bash, or sh. */
export const SHELL_SCRIPT = [
  'shell=$(getent passwd "$(id -un)" 2>/dev/null | cut -d: -f7)',
  'case "$shell" in ""|*/nologin|*/false) shell= ;; esac',
  '[ -n "$shell" ] && [ -x "$shell" ] || shell=$(command -v bash || command -v sh)',
  'exec "$shell"',
].join('\n');

export async function penShell(name: string): Promise<number> {
  const record = requireRecord(name);
  if (!hasClone(record)) {
    throw new PenError(
      `${name} is removed, so there's no container to open a shell in.`,
      `Run \`pen resume ${name}\` first: it clones the repo again and rebuilds the container.`,
    );
  }
  const config = readConfig();
  const secrets = readSecrets();
  const spec = penSpec(record, config);
  const identity = await gitIdentity(spec);
  // A container that isn't running needs the tools volume to start.
  if ((await mainContainer(name))?.state !== 'running') await ensureTools(secrets.GH_TOKEN, { daily: false });
  const started = await startContainer(spec, { log: buildLog(name), secretsFile: secretsFile(), secrets, gitIdentity: identity });

  touch(record);
  try {
    const result = await exec(spec, ['sh', '-c', SHELL_SCRIPT], {
      env: penEnv(secrets, started, identity),
      interactive: true,
      check: false,
    });
    return result.code;
  } finally {
    touch(record);
  }
}

export const shellCommand: Command = {
  name: 'shell',
  usage: 'shell <name>',
  summary: "Open a shell in a pen's container, next to Claude",
  details: ['It starts the container if it\'s stopped. You can open as many as you like.'],
  positionals: { min: 1, max: 1 },
  async run({ positionals }) {
    return penShell(positionals[0] ?? '');
  },
};
