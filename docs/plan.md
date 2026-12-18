# pen: build plan

How `pen` gets built. `docs/spec.md` says what it does.

## How the work is organized

- **A stack of pull requests.** `pen` is built as a stack of PRs using GitHub's native stacked pull requests and the `gh stack` extension. Each PR is one self-contained piece of functionality, small enough to review in one sitting, and builds on the one below it.
- **Built whole, then split.** Build everything on one branch in the plan's order, committing each PR's work separately. Then split it into the stack: one branch per PR, each ending at that PR's last commit, so each contains the ones below it. Check each branch in its own worktree (build, unit tests, and integration tests where they apply), then run `gh stack submit`.
- **Every PR stands on its own.** It builds, and its tests pass, without the PRs above it.
- **Every PR description has the same four parts:**
  - **What it adds**
  - **How to try it:** commands you can run
  - **Tests**
  - **Notes:** decisions made along the way, and any change to the spec
- **The spec only changes on purpose.** If building something shows the spec or this plan should change, ask first, then update `docs/` in the same PR.
- **Merging goes bottom-up.** When the bottom PR merges, GitHub rebases and retargets the rest. Any merge method works.

Commands for the stack:

```
gh stack init <branch 1> ... <branch 14>   # adopt the split branches as a stack, bottom first
gh stack submit               # push everything, open or update the PRs
gh stack sync                 # after reviews and merges: fetch, rebase, push
```

If `gh stack` causes trouble, fall back to plain chained PRs: `gh pr create --base <branch below>`. GitHub offers to turn a chain like that into a stack, and its merge box has a **Rebase stack** button.

## Before starting (done)

- **The homeserver is set up:**
  - Docker 29, with the buildx and compose plugins, usable without sudo
  - Node 22.22, with global npm installs going to `~/.local`
  - `gh` 2.108 with `gh stack`
- **The tokens are in `~/.config/pen/secrets.json`** (mode 600), as `CLAUDE_CODE_OAUTH_TOKEN` and `GH_TOKEN`. The GitHub token covers all of your repositories.

## Test repo: `pen-playground`

A small private repo that already exists, empty, at `ArnavSaraogi/pen-playground`. Fill it in before PR 5, whose tests use it:
- **`main`:** a Docker Compose devcontainer with an app container (a Node devcontainer image) and Postgres, plus a test suite that queries the database. This is the harder case.
- **`simple`:** a branch with a plain image-based devcontainer and a trivial test. Running `pen new pen-playground x --from simple` also tests `--from`.


## Technical choices

- **Language:** TypeScript in strict mode, as ES modules, built to `dist/` with `tsc`.
- **Node:** 22.12 or newer.
- **Runtime dependency:** only `@devcontainers/cli`, called as a program. Its `read-configuration` command gives `pen` the repo's config as plain JSON.
- **Built into Node, so no package needed:** argument parsing (`util.parseArgs`), prompts (`readline`) and GitHub API calls (`fetch`).
- **Dev dependencies:** `typescript`, `vitest`, `@types/node`.
- **Installing from the clone:** `npm install && npm run build && npm install -g --install-links=false .`. The `pen` command then points at the clone, so a rebuild updates it. Without `--install-links=false`, npm 9 copies the folder instead of linking it (from npm 10 on, linking is the default).

```
src/
  cli.ts              parse arguments, run a command
  commands/           one file per command
  paths.ts            where pen keeps things (XDG folders)
  run.ts              running other programs: --verbose, hiding tokens
  log.ts              pen.log
  config.ts           config.json and secrets.json
  record.ts           pen.json and names
  github.ts           GitHub API: repos, the token's account, finding the devcontainer config
  git.ts              clone, branches, unsaved work across branches and worktrees
  docker.ts           docker CLI: labels, inspect, stop, remove
  devcontainer.ts     devcontainer CLI: build, up, exec
  tools.ts            the pen-tools volume
  agents/claude.ts    the Claude profile: install, token, folder, start, continue
  state.ts            working out states, for ls
test/
  unit/
  integration/        real Docker and pen-playground
```

## Testing

- **Unit tests (vitest)** are fast and run on every PR in GitHub Actions. They cover:
  - names, config and secrets
  - working out states
  - choosing what to purge
  - counting unsaved work across branches and worktrees, with real git in temporary folders
  - token values never reaching output or logs
- **Integration tests** run against real Docker on the homeserver and `pen-playground` (`npm run test:integration`). They use a stub `claude` that records its arguments and environment, so tests don't use your subscription. Run them before marking a PR ready.
- **Manual checks:** each PR's "How to try it" section, run for real.

## Things to check early

These are known unknowns. Each gets checked at the start of the PR that needs it, before the rest of that PR is built.

1. **Tokens on command lines.** The devcontainer CLI takes environment variables as `--remote-env NAME=value`, so token values end up in its command line.
   - **Plan:** hide token values whenever `pen` prints or logs a command (`--verbose`, `pen.log`, build logs).
2. **Unsaved work in worktrees, seen from the machine.** Worktrees inside the clone link to container paths (`/workspaces/<repo>/...`).
   - **Plan:** `pen` knows which machine folder that container path corresponds to, so it points git at each worktree directly.
   - **Check:** this gives the right answer for Claude Code's worktrees in `.claude/worktrees/`.
3. **Installing Claude Code into a volume.** Its installer writes under `~/.local`.
   - **Plan:** run it in a helper container whose home folder is inside the volume, then check that `claude` works at `/opt/pen` in pens.
4. **The container user's home folder before the container exists.** The mount targets (`~/.claude`, `~/dotfiles`) need it.
   - **Plan:** build the image first (`devcontainer build`), read the user from the image's `devcontainer.metadata` label, and look up their home folder in the image.
