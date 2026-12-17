import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { githubToken, type Secrets } from '../../src/config.js';
import { LABEL_MAIN, LABEL_NAME, penContainers } from '../../src/docker.js';
import { cliImageName, exec, penEnv, startContainer, type PenSpec, type Started } from '../../src/devcontainer.js';
import { clone } from '../../src/git.js';
import { buildLog, secretsFile } from '../../src/paths.js';
import { agentDir, cloneDir, createPen, newRecord } from '../../src/record.js';
import { PLAYGROUND, labelled, makeDotfiles, removeLabelled, useRealSecrets, useStubTools } from './helpers.js';

const identity = { name: 'Pen Test', email: 'pen-test@example.com' };
const suffix = Math.random().toString(36).slice(2, 7);
const made: string[] = [];

let secrets: Secrets;
beforeAll(async () => {
  secrets = useRealSecrets();
  await useStubTools();
});
afterAll(() => {
  for (const name of made) removeLabelled(name);
});

/** Creates a pen's record and clone of the given branch, ready for its container. */
async function preparePen(name: string, branch: string, dotfiles?: string): Promise<PenSpec> {
  made.push(name);
  const record = newRecord(name, PLAYGROUND, branch);
  createPen(record);
  await clone({ token: githubToken(secrets), repo: PLAYGROUND, branch, dir: cloneDir(record) });
  return {
    name,
    clone: cloneDir(record),
    agentDir: agentDir(name),
    dotfiles: dotfiles ? { path: dotfiles, install: 'install.sh' } : undefined,
  };
}

function start(spec: PenSpec, withIdentity = true): Promise<Started> {
  return startContainer(spec, {
    log: buildLog(spec.name),
    secretsFile: secretsFile(),
    secrets,
    ...(withIdentity ? { gitIdentity: identity } : {}),
  });
}

async function sh(spec: PenSpec, started: Started, script: string, withIdentity = true): Promise<string> {
  const result = await exec(spec, ['sh', '-c', script], {
    env: penEnv(secrets, started, withIdentity ? identity : undefined),
  });
  return result.stdout.trim();
}

function inspectContainer(id: string) {
  return JSON.parse(execFileSync('docker', ['inspect', id], { encoding: 'utf8' }))[0];
}

function tokenValues(): string[] {
  return Object.values(secrets);
}

describe('an image-based pen (the simple branch)', () => {
  const name = `test-simple-${suffix}`;
  let spec: PenSpec;
  let started: Started;
  let dotfiles: string;

  it('builds and starts the container, with the dotfiles installed', async () => {
    dotfiles = makeDotfiles();
    spec = await preparePen(name, 'simple', dotfiles);
    started = await start(spec);
    expect(started).toMatchObject({ created: true, user: 'node', home: '/home/node', workspace: '/workspaces/pen-playground' });
    expect(await sh(spec, started, 'cat ~/.dotfiles-installs')).toBe('installed');
  }, 600_000);

  it('labels the container and every image it uses, and leaves no unlabelled build tag', () => {
    const containers = labelled(name).containers;
    expect(containers).toHaveLength(1);
    expect(inspectContainer(containers[0]!).Config.Labels[LABEL_MAIN]).toBe('true');
    const image = inspectContainer(containers[0]!).Image;
    expect(labelled(name).images).toContain(image.replace('sha256:', '').slice(0, 12));
    expect(() => execFileSync('docker', ['image', 'inspect', cliImageName(spec.clone)], { stdio: 'ignore' })).toThrow();
  });

  it('mounts the clone, the Claude folder, the dotfiles and the tools', async () => {
    const mounts = Object.fromEntries(
      (inspectContainer(started.containerId).Mounts as { Source: string; Destination: string; Name?: string }[]).map((m) => [
        m.Destination,
        m.Name ?? m.Source,
      ]),
    );
    expect(mounts['/home/node/.claude']).toBe(spec.agentDir);
    expect(mounts['/home/node/dotfiles']).toBe(dotfiles);
    expect(mounts['/opt/pen']).toBe('pen-tools-stub');
    expect(mounts['/workspaces/pen-playground']).toBe(spec.clone);
  });

  it("runs commands as the user, in the clone, with the tools on PATH and the repo's tests passing", async () => {
    expect(await sh(spec, started, 'id -un && pwd && command -v gh && command -v claude')).toBe(
      'node\n/workspaces/pen-playground\n/opt/pen/bin/gh\n/opt/pen/bin/claude',
    );
    expect(await sh(spec, started, 'npm test 2>&1 | grep "^# pass"')).toBe('# pass 1');
  });

  it('gives commands the tokens, git credentials and identity without saving them in the container', async () => {
    expect(await sh(spec, started, 'test "$GH_TOKEN" = "$(cat /dev/null)$GH_TOKEN" && echo ${GH_TOKEN:+set}')).toBe('set');
    expect(await sh(spec, started, 'git config user.name && git config user.email')).toBe(`${identity.name}\n${identity.email}`);
    // git reaches the private repo through the credential helper.
    expect(await sh(spec, started, 'git ls-remote origin refs/heads/simple | wc -l')).toBe('1');

    const env = (inspectContainer(started.containerId).Config.Env as string[]).join('\n');
    for (const token of tokenValues()) expect(env.includes(token)).toBe(false);
    const found = await sh(
      spec,
      started,
      'for t in "$GH_TOKEN" "${CLAUDE_CODE_OAUTH_TOKEN:-}${ANTHROPIC_API_KEY:-}"; do grep -rlsF "$t" /home /workspaces /tmp /etc 2>/dev/null; done; true',
    );
    expect(found).toBe('');
  });

  it('keeps the build output in the build log, with tokens hidden', () => {
    const log = readFileSync(buildLog(name), 'utf8');
    expect(log).toContain('devcontainer up');
    expect(log).toContain('dotfiles installed');
    for (const token of tokenValues()) expect(log.includes(token)).toBe(false);
  });

  it('starts a stopped container again without installing the dotfiles again', async () => {
    execFileSync('docker', ['stop', '-t', '1', started.containerId], { stdio: 'ignore' });
    const again = await start(spec);
    expect(again.created).toBe(false);
    expect(again.containerId).toBe(started.containerId);
    expect(await sh(spec, again, 'cat ~/.dotfiles-installs')).toBe('installed');
  }, 300_000);

  it('uses your git identity only when there are no dotfiles', async () => {
    expect(await sh(spec, started, 'git config user.name || echo none', false)).toBe('none');
  });
});

