import { PenError } from './errors.js';
import { run } from './run.js';

/** Every pen's containers and image carry this label, set to the pen's name. */
export const LABEL_NAME = 'pen.name';
/** The tools volume carries this label. */
export const LABEL_TOOLS = 'pen.tools';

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
