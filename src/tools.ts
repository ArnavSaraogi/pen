import { mkdirSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import * as claude from './agents/claude.js';
import { LABEL_TOOLS, ensureVolume, volumeLabels } from './docker.js';
import { PenError } from './errors.js';
import { latestRelease } from './github.js';
import { logEvent } from './log.js';
import { stateDir } from './paths.js';
import { run } from './run.js';

/** Where the tools volume is mounted in every pen. */
export const TOOLS_ROOT = '/opt/pen';
export const HELPER = `${TOOLS_ROOT}/bin/pen-helper`;
export const CLAUDE_BIN = `${TOOLS_ROOT}/bin/claude`;
export const GH_BIN = `${TOOLS_ROOT}/bin/gh`;

/** A small Debian image with curl, for the helper containers that fill the volume. */
export const HELPER_IMAGE = 'buildpack-deps:bookworm-curl';

/** The volume with Claude Code, gh and pen's helper, shared by all pens. Tests use their own through PEN_TOOLS_VOLUME. */
export function toolsVolume(): string {
  return process.env.PEN_TOOLS_VOLUME || 'pen-tools';
}

// ---------------------------------------------------------------------------
// pen's helper

/** Bumped whenever the helper below changes, so pens get the new one. */
export const HELPER_VERSION = 1;

/**
 * pen's helper, at /opt/pen/bin/pen-helper in every pen. pen starts Claude
 * through it, so it can tell whether Claude is still running and stop it when
 * its terminal closes. It records the process ID with the process's start
 * time, so a recycled ID after a restart isn't mistaken for Claude.
 */
export const HELPER_SCRIPT = `#!/bin/sh
# pen-helper version ${HELPER_VERSION}
#
# pen's helper. pen starts Claude through it and asks it whether Claude is
# still running. It doesn't change anything else.
#
#   pen-helper run <program> [args...]   record this process, then become the program
#   pen-helper status                    exit 0 if the recorded program is still running
#   pen-helper stop                      stop the recorded program, if it's running
set -u
record=\${PEN_HELPER_RECORD:-/tmp/pen/agent}

# Fields 3 (state) and 22 (start time) of /proc/<pid>/stat, counted after the
# command name, which may hold spaces.
starttime() {
  sed 's/^.*) //' "/proc/$1/stat" 2>/dev/null | cut -d' ' -f20
}

# A process that has exited but not been reaped yet (a zombie) counts as stopped.
running() {
  [ -r "$record" ] || return 1
  read -r pid start < "$record" || return 1
  [ -n "$pid" ] && [ -n "$start" ] || return 1
  stat=$(sed 's/^.*) //' "/proc/$pid/stat" 2>/dev/null) || return 1
  case "$stat" in Z*|X*) return 1 ;; esac
  [ "$(echo "$stat" | cut -d' ' -f20)" = "$start" ]
}

case "\${1:-}" in
  run)
    shift
    if running; then
      echo "pen-helper: already running (process $pid)" >&2
      exit 75
    fi
    mkdir -p "$(dirname "$record")"
    echo "$$ $(starttime $$)" > "$record.new" && mv -f "$record.new" "$record"
    exec "$@"
    ;;
  status)
    running
    ;;
  stop)
    running || exit 0
    for signal in HUP TERM KILL; do
      kill -s "$signal" "$pid" 2>/dev/null || exit 0
      i=0
      while [ $i -lt 30 ]; do
        running || exit 0
        sleep 0.1
        i=$((i + 1))
      done
    done
    running && exit 1
    exit 0
    ;;
  version)
    echo ${HELPER_VERSION}
    ;;
  *)
    echo "usage: pen-helper run <program> [args...] | status | stop | version" >&2
    exit 64
    ;;
esac
`;

// ---------------------------------------------------------------------------
// The volume's contents

export interface ToolVersions {
  claude: string | undefined;
  gh: string | undefined;
  helper: number | undefined;
}

/** Runs bash as root in a helper container with the tools volume mounted. */
async function inHelper(script: string, input?: string): Promise<string> {
  const result = await run(
    'docker',
    [
      'run', '--rm', '-i',
      '--label', `${LABEL_TOOLS}=true`,
      '--mount', `type=volume,source=${toolsVolume()},target=${TOOLS_ROOT}`,
      HELPER_IMAGE, 'bash', '-c', `set -euo pipefail\n${script}`,
    ],
    input === undefined ? {} : { input },
  );
  return result.stdout;
}

/** What's installed in the tools volume, or undefined if there's no volume yet. */
export async function toolVersions(): Promise<ToolVersions | undefined> {
  const labels = await volumeLabels(toolsVolume());
  if (labels === undefined || !(LABEL_TOOLS in labels)) return undefined;
  const output = await inHelper(`
for tool in claude gh; do
  target=$(readlink ${TOOLS_ROOT}/bin/$tool 2>/dev/null || true)
  echo "$tool \${target##*/}"
done
echo "helper $(sed -n 's/^# pen-helper version //p' ${HELPER} 2>/dev/null || true)"
`);
  const found = new Map(
    output
      .trim()
      .split('\n')
      .map((line) => {
        const [key, value] = line.split(' ');
        return [key ?? '', value || undefined] as const;
      }),
  );
  const helper = found.get('helper');
  return { claude: found.get('claude'), gh: found.get('gh'), helper: helper ? Number(helper) : undefined };
}

function ghArch(): string {
  if (process.arch === 'x64') return 'amd64';
  if (process.arch === 'arm64') return 'arm64';
  throw new PenError(`pen doesn't support ${process.arch} machines.`, 'pen runs on Linux, on x86_64 or arm64.');
}

const VERSION = /^\d+\.\d+\.\d+$/;

/** Bash that installs gh `version`, checked against the release's checksums. */
function ghScript(version: string): string {
  const name = `gh_${version}_linux_${ghArch()}`;
  const base = `https://github.com/cli/cli/releases/download/v${version}`;
  return `
tmp=$(mktemp -d)
curl -fsSL -o "$tmp/${name}.tar.gz" "${base}/${name}.tar.gz"
curl -fsSL -o "$tmp/checksums.txt" "${base}/gh_${version}_checksums.txt"
(cd "$tmp" && grep " ${name}.tar.gz\$" checksums.txt | sha256sum -c --quiet -)
tar -xzf "$tmp/${name}.tar.gz" -C "$tmp"
mkdir -p ${TOOLS_ROOT}/gh
cp "$tmp/${name}/bin/gh" ${TOOLS_ROOT}/gh/.${version}.new
mv -Tf ${TOOLS_ROOT}/gh/.${version}.new ${TOOLS_ROOT}/gh/${version}
rm -rf "$tmp"
link ../gh/${version} gh
keep_two ${TOOLS_ROOT}/gh
`;
}

/**
 * Installs what's asked into the volume, under a lock so two pens starting
 * at once don't collide. Links in bin/ are swapped atomically, and the
 * previous version of each tool is kept for pens still running it.
 */
async function install(parts: { claude?: string; gh?: string }): Promise<void> {
  for (const version of [parts.claude, parts.gh]) {
    if (version !== undefined && !VERSION.test(version)) throw new PenError(`refusing to install odd version "${version}".`);
  }
  const script = [
    `exec 9>${TOOLS_ROOT}/.lock`,
    'flock 9',
    `mkdir -p ${TOOLS_ROOT}/bin`,
    `link() { ln -sfn "$1" "${TOOLS_ROOT}/bin/.$2.new" && mv -Tf "${TOOLS_ROOT}/bin/.$2.new" "${TOOLS_ROOT}/bin/$2"; }`,
    'keep_two() { ls -1t "$1" | tail -n +3 | while read -r old; do rm -rf -- "$1/$old"; done; }',
    parts.claude === undefined
      ? ''
      : `installed=$(${claude.installScript(TOOLS_ROOT, parts.claude)})\nlink "../claude/$installed" claude\nkeep_two ${TOOLS_ROOT}/claude`,
    parts.gh === undefined ? '' : ghScript(parts.gh),
    // pen's helper, from stdin.
    `cat > ${HELPER}.new && chmod 755 ${HELPER}.new && mv -Tf ${HELPER}.new ${HELPER}`,
  ].join('\n');
  await inHelper(script, HELPER_SCRIPT);
}

// ---------------------------------------------------------------------------
// Updating

/** Marks when the tools were last checked for updates. */
function checkedFile(): string {
  return join(stateDir(), 'tools-checked');
}

export const UPDATE_INTERVAL_MS = 24 * 60 * 60 * 1000;

export function updateIsDue(now: Date = new Date()): boolean {
  try {
    return now.getTime() - statSync(checkedFile()).mtimeMs >= UPDATE_INTERVAL_MS;
  } catch {
    return true;
  }
}

export function markChecked(now: Date = new Date()): void {
  mkdirSync(stateDir(), { recursive: true });
  writeFileSync(checkedFile(), '');
  utimesSync(checkedFile(), now, now);
}

export interface UpdateResult {
  tool: string;
  from: string | undefined;
  to: string;
}

/**
 * Brings Claude Code and gh in the volume up to their newest releases, and
 * writes pen's helper. Creates the volume if needed.
 */
export async function update(githubToken: string | undefined): Promise<UpdateResult[]> {
  await ensureVolume(toolsVolume(), LABEL_TOOLS);
  const [current, claudeLatest, ghLatest] = await Promise.all([
    toolVersions(),
    claude.latestVersion(),
    latestRelease(githubToken, 'cli/cli'),
  ]);
  const ghVersion = ghLatest.replace(/^v/, '');
  const parts: { claude?: string; gh?: string } = {};
  if (current?.claude !== claudeLatest) parts.claude = claudeLatest;
  if (current?.gh !== ghVersion) parts.gh = ghVersion;

  const results: UpdateResult[] = [
    { tool: claude.PRODUCT, from: current?.claude, to: claudeLatest },
    { tool: 'gh', from: current?.gh, to: ghVersion },
  ];
  if (parts.claude || parts.gh || current?.helper !== HELPER_VERSION) {
    const what = [parts.claude && `${claude.PRODUCT} ${parts.claude}`, parts.gh && `gh ${parts.gh}`].filter(Boolean);
    if (what.length > 0) process.stderr.write(`installing ${what.join(' and ')} for pens...\n`);
    await install(parts);
    const changed = results.filter((r) => r.from !== r.to);
    if (changed.length > 0) {
      logEvent(`updated tools: ${changed.map((r) => `${r.tool} ${r.from ?? '(none)'} -> ${r.to}`).join(', ')}`);
    }
  }
  markChecked();
  return results;
}

/**
 * Makes sure pens have their tools before Claude starts: installs them the
 * first time, checks for updates at most once a day, and refreshes pen's
 * helper after pen itself was updated. A failed daily check only warns.
 */
export async function ensureTools(githubToken: string | undefined, options: { daily?: boolean } = {}): Promise<void> {
  const current = await toolVersions();
  if (!current?.claude || !current.gh || !current.helper) {
    await update(githubToken);
    return;
  }
  // The daily update happens when pen starts Claude, not when it opens a shell.
  if ((options.daily ?? true) && updateIsDue()) {
    try {
      await update(githubToken);
    } catch (error) {
      if (!(error instanceof PenError)) throw error;
      process.stderr.write(`pen: couldn't update ${claude.PRODUCT} and gh, so pens keep the current ones: ${error.message}\n`);
    }
    return;
  }
  if (current.helper !== HELPER_VERSION) await install({});
}
