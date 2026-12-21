# Git Stash Lab
Needs Docker with Compose v2 (first build needs internet).

    ./up      # http://localhost:8088   (other port: PORT=9000 ./up)
    ./down    # stop, keep data
    ./clean   # remove containers, data and the app image

Everything runs real git in a throwaway repo. Postgres remembers every stash made, so popped or dropped ones can be recovered.

## Viewing and finding stashes in your own repo
    git stash list
    git stash show -p -u 'stash@{1}'     # look without applying
    git stash list --grep=audit          # search labels
    git stash list -G'TTL' -p            # search changed code (tracked files)
    source tools/stash-tools.sh          # gss, gsf (fuzzy search), gsr (stash/rebase/recover)

## Cautions
- `stash@{0}` means newest, and numbers shift. Check the list, or use the SHA, before popping.
- A conflicting `pop` keeps the stash. Resolve, then `git stash drop`.
- `-u` skips ignored files; `-a` includes them.
