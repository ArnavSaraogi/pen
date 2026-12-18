import { createHash } from 'node:crypto';
import { mkdirSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import * as claude from './agents/claude.js';
import { dotfiles, type Config, type Secrets } from './config.js';
import { LABEL_MAIN, LABEL_NAME, imageLabels, inspect, mainContainer } from './docker.js';
import { PenError } from './errors.js';
import { gitAuthEnv, hostGitIdentity } from './git.js';
import { buildsDir } from './paths.js';
import { agentDir, cloneDir, type PenRecord } from './record.js';
import { RunError, run, type RunOptions, type RunResult } from './run.js';
import { HELPER, TOOLS_ROOT, toolsVolume } from './tools.js';

/** What pen needs to build and run a pen's container. */
export interface PenSpec {
  name: string;
  /** The clone on the machine: the devcontainer workspace folder. */
  clone: string;
  /** Claude's folder on the machine, mounted at ~/.claude. */
  agentDir: string;
  dotfiles: { path: string; install: string } | undefined;
}

/** The spec for a pen with a record, using the dotfiles in config.json. */
export function penSpec(record: PenRecord, config: Config): PenSpec {
  return { name: record.name, clone: cloneDir(record), agentDir: agentDir(record.name), dotfiles: dotfiles(config) };
}

/** The image pen builds for each pen, and the Compose project name. */
export function imageName(name: string): string {
  return `pen-${name}`;
}

export function projectName(name: string): string {
  return `pen-${name}`;
}

/** The generated config pen starts the pen's container with. */
export function generatedDir(name: string): string {
  return join(buildsDir(), name);
}

function overridePath(name: string): string {
  return join(generatedDir(name), 'devcontainer.json');
}

/** The devcontainer CLI's options that pick the pen's main container and pen's config. */
function target(spec: PenSpec): string[] {
  return [
    '--workspace-folder', spec.clone,
    '--override-config', overridePath(spec.name),
    '--id-label', `${LABEL_NAME}=${spec.name}`,
    '--id-label', `${LABEL_MAIN}=true`,
  ];
}

/** Every devcontainer run gets the pen's own Compose project, so pens of one repo don't share services. */
function cliEnv(name: string): Record<string, string> {
  return { COMPOSE_PROJECT_NAME: projectName(name) };
}

/**
 * The name the devcontainer CLI gives the images it builds for a workspace
 * folder (its own `vsc-<folder>-<sha256 of the path>`, cleaned up as it does).
 */
export function cliImageName(clone: string): string {
  const name = `vsc-${basename(clone)}-${createHash('sha256').update(clone).digest('hex')}`;
  return name
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '')
    .replace(/(\.[._-]|_[.-]|__[._-]|-+[._])[._-]*/g, (_match, start: string) => start.slice(0, -1));
}

// ---------------------------------------------------------------------------
// The repo's config

export type ConfigKind = 'image' | 'dockerfile' | 'compose';

export interface RepoConfig {
  /** The config, with variables filled in, as the devcontainer CLI reads it. */
  configuration: Record<string, unknown>;
  /** Where it is in the clone. */
  file: string;
  kind: ConfigKind;
}

export async function readConfig(spec: PenSpec): Promise<RepoConfig> {
  let result: RunResult;
  try {
    result = await run('devcontainer', ['read-configuration', '--workspace-folder', spec.clone, '--log-format', 'json'], {
      env: cliEnv(spec.name),
    });
  } catch (error) {
    if (error instanceof RunError) {
      throw new PenError(
        `couldn't read the repo's devcontainer config: ${error.message}`,
        'pen needs .devcontainer/devcontainer.json or .devcontainer.json at the top of the repo.',
      );
    }
    throw error;
  }
  const output = JSON.parse(result.stdout) as { configuration: Record<string, unknown> & { configFilePath?: { fsPath?: string } } };
  const { configFilePath, ...configuration } = output.configuration;
  const file = configFilePath?.fsPath ?? join(spec.clone, '.devcontainer', 'devcontainer.json');
  let kind: ConfigKind;
  if (configuration.dockerComposeFile !== undefined) kind = 'compose';
  else if (typeof configuration.image === 'string') kind = 'image';
  else if (configuration.build !== undefined || configuration.dockerFile !== undefined) kind = 'dockerfile';
  else {
    throw new PenError(
      `the devcontainer config in ${file} has no image, Dockerfile or Compose file.`,
      'Set "image", "build" or "dockerComposeFile" in it.',
    );
  }
  return { configuration, file, kind };
}

