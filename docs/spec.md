# pen: spec

What `pen` does and how it behaves. `docs/plan.md` describes how it gets built.

## What it's for

`pen` runs several coding agents at once on one Linux machine. Each one gets its own container and its own copy of a repo. An agent can edit code, install dependencies, run the app and its tests, commit, push branches and open pull requests. It can't touch your files or the other agents.

**The use case:** you have several separate tasks in a repo, like a bug, a feature and some tests. Without `pen`, you'd do them one at a time, or have agents share one checkout and get in each other's way. With `pen`, you start one agent per task, talk to each in its own terminal, and review their pull requests.

### Example

```
homeserver ~ % pen new myapp fix-login
cloning ArnavSaraogi/myapp (main)
building the container (a few minutes the first time for a repo, usually seconds after)
starting Claude...
```

Claude's normal screen opens. You type "fix the redirect after login, run the tests, then open a PR." Claude works without permission prompts and runs the tests inside its container. Then it pushes a branch and opens the pull request. Meanwhile, in another terminal (for example another Herdr pane), you run `pen new myapp add-tests`.

```
homeserver ~ % pen ls
NAME        REPO                 STATE    WORK              LAST USED
fix-login   ArnavSaraogi/myapp   idle     all pushed        5 min ago
add-tests   ArnavSaraogi/myapp   active   4 files changed   now
```

After merging the pull request, you run `pen rm fix-login`.

## Principles

- **Small and predictable.** There's one command per action. Nothing runs in the background between commands. Everything `pen` knows is in plain folders, Docker objects and GitHub.
- **The repo decides its own environment**, through its `devcontainer.json`. On top of that, `pen` adds Claude, your dotfiles and the tokens.
- **Each kind of data has one owner, one place, and one way into the container.** Nothing is copied from one place to another. (See "Where everything lives".)
- **`pen` provides the environment and gives Claude no instructions.** How Claude should behave belongs in your dotfiles' `CLAUDE.md`, or the repo's.
- **Sensible defaults**, with no settings you have to fill in, and nothing tied to one person's machine or habits.

## Not in scope

- **Keeping sessions alive when you disconnect.** That's the terminal's job (Herdr, tmux). In a plain terminal, closing the window stops Claude, and `pen resume` picks up from there.
- **Managing other machines.** Run `pen` on the machine itself, over ssh or Herdr.
- **Writing devcontainer configs.** Repos without one are refused.
- **Reviewing or merging pull requests.**
- **Web previews and forwarded ports.**
- **Docker inside pens.**
- **Protection from an agent deliberately misbehaving** (see "Isolation").
- **For now:** agents other than Claude (see "Later: other agents"), Alpine-based images, macOS, and publishing.

## Words

- **pen:** the whole bundle for one task: its record, its Claude folder, its clone and its container. Each pen has a name, like `fix-login`.
- **agent:** Claude itself, running inside a pen.
- **chat:** one of Claude's conversations. A pen can hold many chats.

## Requirements

**The machine:**
- Linux, x86_64 or arm64
- Docker Engine with the buildx and compose plugins, usable without sudo
- git 2.36 or newer
- Node 22.12 or newer (for the devcontainer CLI, which comes with `pen`)

**A repo:**
- **On GitHub.**
- **A devcontainer config** at `.devcontainer/devcontainer.json` or `.devcontainer.json`.
- **A Debian- or Ubuntu-based image**, as most devcontainer images are, with git installed.
- **A non-root user in the container** (`remoteUser`). Claude refuses to skip permission prompts when running as root.

## Commands

### `pen new <repo> <name> [--from <branch>]`

Creates a pen and opens Claude in it, in your terminal.

- **`<repo>`:** `owner/repo` on GitHub, or just `repo` for a repo in the GitHub token's account. The folder you're in doesn't matter, and `pen` never clones into it.
- **`<name>`:** lowercase letters, digits and dashes, starting with a letter. It must not already be used on this machine, including by removed pens whose chats are kept.
- **`--from <branch>`:** start from this branch instead of the repo's default branch.