describe('a Compose pen (the main branch)', () => {
  const first = `test-compose-${suffix}`;
  const second = `test-compose2-${suffix}`;
  let specs: PenSpec[];
  let starts: Started[];

  it('builds and starts both pens, each with its own database, and the tests pass', async () => {
    specs = [await preparePen(first, 'main'), await preparePen(second, 'main')];
    starts = [];
    for (const spec of specs) starts.push(await start(spec));
    expect(starts[0]).toMatchObject({ created: true, user: 'node', workspace: '/workspaces/pen-playground' });
    expect(await sh(specs[0]!, starts[0]!, 'npm test 2>&1 | grep -E "^# (pass|fail)"')).toBe('# pass 4\n# fail 0');
  }, 900_000);

  it('labels every container, volume, network and built image of the project', async () => {
    const objects = labelled(first);
    expect(objects.containers).toHaveLength(2);
    expect(objects.volumes).toHaveLength(1);
    expect(objects.networks).toHaveLength(1);
    expect(objects.images.length).toBeGreaterThanOrEqual(1);
    const containers = await penContainers(first);
    expect(containers.map((c) => c.main)).toEqual([true, false]);
    for (const container of containers) {
      const labels = inspectContainer(container.id).Config.Labels;
      expect(labels[LABEL_NAME]).toBe(first);
      expect(labels['com.docker.compose.project']).toBe(`pen-${first}`);
    }
    expect(() => execFileSync('docker', ['image', 'inspect', cliImageName(specs[0]!.clone)], { stdio: 'ignore' })).toThrow();
  });

  it('mounts the Claude folder and the tools into the app container', () => {
    const mounts = (inspectContainer(starts[0]!.containerId).Mounts as { Source: string; Destination: string; Name?: string }[]).map(
      (m) => `${m.Name ?? m.Source} -> ${m.Destination}`,
    );
    expect(mounts).toContain(`${specs[0]!.agentDir} -> /home/node/.claude`);
    expect(mounts).toContain('pen-tools-stub -> /opt/pen');
  });

  it("keeps each pen's services separate", async () => {
    const query = (sql: string) =>
      `SQL=${JSON.stringify(sql)} node -e 'const pg=require("pg");const c=new pg.Client({connectionString:process.env.DATABASE_URL});c.connect().then(()=>c.query(process.env.SQL)).then(r=>{console.log(JSON.stringify(r.rows));return c.end()})'`;
    await sh(specs[0]!, starts[0]!, query('create table if not exists only_in_first (x int)'));
    expect(await sh(specs[0]!, starts[0]!, query("select to_regclass('only_in_first') as t"))).toBe('[{"t":"only_in_first"}]');
    expect(await sh(specs[1]!, starts[1]!, query("select to_regclass('only_in_first') as t"))).toBe('[{"t":null}]');
  });
});
