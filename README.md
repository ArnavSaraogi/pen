# pen

Run several coding agents at once, each in its own container with its own clone of a repo, so they can edit, test, push and open pull requests without getting in each other's way or touching your machine.

You have a few separate tasks in a repo: a bug, a feature, some tests. With `pen`, you start one Claude per task, talk to each in its own terminal, and review their pull requests:

```
$ pen new myapp fix-login
cloning ArnavSaraogi/myapp (main)
building the container (a few minutes the first time for a repo, usually seconds after)
starting Claude...
```

Claude's normal screen opens, and it works without permission prompts inside its container. Meanwhile, in another terminal, you run `pen new myapp add-tests`.

```
$ pen ls
NAME        REPO                 STATE    WORK              LAST USED
fix-login   ArnavSaraogi/myapp   idle     all pushed        5 min ago
add-tests   ArnavSaraogi/myapp   active   4 files changed   now
```

## What you need

**The machine:**
- Linux, x86_64 or arm64
- Docker Engine with the buildx and compose plugins, usable without sudo
- git 2.36 or newer
- Node 22.12 or newer

**Each repo:**
- On GitHub
- A devcontainer config at `.devcontainer/devcontainer.json` or `.devcontainer.json` (see [the examples](#your-repos-devcontainer-config))
- A Debian- or Ubuntu-based image with git, as most devcontainer images are
- A non-root user in the container (`remoteUser`): Claude refuses to skip permission prompts as root

**Two tokens:**
- **Claude:** run `claude setup-token` wherever you have Claude Code. The token lasts a year and uses your subscription. An `ANTHROPIC_API_KEY` works instead.
- **GitHub:** a [fine-grained token](https://github.com/settings/personal-access-tokens) for the repos you choose, with read and write on Contents and Pull requests (plus Workflows, if agents might edit GitHub Actions files).

## Install

```
git clone https://github.com/ArnavSaraogi/pen.git
cd pen
npm install && npm run build && npm install -g --install-links=false .
```

The `pen` command then points at the clone, so a rebuild updates it. (`--install-links=false` stops npm 9 from copying the folder instead of linking it; from npm 10 on, linking is the default.)

## Set up

```
pen setup
pen doctor
```

`pen setup` asks for the two tokens, and optionally your dotfiles folder. It saves the tokens in `~/.config/pen/secrets.json`, readable only by you. Run it again to replace a token. `pen doctor` checks everything `pen` needs and says how to fix what's wrong.

The first `pen new` also installs Claude Code and `gh` into a Docker volume that every pen shares (`pen-tools`). `pen` updates them at most once a day when it starts Claude, or when you run `pen update`.

## The commands

| Command | What it does |
|---|---|
| `pen new <repo> <name> [--from <branch>]` | Clones the repo, builds its container and opens Claude in your terminal. `<repo>` is `owner/repo`, or just `repo` for one in the GitHub token's account. |
| `pen resume <name> [--pick]` | Opens Claude again, continuing the latest chat (`--pick` to choose an older one). It rebuilds whatever is missing first. |
| `pen shell <name>` | Opens a shell in the pen's container, next to Claude, to run tests or look around. |
| `pen ls [--all]` | Lists pens with their state, unsaved work and when they were last used. |
| `pen stop <name> \| --all [--force]` | Stops containers to free memory. It won't stop Claude mid-task without `--force`. |
| `pen rm <name> [--force] [--purge]` | Deletes the pen's containers, image and clone, and keeps its chats. It refuses while there's work that isn't on GitHub, unless you add `--force`. `--purge` deletes everything. |
| `pen prune` | Purges removed pens not used for 30 days. Any command does this at most once a day. |
| `pen setup`, `pen doctor`, `pen update` | Tokens and dotfiles, checks, and updating Claude Code and `gh`. |

Every command takes `--verbose`, which shows each `docker`, `git` and `devcontainer` command `pen` runs, and its output.

A pen is in one of four states, worked out each time from the things themselves:

| State | Meaning | `pen resume` |
|---|---|---|
| active | Claude is open in some terminal | refuses: switch to that terminal |
| idle | the container runs, Claude doesn't | opens Claude |
| stopped | the container is stopped (or gone) | starts it, then opens Claude |
| removed | only the record and chats are left | clones again on the branch it was on, rebuilds, opens Claude |

Closing the terminal Claude is open in stops Claude. To keep sessions alive when you disconnect, run `pen` in tmux or a similar terminal.

## Your repo's devcontainer config

`pen` uses the repo's own devcontainer config, and adds Claude, your dotfiles and the tokens on top. Two configs to start from:

- [`examples/image`](examples/image/.devcontainer/devcontainer.json): one container from an image.
- [`examples/compose`](examples/compose/.devcontainer): the app plus a Postgres database, with Compose. Each pen gets its own database, and `pen rm` deletes it.

Things to know:
- **No fixed ports.** Nothing needs publishing on the machine, and a config that publishes fixed ports lets only one pen of that repo run at a time.
- **Setup output** (`postCreateCommand` and the rest) goes to `~/.local/state/pen/builds/<name>.log`. `pen` prints that path if something fails.
- **Not supported:** Alpine-based images, configs in subfolders of `.devcontainer/`, and Docker inside pens.

## Your dotfiles

`pen` gets your own config into pens the way Codespaces and the devcontainer CLI do: your dotfiles folder is mounted at `~/dotfiles`, and its install script runs once in each new container. Point `pen` at it with `pen setup`, or in `~/.config/pen/config.json`:

```json
{
  "dotfiles": { "path": "~/dotfiles", "install": "install.sh" }
}
```

[`examples/dotfiles`](examples/dotfiles) has an install script that works in containers. It links `~/.gitconfig` and Claude's `CLAUDE.md`, `skills/` and `agents/`, and copies a starting `settings.json` only when there's none (Claude writes to that file). The script has to work without systemd or a login session, and running it twice should be harmless.

`pen` never reads your own `~/.claude`: each pen has its own Claude folder, so your login, chats and machine settings stay out of pens. Without dotfiles, pens get plain Claude, and your git name and email from this machine.

The only other setting is `maxRunning`, the most pens running at once: `pen new` and `pen resume` refuse beyond it.

## Where things live

- `~/.config/pen/`: `config.json` and `secrets.json`
- `~/.local/share/pen/pens/<name>/`: each pen's record (`pen.json`), Claude folder (`claude/`) and clone (`clone/<repo>/`)
- `~/.local/state/pen/`: `pen.log` (one line for each change `pen` makes) and the build logs
- Docker: each pen's containers, image, and with Compose its volumes and network, all labelled `pen.name=<name>`; and the shared `pen-tools` volume

Tokens never reach a file inside a container, the output or the logs: `pen` passes them to each command it runs in a pen.

## What the isolation is for

Containers keep pens apart from each other (files, processes, ports, databases) and keep an agent's mistakes away from the rest of your machine. They aren't protection from an agent deliberately misbehaving: it has open internet and a GitHub token that can push to any branch the token allows.

## Working on pen

```
npm install
npm run build
npm run typecheck
npm run lint                # ESLint, with the layout's import rules
npm run format:check        # Prettier
npm test                    # unit tests
npm run test:integration    # real Docker and GitHub
```

The code is in four parts, each using only the ones below it: `src/cli` (the command line and all of pen's wording), `src/modules` (what a pen is and what happens to it), `src/integrations` (Docker, the devcontainer CLI, git, GitHub and Claude Code) and `src/platform` (running programs, logs, folders, errors).

The integration tests need Docker, the tokens from `pen setup`, and a playground repo the GitHub token can reach, with two branches: `main` with a Compose config like `examples/compose`, and `simple` with an image config like `examples/image`. They use `ArnavSaraogi/pen-playground` unless you set `PEN_PLAYGROUND=owner/repo`. They run a stub `claude` from their own tools volume, so they never use your Claude subscription.
