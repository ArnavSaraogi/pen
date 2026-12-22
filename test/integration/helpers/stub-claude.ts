import { existsSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { penPaths } from '../../../src/modules/pen-records/index.js';
import { CLAUDE_UPDATE_JOB, installFolder } from '../../../src/modules/install-claude/index.js';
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

export function useStubClaude(): void {
    const folder = installFolder();
    for (const name of ['versions', 'bin']) mkdirSync(join(folder, name), { recursive: true });
    writeFileSync(join(folder, 'versions', 'stub'), STUB_CLAUDE, { mode: 0o755 });
    if (!existsSync(join(folder, 'bin', 'claude'))) symlinkSync('../versions/stub', join(folder, 'bin', 'claude'));
    markDailyJobDone(CLAUDE_UPDATE_JOB);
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