Steps:
1. **Check:** the repo exists and the token can reach it. On GitHub, the starting branch has a devcontainer config. The `maxRunning` limit, if set, isn't reached. If any check fails, `pen new` stops, and the pen never exists.
2. **Clone:** a blobless clone (full history, with old file versions downloaded when needed), using the GitHub token, with the starting branch checked out. `pen` creates no branches and has no rules about them: branch names and workflow are up to you and your `CLAUDE.md`.
3. **Container:** build and start it from the repo's devcontainer config. The repo's own setup commands run here.
4. **Dotfiles:** run your dotfiles install script inside, once (see "Your config").
5. **Claude:** open it in your terminal.

If anything after step 1 fails, `pen new` shows the error and the build log's path, and removes what it made.

### `pen resume <name> [--pick]`

Opens Claude in a pen again, continuing the latest chat. Whatever is missing gets rebuilt first:

| State | What `pen resume` does |
|---|---|
| active | refuses: Claude is already open in another terminal |
| idle | opens Claude |
| stopped | starts the container, then opens Claude |
| removed | clones again, checks out the branch the pen was on when it was removed, rebuilds the container and opens Claude. If that branch isn't on GitHub (merged and deleted, for example), it uses the starting branch and says so |

- **`--pick`:** choose an older chat instead of the latest.
- **No chats yet:** Claude starts a new chat.
- **Interrupted `pen new`:** `pen resume` also finishes a `pen new` that was interrupted, since it rebuilds whatever is missing.
- **No pen by that name** (never created, purged, or created on another machine): it stops with an error, pointing to `pen ls --all` and `pen new`. Branches it pushed are still on GitHub, so `pen new <repo> <name> --from <branch>` brings the code back, though not the chats.

### `pen shell <name>`

Opens a shell in the pen's container, next to Claude, so you can run tests or look around.
- You can open as many as you like.
- It starts the container if it's stopped.
- For a removed pen, it says to run `pen resume` first.

### `pen ls [--all]`

Lists pens with their state, unsaved work and when they were last used. `--all` adds removed pens whose chats are kept.

### `pen stop <name> | --all [--force]`

Stops containers to free memory. It refuses for an active pen unless you add `--force`, since that would stop Claude mid-task.

### `pen rm <name> [--force] [--purge]`

Deletes the pen's containers, its image and its clone, and keeps its record and Claude folder (the chats). With Compose, that includes its services' containers, volumes and network, so a database starts empty when the pen comes back.
- **Refuses** if Claude is active, if there are uncommitted changes (in the clone or its worktrees), or if any branch has commits that aren't on GitHub, unless you add `--force`.
- **Remembers the current branch** in `pen.json`, so `pen resume` can return to it.
- **`--purge`** deletes everything, chats and build log included.

### `pen prune`

- **Purges** removed pens not used in more than 30 days, the same as Claude's own default for keeping chats.
- **Runs on its own, too.** Any `pen` command does the same purge at most once a day.
- **Stopped pens are never purged**, since they may hold unpushed work.
- It prints what it purged, and `pen.log` records it.

### `pen setup`

Asks for the tokens, and optionally your dotfiles folder. It writes them to `~/.config/pen/secrets.json` (readable only by you) and `~/.config/pen/config.json`. You can run it again to replace a token.

### `pen doctor`

Checks everything `pen` needs and says what's wrong and how to fix it:
- Docker and its plugins, git, Node, and the devcontainer CLI
- the tokens: present and working
- the dotfiles folder and its install script
- the Claude Code and `gh` versions pens use

### `pen update`

Updates the Claude Code and `gh` that pens use. This also happens on its own, at most once a day, when `pen` starts Claude. Pens pick up the new version the next time Claude starts.

## States

`pen` keeps no list of states. Each time it needs one, it works it out from the things themselves, so it can't get out of sync:

