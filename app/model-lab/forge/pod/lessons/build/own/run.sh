#!/bin/bash
# run.sh DIR...: the plenary specs of each folder, one Neovim per file
export PATH=/own/nvim-linux-x86_64/bin:$PATH HOME=${HOME:-/root} XDG_DATA_HOME=/tmp/x/data XDG_STATE_HOME=/tmp/x/state XDG_CACHE_HOME=/tmp/x/cache XDG_CONFIG_HOME=/tmp/x/config; mkdir -p /tmp/x; rc=0
for d in "$@"; do nvim --headless --noplugin -u /own/init.lua -c "PlenaryBustedDirectory $d {minimal_init='/own/init.lua', sequential=true, timeout=30000}" || rc=1; done
exit $rc
