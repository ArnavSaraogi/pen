import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import * as docker from '../../../src/integrations/docker/index.js';
import { penPaths } from '../../../src/modules/pen-records/index.js';
import { HELPER_SCRIPT, TOOLS_UPDATE_JOB, TOOLS_FOLDER, TOOLS_LABEL } from '../../../src/modules/tools-volume/index.js';
import { markDailyJobDone } from '../../../src/platform/daily-jobs/index.js';

const STUB_CLAUDE = `#!/bin/sh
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
  trap '[ -f .stub-ignores-hangup ] || exit 0' HUP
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

export interface StubCall {
    readonly args: string[];
    readonly cwd: string;
    readonly tty: boolean;
    readonly env: Record<string, string>;
}

/** The stub writes down each time it runs, in the pen's Claude folder. */
export function readStubCalls(name: string): StubCall[] {
    const file = join(penPaths(name).claudeFolder, 'stub-calls.jsonl');
    if (!existsSync(file)) return [];
    return readFileSync(file, 'utf8')
        .trim()
        .split('\n')
        .map((line) => JSON.parse(line) as StubCall);
}
