#!/usr/bin/env bash
# Checks MCPier on Linux from Windows, in a WSL distribution:
#
#   bash scripts/linux-try.sh <distribution> suite [vitest arguments]   the `node` tests
#   bash scripts/linux-try.sh <distribution> smoke                      packs MCPier and installs the package
#   bash scripts/linux-try.sh <distribution> update                     updates an installed MCPier, also as a service
#
# It copies the working tree, uncommitted work included, into a new folder under /var/tmp there and
# removes it at the end. KEEP=<name> uses /var/tmp/<name> and leaves it, so the next run is quicker.
# NODE_DIR is the folder of Node 24's `node` there, when that is not on PATH.
set -euo pipefail
distribution=$1
what=$2
shift 2
[[ $what == suite || $what == smoke || $what == update ]] || { echo "Unknown check: $what" >&2; exit 2; }
cd "$(git rev-parse --show-toplevel)"

# A tree of the files as they are now, through an index of its own: the repository's stays as it is.
index=$(mktemp)
trap 'rm -f "$index"' EXIT
cp "$(git rev-parse --git-path index)" "$index"
GIT_INDEX_FILE=$index git -c core.safecrlf=false add -A
tree=$(GIT_INDEX_FILE=$index git write-tree)

dir=/var/tmp/${KEEP:-mcpier-try-$$}
# Git Bash would turn /var/tmp into a Windows path.
in_linux() { MSYS_NO_PATHCONV=1 WSL_UTF8=1 wsl.exe -d "$distribution" --exec bash -c "$1" linux-try "${@:2}"; }
[[ -n ${KEEP:-} ]] || trap 'rm -f "$index"; in_linux "rm -rf \"\$1\"" "$dir"' EXIT

# Files with Linux line ends. In a kept folder, everything but the installed packages goes first.
git -c core.autocrlf=false -c core.eol=lf archive "$tree" | in_linux '
  set -e; mkdir -p "$1"; cd "$1"
  find . -name node_modules -prune -o \( -type f -o -type l \) -print0 | xargs -0r rm -f
  tar x' "$dir"

in_linux '
  set -e; cd "$1"; what=$2
  # WSL adds the Windows PATH: pnpm and node must be the ones of this system.
  PATH=$3:$(printf %s "$PATH" | tr : "\n" | grep -v ^/mnt/ | paste -sd:); PATH=${PATH#:}; shift 3
  export CI=1 COREPACK_ENABLE_DOWNLOAD_PROMPT=0
  if ! command -v pnpm >/dev/null; then
    mkdir -p .corepack; corepack enable --install-directory "$PWD/.corepack" pnpm; PATH=$PWD/.corepack:$PATH
  fi
  pnpm install --frozen-lockfile --prefer-offline | tail -2
  pnpm build | grep -E "error|built in" || true
  if [ "$what" = suite ]; then npx vitest run --project node "$@"
  elif [ "$what" = update ]; then pnpm package:build | tail -1; node scripts/smoke-update.mjs; node scripts/smoke-update.mjs --service
  else pnpm package:pack | tail -3; node scripts/smoke-install.mjs; fi' \
  "$dir" "$what" "${NODE_DIR:-}" "$@"
