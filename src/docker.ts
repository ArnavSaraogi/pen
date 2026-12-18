import { PenError } from './errors.js';
import { run } from './run.js';

/** Every pen's containers and image carry this label, set to the pen's name. */
export const LABEL_NAME = 'pen.name';
/** The tools volume carries this label. */
export const LABEL_TOOLS = 'pen.tools';
/** The pen's main container, where Claude runs (with Compose, the others are its services). */
export const LABEL_MAIN = 'pen.main';

export interface ContainerInfo {
  id: string;
  name: string;
  /** created, running, paused, restarting, removing, exited or dead. */
  state: string;
  main: boolean;
}

/** Every container of the pen, main one first. */
export async function penContainers(name: string): Promise<ContainerInfo[]> {
  const result = await run('docker', [
    'ps', '--all', '--no-trunc',
    '--filter', `label=${LABEL_NAME}=${name}`,
    '--format', `{{.ID}}\t{{.Names}}\t{{.State}}\t{{.Label "${LABEL_MAIN}"}}`,
  ]);
  const containers = result.stdout
    .split('\n')
    .filter((line) => line !== '')
    .map((line) => {
      const [id = '', containerName = '', state = '', main = ''] = line.split('\t');
      return { id, name: containerName, state, main: main === 'true' };
    });
  return containers.sort((a, b) => Number(b.main) - Number(a.main));
}

/** The pen's main container, if it exists. */
export async function mainContainer(name: string): Promise<ContainerInfo | undefined> {
  return (await penContainers(name)).find((c) => c.main);
}

/** `docker inspect` of a container or image, or undefined if there's none by that name. */
export async function inspect(kind: 'container' | 'image', ref: string): Promise<Record<string, any> | undefined> {
  const result = await run('docker', [kind, 'inspect', ref], { check: false });
  if (result.code !== 0) {
    if (/no such/i.test(result.stderr)) return undefined;
    throw new PenError(`couldn't inspect the Docker ${kind} ${ref}: ${result.stderr.trim()}`, 'Run `pen doctor` to check Docker.');
  }
  return (JSON.parse(result.stdout) as Record<string, any>[])[0];
}

/** An image's labels, or undefined if there's no such image. */
export async function imageLabels(ref: string): Promise<Record<string, string> | undefined> {
  const image = await inspect('image', ref);
  if (!image) return undefined;
  return (image.Config?.Labels as Record<string, string> | null) ?? {};
}

/** The labels of a volume, or undefined if there's no volume by that name. */
export async function volumeLabels(name: string): Promise<Record<string, string> | undefined> {
  const result = await run('docker', ['volume', 'inspect', '--format', '{{json .Labels}}', name], { check: false });
  if (result.code !== 0) {
    if (/no such volume/i.test(result.stderr)) return undefined;
    throw new PenError(`couldn't inspect the Docker volume ${name}: ${result.stderr.trim()}`, 'Run `pen doctor` to check Docker.');
  }
  return (JSON.parse(result.stdout) as Record<string, string> | null) ?? {};
}

/**
 * Makes sure a volume with this name and label exists. A volume by that name
 * without the label isn't pen's, so pen leaves it alone and stops.
 */
export async function ensureVolume(name: string, label: string): Promise<'created' | 'exists'> {
  const labels = await volumeLabels(name);
  if (labels === undefined) {
    await run('docker', ['volume', 'create', '--label', `${label}=true`, name]);
    return 'created';
  }
  if (!(label in labels)) {
    throw new PenError(
      `there's already a Docker volume called ${name} that pen didn't make, so pen won't touch it.`,
      `If you don't need it, remove it with \`docker volume rm ${name}\`, then try again.`,
    );
  }
  return 'exists';
}

/** Stops containers, giving each a few seconds to finish. */
export async function stopContainers(ids: string[]): Promise<void> {
  if (ids.length > 0) await run('docker', ['stop', '--timeout', '5', ...ids]);
}

/** The names of the pens whose main container is running. */
export async function runningPens(): Promise<string[]> {
  const result = await run('docker', [
    'ps', '--filter', `label=${LABEL_MAIN}=true`, '--filter', 'status=running', '--format', `{{.Label "${LABEL_NAME}"}}`,
  ]);
  return result.stdout.split('\n').filter((line) => line !== '');
}

function lines(text: string): string[] {
  return text.split('\n').filter((line) => line !== '');
}

/**
 * Deletes every Docker object labelled with the pen's name: its containers
 * (with their anonymous volumes), Compose networks and volumes, and images,
 * newest first so an image goes before the one it was built from.
 */
export async function removePenObjects(name: string): Promise<void> {
  const filter = `label=${LABEL_NAME}=${name}`;
  const containers = lines((await run('docker', ['ps', '--all', '--quiet', '--no-trunc', '--filter', filter])).stdout);
  if (containers.length > 0) await run('docker', ['rm', '--force', '--volumes', ...containers]);
  const networks = lines((await run('docker', ['network', 'ls', '--quiet', '--no-trunc', '--filter', filter])).stdout);
  if (networks.length > 0) await run('docker', ['network', 'rm', ...networks]);
  const volumes = lines((await run('docker', ['volume', 'ls', '--quiet', '--filter', filter])).stdout);
  if (volumes.length > 0) await run('docker', ['volume', 'rm', '--force', ...volumes]);
  const images = [...new Set(lines((await run('docker', ['images', '--quiet', '--no-trunc', '--filter', filter])).stdout))];
  for (const image of images) await run('docker', ['image', 'rm', '--force', image], { check: false });
}
