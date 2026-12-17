import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { githubToken } from '../../src/config.js';
import { LABEL_TOOLS, ensureVolume } from '../../src/docker.js';
import { HELPER_VERSION, TOOLS_ROOT, ensureTools, toolVersions, update, updateIsDue } from '../../src/tools.js';
import { useRealSecrets } from './helpers.js';

// A throwaway tools volume, labelled like the real one.
const volume = `pen-tools-test-${randomBytes(4).toString('hex')}`;
const foreign = `${volume}-foreign`;
process.env.PEN_TOOLS_VOLUME = volume;

const PEN_IMAGE = 'mcr.microsoft.com/devcontainers/javascript-node:22-bookworm';

let token: string;
beforeAll(() => {
  token = githubToken(useRealSecrets());
});
afterAll(() => {
  for (const name of [volume, foreign]) execFileSync('docker', ['volume', 'rm', '-f', name], { stdio: 'ignore' });
});

function inPen(command: string): string {
  return execFileSync(
    'docker',
    ['run', '--rm', '-u', 'node', '--mount', `type=volume,source=${volume},target=${TOOLS_ROOT}`, PEN_IMAGE, 'sh', '-c', command],
    { encoding: 'utf8' },
  );
}

describe('the tools volume', () => {
  it('installs Claude Code, gh and the helper, which run in a pen as a non-root user', async () => {
    expect(await toolVersions()).toBeUndefined();
    const results = await update(token);
    expect(results.map((r) => [r.tool, r.from])).toEqual([
      ['Claude Code', undefined],
      ['gh', undefined],
    ]);
    const versions = await toolVersions();
    expect(versions?.claude).toMatch(/^\d+\.\d+\.\d+$/);
    expect(versions?.gh).toMatch(/^\d+\.\d+\.\d+$/);
    expect(versions?.helper).toBe(HELPER_VERSION);
    expect(updateIsDue()).toBe(false);

    const output = inPen('/opt/pen/bin/claude --version && /opt/pen/bin/gh --version && /opt/pen/bin/pen-helper version');
    expect(output).toContain(`${versions?.claude} (Claude Code)`);
    expect(output).toContain(`gh version ${versions?.gh}`);
    expect(output.trim().endsWith(String(HELPER_VERSION))).toBe(true);

    // Only the tools themselves are left in the volume: no installer state.
    expect(inPen('cd /opt/pen && find . -maxdepth 2 -not -name ".lock" | sort').trim().split('\n')).toEqual([
      '.',
      './bin',
      './bin/claude',
      './bin/gh',
      './bin/pen-helper',
      './claude',
      `./claude/${versions?.claude}`,
      './gh',
      `./gh/${versions?.gh}`,
    ]);
  }, 600_000);

  it('installs nothing when everything is already the newest', async () => {
    const results = await update(token);
    for (const result of results) expect(result.from).toBe(result.to);
    await ensureTools(token);
  }, 120_000);

  it("won't touch a volume by that name that pen didn't make", async () => {
    execFileSync('docker', ['volume', 'create', foreign], { stdio: 'ignore' });
    await expect(ensureVolume(foreign, LABEL_TOOLS)).rejects.toThrow("that pen didn't make");
  });
});