| State | Clone | Container | Claude running inside |
|---|---|---|---|
| active | yes | running | yes |
| idle | yes | running | no |
| stopped | yes | stopped, or missing | no |
| removed | no | no | no |

- **"Claude running inside":** `pen` starts Claude through a small helper that records its process. `pen` checks whether that process is still alive.
- **Work:** `pen` runs git on the machine to count changed files (in the clone and in worktrees inside it) and commits on any branch that aren't on GitHub. This works even when the container is stopped.
- **Containers deleted by hand:** if you delete a pen's container yourself, the pen shows as stopped, and `pen resume` rebuilds it.

**When Claude exits** (you quit it, or close its terminal), the container keeps running (idle). That makes resuming instant and keeps services like a database running. `pen` makes sure Claude really stops when its terminal closes, rather than running on unseen. A reboot leaves pens stopped.

## Inside a pen

```
/workspaces/<repo>   the clone (or the repo's own workspaceFolder, if it sets one)
~/.claude            the pen's Claude folder
~/dotfiles           your dotfiles folder
/opt/pen             Claude Code, gh and pen's helper
```

- **Container:** built by the official devcontainer CLI from the repo's config. That covers an image or Dockerfile, add-ons ("features"), Docker Compose services and setup commands.
  - `pen` builds the image first, to find the user's home folder for the mounts, and labels it `pen.name=<name>`. It then starts the container from a generated copy of the repo's config that points at that image.
  - With Compose, each pen is its own Compose project (`pen-<name>`), so pens of one repo don't share services like a database. A generated Compose file, layered on the repo's, labels every service, volume and network of the project.
- **Claude:**
  - Runs with no permission prompts: `--dangerously-skip-permissions`, plus the documented setting `skipDangerousModePermissionPrompt`, passed on the command line.
  - `CLAUDE_CONFIG_DIR` points to `~/.claude`, so all of Claude's state, `.claude.json` included, stays in the pen's folder.
  - Claude's own updater is off, because `pen` updates the shared copy.
- **Git:**
  - Commits use the name and email from your dotfiles' git config. Without dotfiles, they come from your git config on the machine.
  - Pushing and `gh` use the GitHub token. Agents can push any branch the token allows.
- **Network:** open internet. No ports are exposed on the machine, so two pens can run the same app on the same port.
- **Not visible:** your home folder, your SSH keys, your own Claude and GitHub logins, other pens, and Docker itself.

## Where everything lives

| Data | Owner | On the machine | In the pen |
|---|---|---|---|
| Environment recipe | the repo | `.devcontainer/devcontainer.json` in the clone | the container itself |
| Code | git and GitHub | `pens/<name>/clone/<repo>/` | `/workspaces/<repo>` |
| Your config | you | your dotfiles folder | `~/dotfiles` |
| Claude's state (chats and the rest) | Claude | `pens/<name>/claude/` | `~/.claude` |
| Tools | `pen` | Docker volume `pen-tools` | `/opt/pen` |
| Tokens | `pen` | `~/.config/pen/secrets.json` | environment variables, for each command |
| The pen's record | `pen` | `pens/<name>/pen.json` | not visible |
| Logs | `pen` | `~/.local/state/pen/` | not visible |

```
~/.config/pen/
  config.json             optional settings
  secrets.json            tokens (readable only by you)
~/.local/share/pen/
  pens/<name>/
    pen.json              record: repo, starting branch, image, dates,      kept until --purge
                          and the branch it was on when removed
    claude/               Claude's folder, including all chats              kept until --purge
    clone/<repo>/         the clone                                         deleted by pen rm
~/.local/state/pen/
  pen.log                 what pen changed (see "Output and logs")
  builds/<name>.log       latest build and setup output                     kept until --purge
  builds/<name>/          the generated config the container starts from    deleted by pen rm
Docker:
  the pen's containers and image (labelled pen.name=<name>)                 deleted by pen rm
  with Compose, its services' volumes and networks (labelled the same)      deleted by pen rm
  volume pen-tools: Claude Code and gh, shared by all pens
```

