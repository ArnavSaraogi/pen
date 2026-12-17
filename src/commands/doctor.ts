import { accessSync, constants, statSync } from 'node:fs';
import { join } from 'node:path';
import * as claude from '../agents/claude.js';
import { GITHUB_TOKEN, dotfiles, readConfig, readSecrets, secretsFileIsPrivate, type Config, type Secrets } from '../config.js';
import { PenError } from '../errors.js';
import { TOKEN_HELP, tokenAccount } from '../github.js';
import { secretsFile } from '../paths.js';
import { run, type Program } from '../run.js';
import { HELPER_VERSION, toolVersions, toolsVolume } from '../tools.js';
import type { Command } from './index.js';

export type Status = 'ok' | 'warn' | 'fail';

export interface CheckResult {
  status: Status;
  message: string;
  /** What to do about it. */
  fix?: string;
}

export interface DoctorContext {
  config: Config | undefined;
  secrets: Secrets | undefined;
}

/** A group of checks. Later parts of pen add their own. */
export type Check = (context: DoctorContext) => Promise<CheckResult[]>;

/** Compares dotted versions: true when `version` is at least `minimum`. */
export function atLeast(version: string, minimum: string): boolean {
  const a = version.split('.').map((part) => Number.parseInt(part, 10) || 0);
  const b = minimum.split('.').map((part) => Number.parseInt(part, 10) || 0);
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const difference = (a[i] ?? 0) - (b[i] ?? 0);
    if (difference !== 0) return difference > 0;
  }
  return true;
}

function versionIn(text: string): string | undefined {
  return /(\d+\.\d+(?:\.\d+)?)/.exec(text)?.[1];
}

/** Runs a program for a check, turning a missing program into undefined. */
async function tryRun(program: Program, args: string[]) {
  try {
    return await run(program, args, { check: false });
  } catch (error) {
    if (error instanceof PenError) return undefined;
    throw error;
  }
}

const DOCKER_INSTALL = 'Install Docker Engine with the buildx and compose plugins: https://docs.docker.com/engine/install/';

async function checkPlatform(): Promise<CheckResult[]> {
  const supported = process.platform === 'linux' && (process.arch === 'x64' || process.arch === 'arm64');
  return [
    supported
      ? { status: 'ok', message: `Linux ${process.arch === 'x64' ? 'x86_64' : 'arm64'}` }
      : { status: 'fail', message: `${process.platform} ${process.arch} isn't supported`, fix: 'pen runs on Linux, on x86_64 or arm64.' },
  ];
}

async function checkDocker(): Promise<CheckResult[]> {
  const server = await tryRun('docker', ['version', '--format', '{{.Server.Version}}']);
  if (!server) return [{ status: 'fail', message: "Docker isn't installed", fix: DOCKER_INSTALL }];
  if (server.code !== 0) {
    const error = server.stderr.toLowerCase();
    if (error.includes('permission denied')) {
      return [
        {
          status: 'fail',
          message: 'Docker needs sudo',
          fix: 'Add yourself to the docker group (`sudo usermod -aG docker $USER`), then log out and back in.',
        },
      ];
    }
    if (error.includes('cannot connect')) {
      return [{ status: 'fail', message: "Docker isn't running", fix: 'Start it with `sudo systemctl start docker`.' }];
    }
    return [{ status: 'fail', message: `Docker isn't working: ${server.stderr.trim()}`, fix: DOCKER_INSTALL }];
  }

  const results: CheckResult[] = [{ status: 'ok', message: `Docker ${server.stdout.trim()}, usable without sudo` }];
  const buildx = await tryRun('docker', ['buildx', 'version']);
  const buildxVersion = buildx?.code === 0 ? versionIn(buildx.stdout) : undefined;
  results.push(
    buildxVersion
      ? { status: 'ok', message: `Docker buildx ${buildxVersion}` }
      : { status: 'fail', message: "Docker's buildx plugin is missing", fix: DOCKER_INSTALL },
  );
  const compose = await tryRun('docker', ['compose', 'version', '--short']);
  const composeVersion = compose?.code === 0 ? versionIn(compose.stdout) : undefined;
  results.push(
    composeVersion
      ? { status: 'ok', message: `Docker Compose ${composeVersion}` }
      : { status: 'fail', message: "Docker's compose plugin is missing", fix: DOCKER_INSTALL },
  );
  return results;
}

async function checkTools(): Promise<CheckResult[]> {
  const results: CheckResult[] = [];

  const git = await tryRun('git', ['--version']);
  const gitVersion = git?.code === 0 ? versionIn(git.stdout) : undefined;
  if (!gitVersion) results.push({ status: 'fail', message: "git isn't installed", fix: 'Install git 2.36 or newer.' });
  else if (!atLeast(gitVersion, '2.36')) {
    results.push({ status: 'fail', message: `git ${gitVersion} is too old`, fix: 'Install git 2.36 or newer.' });
  } else results.push({ status: 'ok', message: `git ${gitVersion}` });

  const node = process.versions.node;
  results.push(
    atLeast(node, '22.12')
      ? { status: 'ok', message: `Node ${node}` }
      : { status: 'fail', message: `Node ${node} is too old`, fix: 'Install Node 22.12 or newer.' },
  );

  let devcontainer;
  try {
    devcontainer = await run('devcontainer', ['--version'], { check: false });
  } catch {
    devcontainer = undefined;
  }
  results.push(
    devcontainer?.code === 0
      ? { status: 'ok', message: `devcontainer CLI ${devcontainer.stdout.trim()}` }
      : {
          status: 'fail',
          message: "the devcontainer CLI that comes with pen doesn't run",
          fix: 'Reinstall pen from its folder: `npm install && npm run build`.',
        },
  );
  return results;
}

