# pen

Run several coding agents at once, each in its own container with its own clone of a repo. They edit, test, push and open pull requests without getting in each other's way or touching your machine.

You have a few separate tasks in a repo: a bug, a feature, some tests. With `pen`, you start one Claude per task, talk to each in its own terminal, and review their pull requests:

```
$ pen new myapp fix-login
cloning ArnavSaraogi/myapp (main)
starting the container...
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

- Linux on x86_64, as the user with ID 1000 (`id -u` shows yours).
- Docker Engine (usable without sudo), git 2.36 or newer, and Node 22.12 or newer.
- About 15 GB of disk for the base image, which all pens share. The first pen downloads it.
- A Claude token: run `claude setup-token` wherever you have Claude Code. An `ANTHROPIC_API_KEY` works too.
- A GitHub [fine-grained token](https://github.com/settings/personal-access-tokens) for your repos, with read and write on Contents and Pull requests.

### Install

```
git clone https://github.com/ArnavSaraogi/pen.git
cd pen
npm install && npm run build && npm install -g --install-links=false .
pen setup     # asks for the two tokens, and your dotfiles folder
pen doctor    # checks everything pen needs

pen completion >> ~/.zshrc    # optional: tab completion in zsh
```

### Commands

| Command | What it does |
|---|---|
| `pen new <repo> <name> [--from <branch>]` | Clones the repo, starts a container for it and opens Claude. `<repo>` is `owner/repo`, or `repo` for one in the GitHub token's account. |
| `pen resume <name> [--pick]` | Opens Claude again on the latest chat (`--pick` to choose another), rebuilding whatever is missing. |
| `pen shell <name>` | Opens a shell in the pen's container. |
| `pen ls [--all]` | Lists pens with their state and unsaved work. |
| `pen stop <name> \| --all [--force]` | Stops containers to free memory. |
| `pen rm <name> [--force] [--purge]` | Deletes the pen's container and clone, and keeps its chats. It refuses while there's work that isn't on GitHub, unless you add `--force`. `--purge` deletes everything. |
| `pen prune` | Purges removed pens not used for 30 days. |
| `pen secrets set <name> \| rm <name> \| ls` | Saves, deletes or lists [secrets](#secrets) for every pen. |
| `pen setup`, `pen doctor`, `pen update` | Tokens and dotfiles, checks, and updating Claude Code and the base image. A new base image is for new pens. Pens you already have keep the old one, which is deleted once no pen uses it. |

Closing the terminal Claude is open in stops Claude. To keep sessions alive when you disconnect, run `pen` in tmux.

### What's in a pen

Every pen runs from Microsoft's [universal image](https://github.com/devcontainers/images/tree/main/src/universal), which has Node, Python, Go, Java, Ruby, PHP, .NET and more. Claude can install anything else with `sudo`, and it stays until you remove the pen. Docker doesn't work inside a pen.

### Secrets

To give Claude an API key, or anything else your project needs, save it once for all your pens:

```
$ pen secrets set STRIPE_API_KEY
Value of STRIPE_API_KEY:
```

Claude, and everything it runs, finds the value in the environment variable `STRIPE_API_KEY`. A pen that's already open gets it the next time you open Claude or a shell there. For a value with several lines, use a file: `pen secrets set DEPLOY_KEY < key.pem`.

Secrets stay on your machine, in `~/.config/pen/secrets.json`. Claude can read them, and a value it prints is kept in that pen's chats, so prefer test keys and keys with few permissions.

## Examples

[`examples/dotfiles`](examples/dotfiles): a dotfiles folder with an install script that works in containers. It links your `~/.gitconfig` and Claude's `CLAUDE.md`, `skills/` and `agents/`.

`pen` copies your dotfiles to `~/dotfiles` in each new pen and runs the install script there. Pens you already have keep the copy they started with. Point `pen` at them with `pen setup`, or in `~/.config/pen/config.json`:

```json
{
  "dotfiles": { "path": "~/dotfiles", "install": "install.sh" }
}
```