The clone sits in a folder of its own (`clone/`), so a Compose config that mounts the folder above the repo, as the standard templates do with `../..`, sees only the clone, not the pen's record or Claude folder.

`pen` treats the Claude folder as Claude's: it never edits anything inside. The only thing it checks is whether a chat exists yet. It does that through the documented location of chats (`projects/`), to choose between continuing a chat and starting a new one.

## Your config: dotfiles

`pen` gets your personal config into a pen the same way the devcontainer tools do: through your dotfiles. Codespaces and the devcontainer CLI both run a dotfiles install script in each new container.

- **Mounted:** your dotfiles folder (set in `config.json`, for example `~/dotfiles`) is mounted at `~/dotfiles`, so your edits show up right away. It isn't read-only, since the devcontainer CLI can't make mounts read-only. If an agent changes it by mistake, that shows up in your dotfiles repo's `git status`.
- **Installed once:** when the container is created, `pen` runs your install script inside (`install.sh` by default). It sets up the pen like any new machine. For example, it links `~/.claude/CLAUDE.md`, `skills/` and `agents/` to the files in `~/dotfiles`, and links `~/.gitconfig`.
- **`pen` never reads your own `~/.claude`.** Your Claude login, chats and machine settings there stay out of pens.
- **Settings:** Claude writes to `settings.json`, so a dotfiles repo shouldn't link it. The suggested approach is a starting file in dotfiles that the install script copies to `~/.claude/settings.json` only when none exists. Each pen then gets your defaults, and `/model` inside a pen changes only that pen.
- **Without dotfiles:** pens get plain Claude, and `pen doctor` says so.

The install script has to work inside a container. In particular, it needs to skip anything that needs systemd or a login session.

## Tokens

`~/.config/pen/secrets.json`, written by `pen setup`, readable only by you, and outside every repo:
- **Claude:** `CLAUDE_CODE_OAUTH_TOKEN`, from `claude setup-token`. It lasts a year and uses your subscription. An `ANTHROPIC_API_KEY` works instead.
- **GitHub:** `GH_TOKEN`, a fine-grained token for the repos you choose, with read and write on Contents and Pull requests (plus Workflows, if agents might edit GitHub Actions files).

The tokens are never saved into a container. `pen` passes them to each command it runs inside:
- **Setup commands** get them through the devcontainer CLI's `--secrets-file`.
- **Each Claude or shell** gets them through `--remote-env` when it starts.
- **`gh`** reads `GH_TOKEN` directly.
- **git** gets a credential setting through environment variables, so nothing is written to any file.

A renewed token takes effect the next time Claude starts. `pen` also uses the GitHub token itself, to look up and clone repos.

Two things the Claude token can't do: claude.ai connectors (Gmail, Drive and so on) aren't available in pens, and neither is Remote Control. MCP servers set up locally, like a repo's `.mcp.json`, still work.

## Chats and resuming

- **Where chats are saved:** Claude saves each chat in the pen's Claude folder, filed under the folder it ran in (`/workspaces/<repo>`). That path stays the same when the container is rebuilt, so `pen resume` finds the same chats.
- **Not visible outside the pen:** pen chats don't show up in `/resume` when you run Claude on the machine itself. That Claude uses a different folder, and the chats belong to a container's paths.
- **Kept on `pen rm`:** the chats stay. `pen resume` brings the code back as last pushed to GitHub, which is why `pen rm` refuses when there's unpushed work.
- **Claude's own cleanup:** Claude deletes chats older than `cleanupPeriodDays` (default 30) when it runs, inside pens as anywhere else. A chat left alone for over 30 days may be gone when you come back.

## Output and logs