5. **Compose configs.** Check that mounts and labels reach the app container, that cleanup removes the service containers too, and that each pen's services (like its database) are separate.
6. **Claude stopping when its terminal closes.** Docker doesn't always stop a process inside when the client disconnects.
   - **Plan:** start Claude through a small helper that records its process ID, and have `pen` stop it when the terminal hangs up.
   - **Check:** close a terminal mid-session.
7. **First run.** Check whether the token skips the login screen, and whether `"theme"` in settings skips the theme screen. The folder-trust question should appear once per pen.
8. **Full-screen Claude through `devcontainer exec`.** Check that the interactive full-screen interface works.
   - **Fallback:** `docker exec`, with the environment the devcontainer CLI would set.
9. **`gh stack` with the fine-grained token.** Check that read and write on Contents and Pull requests are enough to create a stack from inside a pen.

## The PR stack

### 1. Project skeleton
- **Adds:** `package.json` (the `pen` command, Node 22.12 or newer), strict `tsconfig`, vitest, and `pen --help` and `--version`. Also a GitHub Actions workflow that type-checks and runs unit tests on every PR.
- **Try it:** `npm install && npm run build && npm install -g . && pen --help`

### 2. Running programs, `--verbose` and logs
- **Adds:**
  - One shared way to run `docker`, `git` and `devcontainer`, with `--verbose` and token values always hidden (item 1 above).
  - `pen.log`, capped at about 1 MB with one older copy kept.
  - The XDG folders, including `~/.local/state/pen/`.
- **Tests:** unit tests, including that tokens never reach output or logs.

### 3. Config, tokens, `pen setup` and `pen doctor`
- **Adds:**
  - Reading `config.json` and `secrets.json`.
  - `pen setup`: prompts for the tokens and the dotfiles folder, and writes `secrets.json` readable only by you.
  - `pen doctor`, first version:
    - Docker access, buildx and compose, git, Node and the devcontainer CLI
    - the tokens are present and working
    - the dotfiles folder and its install script
- **Try it:** `pen setup`, then `pen doctor`.

### 4. Pen records
- **Adds:** name rules, `pen.json` (with a format version) and the per-pen folders.
- **Tests:** unit tests only. There's no new command yet; this is what the later commands use.

### 5. GitHub and git
- **Adds:**
  - **Repo lookup through the GitHub API:** `owner/repo`, or a bare name meaning the token's account; the default branch; and whether a branch has a devcontainer config (one request for each possible location).
  - **A blobless clone** using the token, without saving the token into `.git/config`, with the starting branch checked out.
  - **Counting unsaved work:** changed files in the clone and in worktrees inside it, and commits on any branch that aren't on GitHub (item 2 above).
- **Tests:** unsaved work in temporary repos, plus a lookup and a clone of `pen-playground`.

### 6. The tools volume and `pen update`
- **Adds:**
  - The `pen-tools` volume: Claude Code (the official installer, in a helper container) and `gh` (the release binary), plus `pen`'s helper for starting Claude.
  - `pen update`, and updating on its own at most once a day.
  - `pen doctor` shows the versions.
- **Check first:** item 3 above.

### 7. Containers
- **Adds:**
  - Building and starting a pen's container from the repo's config with the devcontainer CLI.
  - The mounts (clone, Claude folder, dotfiles, tools) through `--mount`.
  - `pen`'s labels through `--id-label`.
  - Refusing root users.
  - Running the dotfiles install once, when the container is created.
  - The latest build's output saved to `~/.local/state/pen/builds/<name>.log`.
  - Running a command inside with the right environment and tokens: `--secrets-file` for setup commands, and `--remote-env` for everything else.
- **Check first:** items 4 and 5 above.
- **Tests:** integration tests on both `pen-playground` branches. There's no command of its own yet.

### 8. `pen new`
- **Adds:**
  - All the steps from the spec, in order, with cleanup if anything after the checks fails.
  - The Claude profile: start flags, `CLAUDE_CONFIG_DIR`, the updater turned off, the skip-prompt setting.
  - Claude in your terminal through the helper; Claude stopping when its terminal closes.
  - `maxRunning`.
- **Check first:** items 6, 7 and 8 above.
- **Try it:** `pen new pen-playground try-1`, then ask Claude to make a change, run the tests, push a branch and open a PR. Then ask for a small stack of PRs (item 9 above).

### 9. `pen ls`
- **Adds:** working out states, unsaved work, last used, and `--all`.

### 10. `pen shell` and `pen stop`
- **Adds:** `pen shell`, which starts a stopped container first, and `pen stop <name> | --all`, which refuses for active pens unless given `--force`.

### 11. `pen rm`
- **Adds:**
  - Safety checks for active Claude and unsaved work, with `--force` to skip them.
  - Remembering the current branch in `pen.json`.
  - Deleting containers (Compose services included), the image and the clone.
  - `--purge`, which also deletes the pen's build log.

### 12. `pen resume`
- **Adds:**
  - Rebuilding whatever is missing, from every state, including finishing an interrupted `pen new`.
  - Returning a removed pen to the branch it was on, or to the starting branch, with a message, if that branch is gone.
  - Refusing active pens.
  - Continuing the latest chat, or starting a new one if there isn't one.
  - `--pick`.

### 13. `pen prune`
- **Adds:** purging removed pens unused for more than 30 days, by hand and automatically at most once a day, recorded in `pen.log`.

### 14. README and examples
- **Adds:**
  - A README: installing, `pen setup`, a quick tour of the commands, and an example dotfiles install script that works in containers.
  - Example devcontainer configs: image-based and Compose.
  - A final pass over error messages.

## After the stack

Add a devcontainer config to one of your real repos and use `pen` on it. Anything that comes up becomes a new PR.
