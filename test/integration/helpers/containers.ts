import { execFileSync } from 'node:child_process';
import { vi } from 'vitest';
import { isClaudeRunning } from '../../../src/modules/claude-in-pen/index.js';
import type { Config } from '../../../src/modules/config/index.js';
import { PenLabel, findPenContainer } from '../../../src/modules/pen-containers/index.js';
import type { PenRecord } from '../../../src/modules/pen-records/index.js';
import { runInPen, type RunningPen } from '../../../src/modules/run-in-pen/index.js';
import { readSecrets } from '../../../src/modules/secrets/index.js';
import { startPenContainer } from '../../../src/modules/start-pen-container/index.js';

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

export function startPen({ record, config = {} }: { record: PenRecord; config?: Config }): Promise<RunningPen> {
    return startPenContainer({ record, config, secrets: readSecrets(), onProgress: () => undefined });
}

export async function runScript({ pen, script }: { pen: RunningPen; script: string }): Promise<string> {
    const output = await runInPen({ pen, command: ['sh', '-c', script] });
    return output.stdout.trim();
}

export async function isClaudeRunningInPen(name: string): Promise<boolean> {
    const container = await findPenContainer(name);
    return container !== undefined && (await isClaudeRunning(container.id));
}

export async function waitUntilClaudeStops(name: string): Promise<void> {
    await vi.waitUntil(async () => !(await isClaudeRunningInPen(name)), { timeout: 30_000, interval: 250 });
}