// ---------------------------------------------------------------------------
// Building

/**
 * Builds the pen's image with the devcontainer CLI (features included) and
 * makes sure it carries pen's label: the CLI doesn't label Compose images, so
 * pen adds a one-line label layer then. Images built on top of it later (the
 * CLI's user-ID layer) inherit the label. The CLI's own unlabelled tag from a
 * Compose build is removed, since nothing else uses it.
 */
async function buildImage(spec: PenSpec, log: string): Promise<void> {
  const image = imageName(spec.name);
  await run(
    'devcontainer',
    ['build', '--workspace-folder', spec.clone, '--image-name', image, '--label', `${LABEL_NAME}=${spec.name}`, '--log-format', 'text'],
    { env: cliEnv(spec.name), logFile: log },
  );
  if ((await imageLabels(image))?.[LABEL_NAME] !== spec.name) {
    await run('docker', ['build', '--label', `${LABEL_NAME}=${spec.name}`, '--tag', image, '-'], {
      input: `FROM ${image}\n`,
      logFile: log,
    });
  }
  const leftover = cliImageName(spec.clone);
  const leftoverLabels = await imageLabels(leftover);
  if (leftoverLabels !== undefined && leftoverLabels[LABEL_NAME] !== spec.name) {
    await run('docker', ['image', 'rm', leftover], { logFile: log });
  }
}

export interface PenUser {
  user: string;
  home: string;
}

/** The user Claude runs as: the config's remoteUser, else containerUser, else the image's user. */
export function userFromMetadata(metadata: unknown, imageUser: string | undefined): string {
  let remoteUser: string | undefined;
  let containerUser: string | undefined;
  for (const entry of Array.isArray(metadata) ? metadata : [metadata]) {
    if (typeof entry !== 'object' || entry === null) continue;
    const { remoteUser: remote, containerUser: container } = entry as { remoteUser?: unknown; containerUser?: unknown };
    if (typeof remote === 'string' && remote !== '') remoteUser = remote;
    if (typeof container === 'string' && container !== '') containerUser = container;
  }
  const user = remoteUser ?? containerUser ?? (imageUser || 'root');
  return user.split(':')[0] ?? user;
}

const ROOT_HINT =
  'Claude refuses to skip permission prompts as root. Set "remoteUser" in devcontainer.json to a non-root user (in the devcontainers images, "node" or "vscode").';

/**
 * Works out the user and their home folder from the built image, before the
 * container exists, since the mounts under ~ need it. Also checks the image is
 * Debian or Ubuntu based and has git.
 */
async function imageUser(spec: PenSpec): Promise<PenUser> {
  const image = imageName(spec.name);
  const inspected = await inspect('image', image);
  if (!inspected) throw new PenError(`the image ${image} is missing.`, `Run \`pen resume ${spec.name}\` to build it again.`);
  const labels = (inspected.Config?.Labels ?? {}) as Record<string, string>;
  let metadata: unknown = [];
  try {
    metadata = JSON.parse(labels['devcontainer.metadata'] ?? '[]');
  } catch {
    metadata = [];
  }
  const user = userFromMetadata(metadata, inspected.Config?.User as string | undefined);
  if (user === 'root' || user === '0') throw new PenError(`the container would run as root.`, ROOT_HINT);

  const script = [
    'entry=$(getent passwd "$1" 2>/dev/null || grep "^$1:" /etc/passwd)',
    'echo "uid=$(echo "$entry" | cut -d: -f3)"',
    'echo "home=$(echo "$entry" | cut -d: -f6)"',
    'test -f /etc/debian_version && echo debian=yes',
    'command -v git >/dev/null 2>&1 && echo git=yes',
    'true',
  ].join('\n');
  const result = await run('docker', [
    'run', '--rm', '--label', `${LABEL_NAME}=${spec.name}`, '--entrypoint', 'sh', image, '-c', script, 'sh', user,
  ]);
  const facts = Object.fromEntries(
    result.stdout
      .trim()
      .split('\n')
      .map((line) => [line.slice(0, line.indexOf('=')), line.slice(line.indexOf('=') + 1)]),
  );
  if (facts.debian !== 'yes') {
    throw new PenError(
      "the container isn't Debian or Ubuntu based, which pen needs.",
      'Use a Debian- or Ubuntu-based image, as most devcontainer images are (Alpine isn\'t supported).',
    );
  }
  if (!facts.home) throw new PenError(`the container has no user "${user}".`, 'Check "remoteUser" in devcontainer.json.');
  if (facts.uid === '0') throw new PenError(`the container's user "${user}" is root.`, ROOT_HINT);
  if (facts.git !== 'yes') {
    throw new PenError(
      'the container has no git, which Claude needs.',
      'Install git in the image, or add the feature "ghcr.io/devcontainers/features/git:1" to devcontainer.json.',
    );
  }
  return { user, home: facts.home };
}

