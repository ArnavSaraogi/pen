import { execFileSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { githubToken } from '../../src/config.js';
import { clone, countWork } from '../../src/git.js';
import { branchExists, findDevcontainerConfig, resolveRepo, tokenAccount } from '../../src/github.js';
import { PLAYGROUND, useRealSecrets } from './helpers.js';

let token: string;
beforeAll(() => {
  token = githubToken(useRealSecrets());
});

/** Every file under a folder, recursively. */
function files(dir: string): string[] {
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name));
}

describe('GitHub lookups on pen-playground', () => {
  it('finds the repo by owner/repo, with its default branch', async () => {
    expect(await resolveRepo(token, PLAYGROUND)).toEqual({ fullName: PLAYGROUND, defaultBranch: 'main' });
  });

  it("takes a bare name as a repo in the token's account", async () => {
    const { login } = await tokenAccount(token);
    const repo = await resolveRepo(token, PLAYGROUND.split('/')[1] ?? '');
    expect(repo.fullName).toBe(`${login}/${PLAYGROUND.split('/')[1]}`);
  });

  it("says when a repo can't be found or reached", async () => {
    await expect(resolveRepo(token, `${PLAYGROUND}-does-not-exist`)).rejects.toThrow("can't find");
    await expect(resolveRepo(token, 'a/b/c')).rejects.toThrow("isn't a GitHub repo name");
  });

  it('checks branches', async () => {
    expect(await branchExists(token, PLAYGROUND, 'simple')).toBe(true);
    expect(await branchExists(token, PLAYGROUND, 'no-such-branch')).toBe(false);
  });

  it('finds the devcontainer config on each branch', async () => {
    expect(await findDevcontainerConfig(token, PLAYGROUND, 'main')).toBe('.devcontainer/devcontainer.json');
    expect(await findDevcontainerConfig(token, PLAYGROUND, 'simple')).toBe('.devcontainer/devcontainer.json');
    expect(await findDevcontainerConfig(token, PLAYGROUND, 'no-such-branch')).toBeUndefined();
  });
});

describe('cloning pen-playground', () => {
  it('makes a blobless clone of the starting branch, with no token saved anywhere', async () => {
    const dir = join(mkdtempSync(join(tmpdir(), 'pen-clone-')), 'pen-playground');
    await clone({ token, repo: PLAYGROUND, branch: 'simple', dir });

    const git = (...args: string[]) => execFileSync('git', args, { cwd: dir, encoding: 'utf8' }).trim();
    expect(git('rev-parse', '--abbrev-ref', 'HEAD')).toBe('simple');
    expect(git('config', 'remote.origin.partialclonefilter')).toBe('blob:none');
    expect(git('config', 'remote.origin.url')).toBe(`https://github.com/${PLAYGROUND}.git`);
    expect(git('branch', '-r')).toContain('origin/main');
    expect(statSync(join(dir, '.devcontainer', 'devcontainer.json')).isFile()).toBe(true);

    for (const file of files(join(dir, '.git'))) {
      expect(readFileSync(file).includes(token), `${file} holds the token`).toBe(false);
    }

    expect(await countWork(dir, '/workspaces/pen-playground')).toEqual({ changedFiles: 0, unpushed: [] });
    writeFileSync(join(dir, 'new.txt'), 'x\n');
    expect((await countWork(dir, '/workspaces/pen-playground')).changedFiles).toBe(1);
  });

  it("says what went wrong when the branch doesn't exist", async () => {
    const dir = join(mkdtempSync(join(tmpdir(), 'pen-clone-')), 'pen-playground');
    await expect(clone({ token, repo: PLAYGROUND, branch: 'no-such-branch', dir })).rejects.toThrow(
      `couldn't clone ${PLAYGROUND} (no-such-branch)`,
    );
  });
});
