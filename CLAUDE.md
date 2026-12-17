# pen

`pen` runs coding agents in isolated containers, one per task, each with its own clone of a repo.

- **What it does:** `docs/spec.md`. Read it before changing behavior.
- **How it's built:** `docs/plan.md`. The setup, the PR stack, and the things to check early.

## Working on it

- **Build everything on one branch, then split it into the PR stack.** Work in the plan's order, committing each PR's work separately so the split is clean. Then create one branch per PR and check each in its own worktree, so it builds and passes its tests on its own. Submit with `gh stack`.
- **Fill in every PR description:** What it adds, How to try it, Tests, Notes.
- **Ask before changing the spec or the plan.** If something turns out different from what they say, stop and ask. Then update `docs/` in the same PR.
- **Ask instead of assuming.** When something is unclear, ask before writing code.
- **Run the integration tests** (real Docker, `pen-playground`) before calling a PR ready, and use the stub `claude` so tests don't use the Claude subscription.

## Code

- **TypeScript in strict mode, as ES modules, Node 22.12 or newer.**
- **The only runtime dependency is `@devcontainers/cli`.** Ask before adding another.
- **Small modules, laid out as in the plan.** Everything specific to Claude goes in `src/agents/claude.ts`.
- **Error messages say what went wrong and what to do next.**

## Never

- **Never put tokens or other secrets in the repo, in logs, or in files inside a container.** Tokens live only in `~/.config/pen/secrets.json`.
- **Never edit anything inside a pen's Claude folder.** It belongs to Claude.
- **Never touch Docker objects that don't carry `pen`'s labels.**