/** For a container that already exists: the user from its labels, the home from its ~/.claude mount. */
async function containerUser(spec: PenSpec, id: string): Promise<PenUser> {
  const inspected = await inspect('container', id);
  if (!inspected) throw new PenError(`the container for ${spec.name} disappeared.`, `Run \`pen resume ${spec.name}\`: it builds what's missing.`);
  let metadata: unknown = [];
  try {
    metadata = JSON.parse((inspected.Config?.Labels ?? {})['devcontainer.metadata'] ?? '[]');
  } catch {
    metadata = [];
  }
  const user = userFromMetadata(metadata, inspected.Config?.User as string | undefined);
  const mounts = (inspected.Mounts ?? []) as { Source?: string; Destination?: string }[];
  const agentMount = mounts.find((m) => m.Source === spec.agentDir);
  if (!agentMount?.Destination) {
    throw new PenError(
      `the container for ${spec.name} doesn't have its Claude folder mounted.`,
      `It wasn't made by this pen: remove it with \`docker rm -f ${id.slice(0, 12)}\` and run \`pen resume ${spec.name}\`.`,
    );
  }
  return { user, home: dirname(agentMount.Destination) };
}

// ---------------------------------------------------------------------------
// The generated config

function quote(value: string): string {
  return JSON.stringify(value);
}

/**
 * A Compose file layered on the repo's, which labels every service, volume
 * and network with the pen's name, and points the main service at pen's image.
 */
export function composeOverride(
  model: { services?: Record<string, { build?: unknown }>; volumes?: Record<string, { external?: unknown }>; networks?: Record<string, { external?: unknown }> },
  mainService: string,
  name: string,
): string {
  const label = `${LABEL_NAME}: ${quote(name)}`;
  const lines = ["# Generated by pen: labels everything in the pen's Compose project.", 'services:'];
  for (const [service, definition] of Object.entries(model.services ?? {})) {
    lines.push(`  ${quote(service)}:`);
    if (service === mainService) {
      lines.push(`    image: ${quote(imageName(name))}`, '    build: !reset null');
    } else if (definition.build !== undefined) {
      lines.push('    build:', '      labels:', `        ${label}`);
    }
    lines.push('    labels:', `      ${label}`);
  }
  for (const section of ['volumes', 'networks'] as const) {
    const entries = Object.entries(model[section] ?? {}).filter(([, definition]) => !definition?.external);
    if (entries.length === 0) continue;
    lines.push(`${section}:`);
    for (const [entry] of entries) lines.push(`  ${quote(entry)}:`, '    labels:', `      ${label}`);
  }
  return lines.join('\n') + '\n';
}

function asArray(value: unknown): string[] {
  if (Array.isArray(value)) return value.map(String);
  return value === undefined ? [] : [String(value)];
}

/**
 * Writes the config pen starts the container with: the repo's own, pointing
 * at pen's labelled image, with features left out (the image has them).
 */
async function writeOverride(spec: PenSpec, repo: RepoConfig): Promise<void> {
  const config: Record<string, unknown> = { ...repo.configuration };
  delete config.features;
  delete config.overrideFeatureInstallOrder;
  mkdirSync(generatedDir(spec.name), { recursive: true });

  if (repo.kind === 'compose') {
    const files = asArray(config.dockerComposeFile).map((file) => resolve(dirname(repo.file), file));
    const fileArgs = files.flatMap((file) => ['-f', file]);
    const result = await run('docker', ['compose', '--project-name', projectName(spec.name), ...fileArgs, 'config', '--format', 'json', '--no-interpolate'], {
      cwd: dirname(files[0] ?? repo.file),
    });
    const model = JSON.parse(result.stdout);
    const composeFile = join(generatedDir(spec.name), 'compose.yml');
    writeFileSync(composeFile, composeOverride(model, String(config.service), spec.name));
    config.dockerComposeFile = [...files, composeFile];
  } else {
    for (const key of ['build', 'dockerFile', 'context']) delete config[key];
    config.image = imageName(spec.name);
  }
  writeFileSync(overridePath(spec.name), JSON.stringify(config, null, 2) + '\n');
}

