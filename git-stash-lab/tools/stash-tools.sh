# Use on your own repos (bash or zsh):  source tools/stash-tools.sh

# gss <label>: stack a stash, untracked files included
gss() { git stash push -u -m "${*:-wip $(date +%F_%T)}"; }

# gsf: search stashes with a live diff preview, prints the SHA (needs fzf; else a numbered menu)
gsf() {
  if command -v fzf >/dev/null; then
    git stash list --format='%H %gd %gs (%cr)' | fzf --with-nth=2.. --preview 'git stash show -p -u --color=always {1}' | cut -d' ' -f1
  else
    git stash list --format='%gd %gs' >&2; printf 'stash number: ' >&2; read -r n; git rev-parse "stash@{$n}"
  fi
}

# gsr [base]: stash, rebase current branch onto updated base, recover
gsr() (
  base="${1:-main}"; br=$(git branch --show-current); sha=
  [ -n "$br" ] || { echo "detached HEAD" >&2; exit 1; }
  if [ -n "$(git status --porcelain)" ]; then
    git stash push -u -m "gsr $br $(date +%F_%T)" || exit 1
    sha=$(git rev-parse 'stash@{0}')
  fi
  git fetch origin && git switch "$base" && git pull --ff-only origin "$base" && git switch "$br" && git rebase "$base" || {
    echo "Stopped. Resolve, or 'git rebase --abort' and 'git switch $br'." >&2
    [ -n "$sha" ] && echo "Your work is safe: git stash apply $sha" >&2; exit 1; }
  [ -n "$sha" ] || exit 0
  ref=$(git stash list --format='%H %gd' | awk -v s="$sha" '$1==s{print $2}')
  git stash pop "$ref"
)
