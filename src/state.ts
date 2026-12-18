import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { workspaceIn } from './devcontainer.js';
import { LABEL_MAIN, LABEL_NAME } from './docker.js';
import { countWork, type Work } from './git.js';
import { cloneDir, repoName, type PenRecord } from './record.js';
import { run } from './run.js';
import { HELPER } from './tools.js';

/**
 * A pen's state, worked out each time from the things themselves (spec,
 * "States"): the clone, the main container, and whether Claude runs in it.
 */
export type PenState = 'active' | 'idle' | 'stopped' | 'removed';

export interface Facts {
  clone: boolean;
  container: 'running' | 'stopped' | 'missing';
  claude: boolean;
}

export function deriveState(facts: Facts): PenState {
  if (!facts.clone) return 'removed';
  if (facts.container !== 'running') return 'stopped';
  return facts.claude ? 'active' : 'idle';
}

export interface MainContainer {
  id: string;
  running: boolean;
}

/** Every pen's main container, by pen name, in one docker call. */
export async function mainContainers(): Promise<Map<string, MainContainer>> {
  const result = await run('docker', [
    'ps', '--all', '--no-trunc', '--filter', `label=${LABEL_MAIN}=true`,
    '--format', `{{.Label "${LABEL_NAME}"}}\t{{.ID}}\t{{.State}}`,
  ]);
  const containers = new Map<string, MainContainer>();
  for (const line of result.stdout.split('\n')) {
    const [name, id, state] = line.split('\t');
    if (name && id) containers.set(name, { id, running: state === 'running' });
  }
  return containers;
}

/** Whether Claude is running in the container: pen's helper checks the process it recorded. */
export async function claudeRunning(containerId: string): Promise<boolean> {
  const result = await run('docker', ['exec', containerId, HELPER, 'status'], { check: false });
  return result.code === 0;
}

export function hasClone(record: PenRecord): boolean {
  return existsSync(join(cloneDir(record), '.git'));
}

export interface PenStatus {
  record: PenRecord;
  state: PenState;
  container: MainContainer | undefined;
  /** Unsaved work, for pens with a clone. */
  work: Work | undefined;
  /** Why the work couldn't be counted, if it couldn't. */
  workError: string | undefined;
}

/**
 * Unsaved work in the pen's clone. Worktrees made inside the container name
 * container paths, so pen needs to know where the clone is in there: from the
 * container, or where the devcontainer CLI puts it by default.
 */
export async function penWork(record: PenRecord, container: { id: string } | undefined): Promise<Work> {
  const workspace = container ? await workspaceIn(container.id, cloneDir(record)) : `/workspaces/${repoName(record.repo)}`;
  return countWork(cloneDir(record), workspace);
}

/** Works out a pen's state and unsaved work. */
export async function penStatus(record: PenRecord, container: MainContainer | undefined): Promise<PenStatus> {
  const clone = hasClone(record);
  const claude = container?.running ? await claudeRunning(container.id) : false;
  const state = deriveState({ clone, container: container ? (container.running ? 'running' : 'stopped') : 'missing', claude });
  let work: Work | undefined;
  let workError: string | undefined;
  if (clone) {
    try {
      work = await penWork(record, container);
    } catch (error) {
      workError = (error as Error).message;
    }
  }
  return { record, state, container, work, workError };
}

/** "now", "5 min ago", "3 hours ago", "2 days ago". */
export function timeAgo(then: Date, now: Date = new Date()): string {
  const minutes = Math.floor((now.getTime() - then.getTime()) / 60_000);
  if (minutes < 1) return 'now';
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} hour${hours === 1 ? '' : 's'} ago`;
  const days = Math.floor(hours / 24);
  return `${days} day${days === 1 ? '' : 's'} ago`;
}
