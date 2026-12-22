import { execFileSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import * as docker from '../../src/integrations/docker/index.js';
import { isClaudeRunning } from '../../src/modules/claude-in-pen/index.js';
import { PenLabel, findMainContainer } from '../../src/modules/pen-docker-objects/index.js';
import { HELPER_SCRIPT, TOOLS_UPDATE_JOB, TOOLS_FOLDER, TOOLS_LABEL } from '../../src/modules/tools-volume/index.js';
import { readSecrets, type Secrets } from '../../src/modules/secrets/index.js';
import { markDailyJobDone } from '../../src/platform/daily-jobs/index.js';
import { secretsFile } from '../../src/platform/paths/index.js';

function readPlayground(): string {
    const repo = process.env.PEN_PLAYGROUND;
    if (repo === undefined || repo === '') {
        throw new Error(
            'integration tests need PEN_PLAYGROUND=owner/repo: a GitHub repo your token can reach, with a `main` branch, and a `simple` branch where `npm test` passes.',
        );
    }
    return repo;
}

export const PLAYGROUND = readPlayground();
export const PLAYGROUND_REPO_NAME = PLAYGROUND.split('/').at(-1) ?? '';
export const PLAYGROUND_WORKSPACE = `/workspaces/${PLAYGROUND_REPO_NAME}`;
export const PLAYGROUND_PROMPT = new RegExp(`${PLAYGROUND_REPO_NAME.replaceAll('.', '\\.')}.*\\$\\s*$`, 'm');

export function useRealSecrets(): Secrets {
    const real = process.env.PEN_TEST_REAL_SECRETS ?? '';
    if (!existsSync(real)) {
        throw new Error(`integration tests need the real tokens in ${real}: run \`pen setup\` first.`);
    }
    if (!existsSync(secretsFile())) {
        mkdirSync(dirname(secretsFile()), { recursive: true, mode: 0o700 });
        symlinkSync(real, secretsFile());
    }
    return readSecrets();
}

export const STUB_CLAUDE = `#!/bin/sh
folder=\${CLAUDE_CONFIG_DIR:-/tmp}
mkdir -p "$folder"
{
  printf '{"args":['
  first=1
  for arg in "$@"; do
    [ $first = 1 ] || printf ','
    first=0
    printf '"%s"' "$(printf '%s' "$arg" | sed 's/\\\\/\\\\\\\\/g; s/"/\\\\"/g')"
  done
  printf '],"pid":%s,"cwd":"%s","tty":%s,"env":{' "$$" "$PWD" "$([ -t 0 ] && echo true || echo false)"
  first=1
  for name in $(env | sed -n 's/^\\([A-Za-z_][A-Za-z0-9_]*\\)=.*/\\1/p' | sort); do
    case "$name" in
      *TOKEN*|*KEY*) value='[set]' ;;
      *) value=$(printenv "$name" | head -1 | sed 's/\\\\/\\\\\\\\/g; s/"/\\\\"/g') ;;
    esac
    [ $first = 1 ] || printf ','
    first=0
    printf '"%s":"%s"' "$name" "$value"
  done
  printf '}}\\n'
} >> "$folder/stub-calls.jsonl"
if [ -f .stub-chat ]; then
  chats="$folder/projects/$(pwd | sed 's/[^a-zA-Z0-9]/-/g')"
  mkdir -p "$chats"
  echo '{"type":"user"}' > "$chats/stub-$$.jsonl"
fi
if [ -t 0 ]; then
  echo "stub claude is open"
  trap '' HUP
  trap 'exit 0' TERM
  while :; do sleep 0.2; done
fi
echo "stub claude ran"
`;

const STUB_GH = `#!/bin/sh
echo "gh version stub"
`;

export async function useStubTools(): Promise<string> {
    const volume = 'pen-tools-stub';
    process.env.PEN_TOOLS_VOLUME = volume;
    const labels = await docker.findVolumeLabels(volume);
    if (labels === undefined) await docker.createVolume({ name: volume, labels: { [TOOLS_LABEL]: 'true' } });
    else if (!(TOOLS_LABEL in labels)) throw new Error(`the volume ${volume} isn't pen's`);
    const files = { 'claude/stub': STUB_CLAUDE, 'gh/stub': STUB_GH, 'bin/pen-helper': HELPER_SCRIPT };
    const script = [
        `mkdir -p ${TOOLS_FOLDER}/bin ${TOOLS_FOLDER}/claude ${TOOLS_FOLDER}/gh`,
        ...Object.entries(files).map(
            ([path, content]) =>
                `cat > ${TOOLS_FOLDER}/${path} <<'PEN_STUB_EOF'\n${content}PEN_STUB_EOF\nchmod 755 ${TOOLS_FOLDER}/${path}`,
        ),
        `ln -sfn ../claude/stub ${TOOLS_FOLDER}/bin/claude`,
        `ln -sfn ../gh/stub ${TOOLS_FOLDER}/bin/gh`,
    ].join('\n');
    await docker.runHelperContainer({
        labels: { [TOOLS_LABEL]: 'true' },
        mounts: [{ kind: docker.MountKind.Volume, source: volume, target: TOOLS_FOLDER }],
        script,
    });
    markDailyJobDone(TOOLS_UPDATE_JOB);
    return volume;
}

const INSTALL_DOTFILES = 'echo installed >> "$HOME/.dotfiles-installs"\necho "dotfiles installed"';

export function makeDotfiles(installScript = INSTALL_DOTFILES): string {
    const folder = mkdtempSync(join(tmpdir(), 'pen-dotfiles-'));
    writeFileSync(join(folder, 'install.sh'), `#!/bin/sh\n${installScript}\n`);
    chmodSync(join(folder, 'install.sh'), 0o755);
    return folder;
}

function runDocker(...args: string[]): string {
    return execFileSync('docker', args, { encoding: 'utf8' }).trim();
}

function splitLines(text: string): string[] {
    return text.split('\n').filter((line) => line !== '');
}

export interface LabelledObjects {
    readonly containers: string[];
    readonly images: string[];
    readonly volumes: string[];
    readonly networks: string[];
}

export function listLabelled(name: string): LabelledObjects {
    const filter = `label=${PenLabel.Name}=${name}`;
    return {
        containers: splitLines(runDocker('ps', '-aq', '--no-trunc', '--filter', filter)),
        images: splitLines(runDocker('images', '-q', '--filter', filter)),
        volumes: splitLines(runDocker('volume', 'ls', '-q', '--filter', filter)),
        networks: splitLines(runDocker('network', 'ls', '-q', '--filter', filter)),
    };
}

export function deleteLabelled(name: string): void {
    const objects = listLabelled(name);
    if (objects.containers.length > 0) runDocker('rm', '-f', '-v', ...objects.containers);
    if (objects.volumes.length > 0) runDocker('volume', 'rm', '-f', ...objects.volumes);
    if (objects.networks.length > 0) runDocker('network', 'rm', ...objects.networks);
    if (objects.images.length > 0)
        execFileSync('docker', ['rmi', '-f', ...new Set(objects.images)], { stdio: 'ignore' });
}

export function inspectContainer(id: string): {
    Config: { Labels: Record<string, string>; Env: string[] };
    HostConfig: { Privileged: boolean };
    Mounts: { Source: string; Destination: string; Name?: string }[];
} {
    const [inspection] = JSON.parse(runDocker('inspect', id)) as ReturnType<typeof inspectContainer>[];
    if (inspection === undefined) throw new Error(`no container ${id}`);
    return inspection;
}

export async function waitUntilClaudeStops(name: string): Promise<void> {
    const deadline = Date.now() + 30_000;
    for (;;) {
        const container = await findMainContainer(name);
        if (container === undefined || !(await isClaudeRunning(container.id))) return;
        if (Date.now() > deadline) throw new Error(`Claude didn't stop in ${name} within 30s`);
        await new Promise((resolve) => setTimeout(resolve, 250));
    }
}
