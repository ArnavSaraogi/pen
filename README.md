# pen

Run several coding agents at once, each in its own container with its own clone of a repo. They edit, test, push and open pull requests without getting in each other's way or touching your machine.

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

## How to use it

### What you need

- Linux (x86_64 or arm64), Docker Engine with the buildx and compose plugins (usable without sudo), git 2.36 or newer, and Node 22.12 or newer.
- Repos on GitHub with a devcontainer config, like [the examples](#examples): a Debian- or Ubuntu-based image with git, and a `remoteUser` that isn't root.
- A Claude token: run `claude setup-token` wherever you have Claude Code. An `ANTHROPIC_API_KEY` works too.
- A GitHub [fine-grained token](https://github.com/settings/personal-access-tokens) for your repos, with read and write on Contents and Pull requests.

### Install

```
git clone https://github.com/ArnavSaraogi/pen.git
cd pen
npm install && npm run build && npm install -g --install-links=false .
pen setup     # asks for the two tokens, and your dotfiles folder
pen doctor    # checks everything pen needs
```

### Commands

| Command | What it does |
|---|---|
| `pen new <repo> <name> [--from <branch>]` | Clones the repo, builds its container and opens Claude. `<repo>` is `owner/repo`, or `repo` for one in the GitHub token's account. |
| `pen resume <name> [--pick]` | Opens Claude again on the latest chat (`--pick` to choose another), rebuilding whatever is missing. |
| `pen shell <name>` | Opens a shell in the pen's container. |
| `pen ls [--all]` | Lists pens with their state and unsaved work. |
| `pen stop <name> \| --all [--force]` | Stops containers to free memory. |
| `pen rm <name> [--force] [--purge]` | Deletes the pen's containers, image and clone, and keeps its chats. It refuses while there's work that isn't on GitHub, unless you add `--force`. `--purge` deletes everything. |
| `pen prune` | Purges removed pens not used for 30 days. |
| `pen setup`, `pen doctor`, `pen update` | Tokens and dotfiles, checks, and updating Claude Code and `gh`. |

Closing the terminal Claude is open in stops Claude. To keep sessions alive when you disconnect, run `pen` in tmux.

## Examples

- [`examples/image`](examples/image/.devcontainer/devcontainer.json): a devcontainer config for one container from an image.
- [`examples/compose`](examples/compose/.devcontainer): the app plus a Postgres database, with Compose. Each pen gets its own database.
- [`examples/dotfiles`](examples/dotfiles): a dotfiles folder with an install script that works in containers. It links your `~/.gitconfig` and Claude's `CLAUDE.md`, `skills/` and `agents/`.

`pen` mounts your dotfiles at `~/dotfiles` in each pen and runs the install script once in each new container. Point `pen` at them with `pen setup`, or in `~/.config/pen/config.json`:

```json
{
  "dotfiles": { "path": "~/dotfiles", "install": "install.sh" }
}
```
