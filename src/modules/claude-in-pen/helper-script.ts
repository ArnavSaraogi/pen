export const HELPER_ALREADY_RUNNING = 75;

/** Keeps track of the one Claude that runs in a pen. */
const HELPER_SCRIPT = `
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
      exit ${HELPER_ALREADY_RUNNING}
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
  *)
    echo "usage: pen-helper run <program> [args...] | status | stop" >&2
    exit 64
    ;;
esac
`;

/** Each command brings the script along, which leaves nothing to install or update in the pen. */
export function helperCommand(args: readonly string[]): readonly string[] {
    return ['sh', '-c', HELPER_SCRIPT, 'pen-helper', ...args];
}
