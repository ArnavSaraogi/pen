import { execFileSync } from 'node:child_process';
import { vi } from 'vitest';
import { isClaudeRunning } from '../../../src/modules/claude-in-pen/index.js';
import { PenLabel, findPenContainer } from '../../../src/modules/pen-containers/index.js';

export function runDocker(...args: string[]): string {
    return execFileSync('docker', args, { encoding: 'utf8' }).trim();
}

export function listContainerIds(name: string): string[] {
    const ids = runDocker('ps', '-aq', '--no-trunc', '--filter', `label=${PenLabel.Name}=${name}`);
    return ids.split('\n').filter((id) => id !== '');
}

export function deleteContainers(name: string): void {
    const ids = listContainerIds(name);
    if (ids.length > 0) runDocker('rm', '-f', '-v', ...ids);
}

export function inspectContainer(id: string): {
    Config: { Image: string; Labels: Record<string, string>; Env: string[] };
    HostConfig: { Privileged: boolean };
    Mounts: { Source: string; Destination: string; Name?: string }[];
} {
    const [inspection] = JSON.parse(runDocker('inspect', id)) as ReturnType<typeof inspectContainer>[];
    if (inspection === undefined) throw new Error(`no container ${id}`);
    return inspection;
}

export async function isClaudeRunningInPen(name: string): Promise<boolean> {
    const container = await findPenContainer(name);
    return container !== undefined && (await isClaudeRunning(container.id));
}

export async function waitUntilClaudeStops(name: string): Promise<void> {
    await vi.waitUntil(async () => !(await isClaudeRunningInPen(name)), { timeout: 30_000, interval: 250 });
}
