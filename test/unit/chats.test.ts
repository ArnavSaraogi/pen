import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { chatsFolder, hasChat, startArgs } from '../../src/agents/claude.js';

describe("Claude's chats", () => {
  it('are kept per folder, with every character but letters and digits as -', () => {
    expect(chatsFolder('/c', '/workspaces/pen-playground')).toBe('/c/projects/-workspaces-pen-playground');
    expect(chatsFolder('/c', '/workspaces/my_app.v2')).toBe('/c/projects/-workspaces-my-app-v2');
  });

  it('count only when a chat file is there', () => {
    const dir = mkdtempSync(join(tmpdir(), 'pen-chats-'));
    const workspace = '/workspaces/app';
    expect(hasChat(dir, workspace)).toBe(false);
    mkdirSync(chatsFolder(dir, workspace), { recursive: true });
    mkdirSync(join(chatsFolder(dir, workspace), 'memory'));
    expect(hasChat(dir, workspace)).toBe(false);
    writeFileSync(join(chatsFolder(dir, workspace), '22f098f2.jsonl'), '{}\n');
    expect(hasChat(dir, workspace)).toBe(true);
    expect(hasChat(dir, '/workspaces/other')).toBe(false);
  });
});

describe("Claude's start arguments", () => {
  it('skip permission prompts, and continue or pick a chat', () => {
    const base = ['--dangerously-skip-permissions', '--settings', '{"skipDangerousModePermissionPrompt":true}'];
    expect(startArgs('new')).toEqual(base);
    expect(startArgs('continue')).toEqual([...base, '--continue']);
    expect(startArgs('pick')).toEqual([...base, '--resume']);
  });
});