// ---------------------------------------------------------------------------
// Starting

export interface Started {
  containerId: string;
  /** Whether this run made the container (so the dotfiles were installed). */
  created: boolean;
  user: string;
  home: string;
  /** Where the clone is in the container. */
  workspace: string;
}

/** The dotfiles install command, run in ~/dotfiles: a script in the folder runs as ./script. */
export function installCommand(dotfiles: { path: string; install: string }): string {
  const [first = '', ...rest] = dotfiles.install.trim().split(/\s+/);
  let isFile = false;
  try {
    isFile = statSync(join(dotfiles.path, first)).isFile();
  } catch {
    isFile = false;
  }
  const program = isFile && !first.includes('/') ? `./${first}` : first;
  return [program, ...rest].join(' ');
}

/**
 * Builds (if needed) and starts the pen's container from the repo's config,
 * with the mounts and labels. The first time, it also runs the dotfiles
 * install. Output goes to the build log; errors point there.
 */
export async function startContainer(
  spec: PenSpec,
  options: {
    log: string;
    secretsFile: string;
    secrets: Secrets;
    gitIdentity?: GitIdentity | undefined;
    /** Install the dotfiles even if the container exists (pen new stopped before it did). */
    dotfilesPending?: boolean;
  },
): Promise<Started> {
  const existing = await mainContainer(spec.name);
  if (existing?.state === 'running' && !options.dotfilesPending) {
    const { user, home } = await containerUser(spec, existing.id);
    return { containerId: existing.id, created: false, user, home, workspace: await workspaceIn(existing.id, spec.clone) };
  }

  mkdirSync(dirname(options.log), { recursive: true });
  try {
    const repo = await readConfig(spec);
    let penUser: PenUser;
    if (existing) {
      if (existing.state !== 'running') process.stderr.write('starting the container...\n');
      penUser = await containerUser(spec, existing.id);
    } else {
      writeFileSync(options.log, '');
      process.stderr.write('building the container (a few minutes the first time for a repo, usually seconds after)\n');
      await buildImage(spec, options.log);
      penUser = await imageUser(spec);
    }
    await writeOverride(spec, repo);

    const mounts = [
      `type=bind,source=${spec.agentDir},target=${penUser.home}/${claude.STATE_MOUNT}`,
      ...(spec.dotfiles ? [`type=bind,source=${spec.dotfiles.path},target=${penUser.home}/dotfiles`] : []),
      `type=volume,source=${toolsVolume()},target=${TOOLS_ROOT},external=true`,
    ];
    const result = await run(
      'devcontainer',
      [
        'up',
        ...target(spec),
        ...mounts.flatMap((mount) => ['--mount', mount]),
        '--secrets-file', options.secretsFile,
        '--skip-post-attach',
        '--log-format', 'text',
      ],
      { env: cliEnv(spec.name), logFile: options.log },
    );
    const outcome = JSON.parse(result.stdout.trim().split('\n').at(-1) ?? '{}') as {
      outcome?: string;
      containerId?: string;
      remoteWorkspaceFolder?: string;
    };
    if (outcome.outcome !== 'success' || !outcome.containerId) {
      throw new PenError(`the devcontainer CLI couldn't start the container.`);
    }

    const started: Started = {
      containerId: outcome.containerId,
      created: !existing,
      ...penUser,
      workspace: await workspaceIn(outcome.containerId, spec.clone),
    };
    if ((started.created || options.dotfilesPending) && spec.dotfiles) {
      process.stderr.write('installing your dotfiles...\n');
      await exec(spec, ['sh', '-c', `cd "$HOME/dotfiles" && ${installCommand(spec.dotfiles)}`], {
        env: penEnv(options.secrets, started, options.gitIdentity),
        logFile: options.log,
      });
    }
    return started;
  } catch (error) {
    if (error instanceof PenError) {
      const message = error instanceof RunError ? error.message.split('\n')[0] : error.message;
      throw new PenError(
        `${existing ? 'starting' : 'building'} the container failed: ${message}`,
        error instanceof RunError ? `The full output is in ${options.log}` : (error.hint ?? `The full output is in ${options.log}`),
      );
    }
    throw error;
  }
}

