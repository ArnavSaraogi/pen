#!/bin/sh
# An example dotfiles install script for pen. Codespaces and the devcontainer
# CLI run dotfiles the same way.
#
# pen mounts your dotfiles folder at ~/dotfiles and runs this script there
# once, when a pen's container is created. It has to work inside a container:
# no systemd, no login session, no sudo prompts. Running it twice is harmless.
set -eu

here=$(cd "$(dirname "$0")" && pwd)

# link <file in dotfiles> <where it goes>: a symlink, so edits in your
# dotfiles show up right away. Files you don't have are skipped.
link() {
  [ -e "$here/$1" ] || return 0
  mkdir -p "$(dirname "$2")"
  ln -sfn "$here/$1" "$2"
}

# git: your name, email and aliases.
link gitconfig "$HOME/.gitconfig"

# Claude: your instructions, skills and agents. In a pen, CLAUDE_CONFIG_DIR is
# the pen's own Claude folder, mounted at ~/.claude.
claude_dir=${CLAUDE_CONFIG_DIR:-$HOME/.claude}
link claude/CLAUDE.md "$claude_dir/CLAUDE.md"
link claude/skills "$claude_dir/skills"
link claude/agents "$claude_dir/agents"

# Claude writes to settings.json (/model, for one), so don't link it: copy a
# starting file, and only when there's none yet.
if [ -f "$here/claude/settings.json" ] && [ ! -e "$claude_dir/settings.json" ]; then
  cp "$here/claude/settings.json" "$claude_dir/settings.json"
fi

# Shell: things that work in any container. Leave out services (systemctl),
# desktop settings and anything that asks a question.
link bashrc "$HOME/.bashrc.mine"
if [ -e "$HOME/.bashrc.mine" ] && ! grep -qs '\.bashrc\.mine' "$HOME/.bashrc"; then
  echo '[ -f ~/.bashrc.mine ] && . ~/.bashrc.mine' >> "$HOME/.bashrc"
fi