export async function checkTokens({ secrets }: DoctorContext): Promise<CheckResult[]> {
  if (!secrets) return [];
  const results: CheckResult[] = [];

  const [github, claudeCheck] = await Promise.all([
    (async (): Promise<CheckResult> => {
      const token = secrets[GITHUB_TOKEN];
      if (!token) return { status: 'fail', message: 'no GitHub token', fix: TOKEN_HELP };
      try {
        const account = await tokenAccount(token);
        const expires = account.expires ? `, expires ${account.expires}` : '';
        return { status: 'ok', message: `GitHub token works, for ${account.login}${expires}` };
      } catch (error) {
        if (error instanceof PenError) return { status: 'fail', message: error.message, fix: error.hint };
        throw error;
      }
    })(),
    claude.checkToken(secrets),
  ]);
  results.push(github);
  results.push(
    claudeCheck.ok
      ? { status: 'ok', message: claudeCheck.message }
      : { status: 'fail', message: claudeCheck.message, ...(claudeCheck.fix ? { fix: claudeCheck.fix } : {}) },
  );

  if (secretsFileIsPrivate() === false) {
    results.push({
      status: 'fail',
      message: `${secretsFile()} can be read by other users`,
      fix: `Run \`chmod 600 ${secretsFile()}\`.`,
    });
  }
  return results;
}

export async function checkDotfiles({ config }: DoctorContext): Promise<CheckResult[]> {
  if (!config) return [];
  const folder = dotfiles(config);
  if (!folder) {
    return [
      {
        status: 'warn',
        message: 'no dotfiles folder, so pens get plain Claude',
        fix: 'Optional: run `pen setup` to add one (see "Your config" in docs/spec.md).',
      },
    ];
  }
  try {
    if (!statSync(folder.path).isDirectory()) throw new Error('not a folder');
  } catch {
    return [
      {
        status: 'fail',
        message: `the dotfiles folder ${folder.path} doesn't exist`,
        fix: 'Run `pen setup` to change it, or create the folder.',
      },
    ];
  }

  const script = folder.install.trim().split(/\s+/)[0] ?? '';
  const scriptPath = join(folder.path, script);
  let isFile = false;
  try {
    isFile = statSync(scriptPath).isFile();
  } catch {
    isFile = false;
  }
  if (!isFile) {
    if (folder.install !== 'install.sh' && !script.includes('/')) {
      return [{ status: 'ok', message: `dotfiles: ${folder.path}, installed with \`${folder.install}\`` }];
    }
    return [
      {
        status: 'fail',
        message: `the dotfiles folder has no ${script}`,
        fix: `Add an install script at ${scriptPath}, or set "dotfiles.install" in config.json.`,
      },
    ];
  }
  try {
    accessSync(scriptPath, constants.X_OK);
  } catch {
    return [{ status: 'fail', message: `${scriptPath} isn't executable`, fix: `Run \`chmod +x ${scriptPath}\`.` }];
  }
  return [{ status: 'ok', message: `dotfiles: ${folder.path}, installed with ${folder.install}` }];
}

export async function checkPenTools(): Promise<CheckResult[]> {
  let versions;
  try {
    versions = await toolVersions();
  } catch (error) {
    if (!(error instanceof PenError)) throw error;
    return [{ status: 'fail', message: `couldn't read the ${toolsVolume()} volume: ${error.message}`, ...(error.hint ? { fix: error.hint } : {}) }];
  }
  if (!versions?.claude || !versions.gh) {
    return [
      {
        status: 'warn',
        message: `${claude.PRODUCT} and gh for pens aren't installed yet`,
        fix: 'pen installs them with the first pen, or run `pen update` now.',
      },
    ];
  }
  const results: CheckResult[] = [
    { status: 'ok', message: `pens use ${claude.PRODUCT} ${versions.claude} and gh ${versions.gh} (from the ${toolsVolume()} volume)` },
  ];
  if (versions.helper !== HELPER_VERSION) {
    results.push({ status: 'warn', message: "pen's helper in pens is out of date", fix: 'Run `pen update`.' });
  }
  return results;
}

/** Every check, in the order they're shown. */
export const checks: Check[] = [checkPlatform, checkDocker, checkTools, checkPenTools, checkTokens, checkDotfiles];

const marks: Record<Status, string> = { ok: '✓', warn: '!', fail: '✗' };

export async function doctor(): Promise<number> {
  const results: CheckResult[] = [];
  let config: Config | undefined;
  let secrets: Secrets | undefined;
  try {
    config = readConfig();
  } catch (error) {
    if (!(error instanceof PenError)) throw error;
    results.push({ status: 'fail', message: error.message, ...(error.hint ? { fix: error.hint } : {}) });
  }
  try {
    secrets = readSecrets();
  } catch (error) {
    if (!(error instanceof PenError)) throw error;
    results.push({ status: 'fail', message: error.message, ...(error.hint ? { fix: error.hint } : {}) });
  }

  const print = (result: CheckResult) => {
    process.stdout.write(`${marks[result.status]} ${result.message}\n`);
    if (result.fix && result.status !== 'ok') process.stdout.write(`  ${result.fix}\n`);
  };
  results.forEach(print);
  for (const check of checks) {
    const found = await check({ config, secrets });
    found.forEach(print);
    results.push(...found);
  }

  const failures = results.filter((r) => r.status === 'fail').length;
  process.stdout.write(failures === 0 ? '\nAll good.\n' : `\n${failures} problem${failures === 1 ? '' : 's'} to fix.\n`);
  return failures === 0 ? 0 : 1;
}

export const doctorCommand: Command = {
  name: 'doctor',
  usage: 'doctor',
  summary: 'Check everything pen needs, and say how to fix what is wrong',
  positionals: { min: 0, max: 0 },
  run: doctor,
};