/** Where the clone is in the container: the destination of the mount that holds it. */
export async function workspaceIn(containerId: string, clone: string): Promise<string> {
  const inspected = await inspect('container', containerId);
  const mounts = (inspected?.Mounts ?? []) as { Source?: string; Destination?: string }[];
  let best: { source: string; destination: string } | undefined;
  for (const { Source: source, Destination: destination } of mounts) {
    if (!source || !destination) continue;
    if ((clone === source || clone.startsWith(source + '/')) && source.length > (best?.source.length ?? -1)) {
      best = { source, destination };
    }
  }
  if (!best) return `/workspaces/${basename(clone)}`;
  return best.destination + clone.slice(best.source.length);
}

// ---------------------------------------------------------------------------
// Running commands inside

/** Your git name and email, for pens without dotfiles. */
export interface GitIdentity {
  name: string;
  email: string;
}

/** Your git identity for the pen: none if your dotfiles set it up, else git's on this machine. */
export async function gitIdentity(spec: PenSpec): Promise<GitIdentity | undefined> {
  return spec.dotfiles ? undefined : await hostGitIdentity();
}

/**
 * The environment for every command pen runs in a pen: the tokens (never
 * saved in the container), git's credential helper, Claude's own settings,
 * and your git identity when there are no dotfiles.
 */
export function penEnv(secrets: Secrets, where: { home: string }, identity?: GitIdentity): Record<string, string> {
  const identityConfig: [string, string][] = identity ? [['user.name', identity.name], ['user.email', identity.email]] : [];
  return {
    ...secrets,
    ...gitAuthEnv(undefined, identityConfig),
    ...claude.env(where.home),
  };
}

/**
 * Runs a command in the pen's main container as its user, with the
 * environment given and pen's tools first on the PATH the container sets up
 * (setting PATH itself would drop what the container's login environment adds).
 */
export function exec(
  spec: PenSpec,
  command: string[],
  options: { env: Record<string, string> } & Pick<RunOptions, 'interactive' | 'logFile' | 'check' | 'onSpawn'>,
): Promise<RunResult> {
  const remoteEnv = Object.entries(options.env).flatMap(([key, value]) => ['--remote-env', `${key}=${value}`]);
  const { env: _env, ...runOptions } = options;
  const withTools = ['sh', '-c', `PATH="${TOOLS_ROOT}/bin:$PATH"; export PATH; exec "$@"`, 'pen', ...command];
  return run('devcontainer', ['exec', ...target(spec), ...remoteEnv, ...withTools], { ...runOptions, env: cliEnv(spec.name) });
}

// ---------------------------------------------------------------------------
// Claude in your terminal

/** The helper's exit code when Claude is already running in the pen. */
const ALREADY_RUNNING = 75;

/**
 * Opens Claude in your terminal through pen's helper, which records its
 * process. If the terminal closes (or pen is told to stop), pen has the
 * helper stop Claude, rather than leave it running unseen. Returns Claude's
 * exit code.
 */
export async function openAgent(
  spec: PenSpec,
  started: Started,
  options: { env: Record<string, string>; args: string[] },
): Promise<number> {
  let stopping: Promise<unknown> | undefined;
  const stopAgent = () => {
    stopping ??= run('docker', ['exec', started.containerId, HELPER, 'stop'], { check: false }).catch(() => undefined);
    return stopping;
  };
  const onHangup = (signal: NodeJS.Signals) => {
    void stopAgent().finally(() => process.exit(128 + (signal === 'SIGHUP' ? 1 : 15)));
  };
  process.on('SIGHUP', onHangup);
  process.on('SIGTERM', onHangup);
  try {
    const result = await exec(spec, [HELPER, 'run', `${TOOLS_ROOT}/bin/${claude.PROGRAM}`, ...options.args], {
      env: options.env,
      interactive: true,
      check: false,
    });
    if (stopping) await stopping;
    if (result.code === ALREADY_RUNNING) {
      throw new PenError(
        `${claude.name} is already open for ${spec.name} in another terminal.`,
        `Switch to that terminal. To stop ${claude.name} from here instead, run \`pen stop ${spec.name} --force\`.`,
      );
    }
    return result.code;
  } finally {
    process.off('SIGHUP', onHangup);
    process.off('SIGTERM', onHangup);
  }
}