- **Output:** results go to stdout, and progress and errors go to stderr.
- **`--verbose`** works on every command. It shows each `docker`, `git` and `devcontainer` command `pen` runs, and their output.
- **`~/.local/state/pen/pen.log`:** one line for each change `pen` makes, with the time and the command. That covers pens created, started, stopped, removed and purged, tools updated, and errors. Automatic purges are recorded here too. The file is capped at about 1 MB, and one older copy is kept.
- **`~/.local/state/pen/builds/<name>.log`:** the full output of the pen's latest container build and of the repo's setup commands. `pen` shows a one-line progress message instead, and prints the file's path if something fails. It's deleted when the pen is purged.
- **Tokens never appear** in output or logs.

## Configuration

`~/.config/pen/config.json`. Every setting is optional:

| Setting | Meaning | Default |
|---|---|---|
| `dotfiles.path` | your dotfiles folder | none (pens get plain Claude) |
| `dotfiles.install` | install command, run in that folder | `install.sh` |
| `maxRunning` | most pens running at once; `pen new` and `pen resume` refuse beyond it | no limit |

## Isolation

**What it protects:**
- **Pens from each other:** separate files, processes, ports and databases.
- **Your machine from agents' mistakes:** an agent sees only its clone, its Claude folder and your dotfiles folder, not the rest of your files.

**What it doesn't protect:**
- **A hijacked or deliberately misbehaving agent.** It has open internet and a GitHub token.
- **Branches:** agents can push to any branch the token allows, including `main`.
- **Your dotfiles folder:** it's writable from inside pens.
- **The tokens:** anyone who can use Docker on the machine can read a running process's tokens.
- **The kernel:** containers share the machine's kernel, so they guard against mistakes but aren't a hard security boundary.

## Limits

- **Disk:** each pen is a full (blobless) clone. Pens of the same repo reuse Docker's build cache, so the second build is usually fast.
- **Memory:** depends on what each repo runs. Idle containers cost little.
- **Fixed ports:** if a repo's devcontainer publishes fixed ports on the machine, only one pen from that repo can run at a time.
- **Worktrees:** Claude Code puts its worktrees in `.claude/worktrees/`, inside the clone, so they're saved and `pen` checks them. Worktrees created outside the clone exist only in the container: they're lost when it's rebuilt, and `pen` can't see them.
- **Not supported:**
  - devcontainer configs in subfolders of `.devcontainer/`
  - Alpine-based images
  - repos outside GitHub

## Later: other agents

Almost all of `pen` doesn't care which agent runs: the clone, the container, the tokens, the folders, resuming. The Claude-specific parts live in one agent profile:
- how to install it
- which token it needs
- which folder holds its state (`~/.claude`) and the variable that points to it
- how to start it without prompts
- how to continue a chat or choose one

Adding Codex, for example, would mean adding a profile, not rewriting `pen`. Its config would come from your dotfiles, like Claude's.

## Why these choices

- **Clones, not worktrees.** A worktree's `.git` points to the original repo by its path on the machine, which doesn't exist inside a container. Sharing that `.git` would let agents change each other's branches, and would let hooks run on your machine. A clone shares nothing.
- **Clone on the machine, then build.** The container's recipe is in the repo. Keeping the code on the machine means it survives rebuilds, and `pen` can check its git status while the container is stopped.
- **GitHub names, not local paths.** Agents start from what's on GitHub, which is predictable, and you don't need a checkout on the machine.
- **A separate Claude folder per pen.** Anthropic's devcontainer docs recommend the same thing: a separate `~/.claude` with `CLAUDE_CONFIG_DIR` pointing to it. Sharing your own `~/.claude` would share your login, let agents change hooks that run on your machine, and mix every pen's chats together.
- **Config through dotfiles.** One place you own, mounted and installed the way it's installed everywhere else. `pen` doesn't need to know how Claude lays out its files.
- **Tokens for each command.** The secrets file stays the only copy, and this is how the devcontainer CLI is built to take secrets.
