import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { readSecrets, type Secrets } from '../../src/config.js';
import { LABEL_NAME, LABEL_TOOLS, ensureVolume } from '../../src/docker.js';
import { secretsFile } from '../../src/paths.js';
import { HELPER_SCRIPT, HELPER_IMAGE, TOOLS_ROOT, markChecked } from '../../src/tools.js';

/** The test repo. Override with PEN_PLAYGROUND=owner/repo. */
export const PLAYGROUND = process.env.PEN_PLAYGROUND ?? 'ArnavSaraogi/pen-playground';

/**
 * Points this test file's config folder at the real secrets.json with a
 * symlink, so the tokens stay in that one file.
 */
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

/**
 * The stub `claude`: records its arguments, and the names of the variables
 * it was given (with the values of the non-secret ones), as JSON lines in
 * $CLAUDE_CONFIG_DIR/stub-calls.jsonl. If the folder it starts in has a
 * .stub-chat file, it keeps a chat there, as Claude does. With a terminal, like Claude, it stays
 * open until stopped, and it ignores hangups, so only pen's helper can stop
 * it when its terminal closes. It never uses the Claude subscription.
 */
export const STUB_CLAUDE = `#!/bin/sh
dir=\${CLAUDE_CONFIG_DIR:-/tmp}
mkdir -p "$dir"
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
} >> "$dir/stub-calls.jsonl"
# Like Claude, keep a chat for this folder, when the test asks for one with a
# .stub-chat file in the clone.
if [ -f .stub-chat ]; then
  chats="$dir/projects/$(pwd | sed 's/[^a-zA-Z0-9]/-/g')"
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

/**
 * Uses a tools volume with pen's helper and stub claude and gh, so tests
 * never use the Claude subscription, and marks the tools as checked today
 * so pen doesn't try to update them.
 */
export async function useStubTools(): Promise<string> {
  const volume = 'pen-tools-stub';
  process.env.PEN_TOOLS_VOLUME = volume;
  await ensureVolume(volume, LABEL_TOOLS);
  const files = { 'claude/stub': STUB_CLAUDE, 'gh/stub': STUB_GH, 'bin/pen-helper': HELPER_SCRIPT };
  const script = [
    `mkdir -p ${TOOLS_ROOT}/bin ${TOOLS_ROOT}/claude ${TOOLS_ROOT}/gh`,
    ...Object.entries(files).map(
      ([path, content]) =>
        `cat > ${TOOLS_ROOT}/${path} <<'PEN_STUB_EOF'\n${content}PEN_STUB_EOF\nchmod 755 ${TOOLS_ROOT}/${path}`,
    ),
    `ln -sfn ../claude/stub ${TOOLS_ROOT}/bin/claude`,
    `ln -sfn ../gh/stub ${TOOLS_ROOT}/bin/gh`,
  ].join('\n');
  execFileSync('docker', [
    'run', '--rm', '--label', `${LABEL_TOOLS}=true`,
    '--mount', `type=volume,source=${volume},target=${TOOLS_ROOT}`,
    HELPER_IMAGE, 'bash', '-c', script,
  ]);
  markChecked();
  return volume;
}

/** A dotfiles folder whose install script counts its runs in ~/.dotfiles-installs. */
export function makeDotfiles(): string {
  const dir = mkdtempSync(join(tmpdir(), 'pen-dotfiles-'));
  writeFileSync(join(dir, 'install.sh'), '#!/bin/sh\necho installed >> "$HOME/.dotfiles-installs"\necho "dotfiles installed"\n');
  chmodSync(join(dir, 'install.sh'), 0o755);
  return dir;
}

function docker(...args: string[]): string {
  return execFileSync('docker', args, { encoding: 'utf8' }).trim();
}

/** Every Docker object labelled with the pen's name. */
export function labelled(name: string): { containers: string[]; images: string[]; volumes: string[]; networks: string[] } {
  const filter = `label=${LABEL_NAME}=${name}`;
  const lines = (text: string) => text.split('\n').filter((line) => line !== '');
  return {
    containers: lines(docker('ps', '-aq', '--filter', filter)),
    images: lines(docker('images', '-q', '--filter', filter)),
    volumes: lines(docker('volume', 'ls', '-q', '--filter', filter)),
    networks: lines(docker('network', 'ls', '-q', '--filter', filter)),
  };
}

/** Removes every Docker object labelled with the pen's name (tests' own cleanup). */
export function removeLabelled(name: string): void {
  const objects = labelled(name);
  if (objects.containers.length) docker('rm', '-f', '-v', ...objects.containers);
  if (objects.volumes.length) docker('volume', 'rm', '-f', ...objects.volumes);
  if (objects.networks.length) docker('network', 'rm', ...objects.networks);
  if (objects.images.length) execFileSync('docker', ['rmi', '-f', ...new Set(objects.images)], { stdio: 'ignore' });
}

/** Waits until pen's helper reports Claude stopped in the pen (after its terminal closed, say). */
export async function claudeStopped(name: string, seconds = 30): Promise<void> {
  const deadline = Date.now() + seconds * 1000;
  for (;;) {
    const container = docker('ps', '-q', '--filter', `label=${LABEL_NAME}=${name}`, '--filter', 'label=pen.main=true').trim();
    const status = container ? spawnSync('docker', ['exec', container, '/opt/pen/bin/pen-helper', 'status']).status : 1;
    if (status === 1) return;
    if (Date.now() > deadline) throw new Error(`Claude didn't stop in ${name} within ${seconds}s`);
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
}
