#!/usr/bin/env bash
# Tests mcpier-site against repositories made here, in a temporary folder. Needs bash, git and tar, no
# rights and no network. Usage: server/test.sh [path of the program]
set -uo pipefail

if [[ $EUID -eq 0 ]]; then
  echo "Run this test as an ordinary user: as root the program changes to its own." >&2
  exit 1
fi

program=$(readlink -f "${1:-$(dirname "$(readlink -f "$0")")/mcpier-site}")
root=$(mktemp -d)
trap 'rm -rf "$root"' EXIT
export HOME=$root GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_NOSYSTEM=1
export GIT_AUTHOR_NAME=test GIT_AUTHOR_EMAIL=test@example.invalid
export GIT_COMMITTER_NAME=test GIT_COMMITTER_EMAIL=test@example.invalid
passed=0 failed=0 number=0

ok() { passed=$((passed + 1)) && echo "ok    $1"; }
bad() { failed=$((failed + 1)) && echo "FAIL  $1" && sed 's/^/      /' "$root/out"; }
check() { if "${@:2}"; then ok "$1"; else bad "$1"; fi; }
run() { MCPIER_SITE_DIR=$site MCPIER_SITE_REPO=$offer bash "$program" "$@" >"$root/out" 2>&1; }
said() { grep -q -- "$1" "$root/out"; }
page() { cat "$site/current/index.html" 2>/dev/null; }
shows() { [[ $(page) == "$1" ]]; }
no_leftovers() { [[ -z $(find "$site/copies" -maxdepth 1 -name '.*' -print -quit) ]]; }

fresh() { number=$((number + 1)) && site=$root/site$number offer=$root/offer$number && mkdir "$site"; }
# Offers a new state as GitHub does: one commit without a past. $1: the text, $2: a function that changes it.
publish() {
  rm -rf "$offer" "$root/files"
  mkdir -p "$root/files/docs" && cd "$root/files" || exit 1
  echo "$1" >index.html
  echo missing >404.html
  echo '{}' >release.json
  echo docs >docs/index.html
  git init --quiet --initial-branch=site-live "$offer"
  if [[ -n ${2:-} ]]; then "$2"; fi
  git --git-dir="$offer/.git" --work-tree=. add --all --force
  git --git-dir="$offer/.git" --work-tree=. commit --quiet --message "$1"
  cd "$root" || exit 1
  commit=$(git -C "$offer" rev-parse HEAD)
}
object() { echo "$offer/.git/objects/${1:0:2}/${1:2}"; }

fresh
publish one
check 'the first state goes live' run update
check '  and shows' shows one
check '  with all its files' test -f "$site/current/docs/index.html"
check '  readable for nginx' test "$(stat -c %a "$site/current/" "$site/current/index.html" | xargs)" = '755 644'
check '  and leaves nothing behind' no_leftovers
run update
check 'the same state is not taken again' said 'live already'

check 'back with no copy before it fails' bash -c "! MCPIER_SITE_DIR='$site' bash '$program' back 2>/dev/null"
check '  changes nothing' shows one
check '  and does not hold' test ! -e "$site/hold"

publish two && run update
check 'a new state replaces it' shows two
publish three && run update
check 'and the next' shows three
run back
check 'back puts the one before it back' shows two
run back
check 'a second back goes one further' shows one
publish four && run update
check 'while it is held, nothing is taken' shows one
run status
check '  and status says so' said 'held: yes'
run go
check 'go takes the newest' shows four
check '  and ends the hold' test ! -e "$site/hold"

# From a folder that is closed to the program's account, as /root is.
mkdir "$root/closed"
run_closed() {
  (cd "$root/closed" && chmod 000 . && run "$@")
  local result=$?
  chmod 700 "$root/closed"
  return $result
}
publish closed
check 'an update from a closed folder works' run_closed update
check 'back from a closed folder works' run_closed back
check '  and shows' shows four
check 'go from a closed folder works' run_closed go
check '  and shows' shows closed

# While an update waits for GitHub.
publish later
flock "$site/update.lock" sleep 20 &
waiting=$!
sleep 0.5
started=$SECONDS
check 'back does not wait for an update' run back
check '  and is quick' test $((SECONDS - started)) -lt 5
kill "$waiting" 2>/dev/null
wait "$waiting" 2>/dev/null
run go
check '  and go goes on' shows later

# A clock that was set back must not turn the order round.
newest=$(basename "$(readlink "$site/current")")
mv "$site/copies/$newest" "$site/copies/20990101T000000Z-${newest#*-}"
ln -sfn "copies/20990101T000000Z-${newest#*-}" "$site/current"
publish 'after the clock' && run update
check 'with the clock set back, the newest is still the last' test "$(find "$site/copies" -mindepth 1 -maxdepth 1 -printf '%f\n' | sort | tail -n 1)" = "$(basename "$(readlink "$site/current")")"
run back
check '  and back finds the one before' shows later
run go

for text in five six seven eight; do publish "$text" && run update; done
check 'the newest five copies stay' test "$(find "$site/copies" -mindepth 1 -maxdepth 1 | wc -l)" -eq 5
run back && run go
check 'a copy that is there is only linked' said "$commit"
check '  and shows' shows eight

# What is offered here must be refused, and the live site stays.
refused() {
  check "refused: $1" bash -c "! MCPIER_SITE_DIR='$site' MCPIER_SITE_REPO='$offer' bash '$program' update >'$root/out' 2>&1"
  check "  because: $2" said "$2"
  check '  the live site stays' shows good
  check '  nothing is left behind' no_leftovers
}
fresh
publish good && run update

link() { ln -s /etc/passwd secret.html; }
publish bad link && refused 'a link to another place' 'secret.html is not a plain file'
folder_link() { ln -s /etc etc; }
publish bad folder_link && refused 'a link to a folder' 'etc is not a plain file'
hidden() { echo x >.htaccess; }
publish bad hidden && refused 'a name with a dot' 'starts with a dot'
hidden_deep() { mkdir -p a/.b && echo x >a/.b/c; }
publish bad hidden_deep && refused 'a folder with a dot, further down' 'starts with a dot'
submodule() {
  git --git-dir="$offer/.git" update-index --add --cacheinfo "160000,$(printf '1%.0s' {1..40}),module"
  mkdir module
}
rm -rf "$offer"
publish bad
(cd "$root/files" && submodule && git --git-dir="$offer/.git" --work-tree=. commit --quiet --message module)
refused 'a submodule' 'module is not a plain file'
many() { mkdir many && (cd many && seq 1 2001 | xargs touch); }
publish bad many && refused 'too many files' 'more than 2000 files'
large() { for i in 1 2 3; do head -c 20000000 /dev/urandom >"$i.bin"; done; }
publish bad large && refused 'more than 50 MB' 'more than 52428800 bytes'
huge() { head -c 60000000 /dev/zero >zero.bin; }
publish bad huge && refused 'more than 50 MB that travel small' 'more than 52428800 bytes'
for name in index.html 404.html release.json; do
  without() { rm "$name"; }
  publish bad without && refused "$name is not there" "$name is missing"
done
index_folder() { rm index.html && mkdir index.html && echo x >index.html/x; }
publish bad index_folder && refused 'index.html is a folder' 'index.html is missing'

publish bad
file=$(object "$(git -C "$offer" rev-parse HEAD:docs/index.html)")
chmod u+w "$file" && truncate --size=-6 "$file"
refused 'a file that is cut off' 'did not arrive whole'
publish bad
file=$(object "$(git -C "$offer" rev-parse HEAD:docs/index.html)")
other=$(object "$(git -C "$offer" rev-parse HEAD:404.html)")
chmod u+w "$file" && cp "$other" "$file"
refused 'a file that is changed' 'did not arrive whole'
rm -rf "$offer"
refused 'no answer' 'does not answer'
git init --quiet --initial-branch=main "$offer"
refused 'no branch' 'no branch site-live'

publish better && run update
check 'afterwards a good state is taken' shows better

if [[ $(id -un) != mcpier-site ]]; then
  check 'another user is refused' bash -c "! bash '$program' update >'$root/out' 2>&1"
  check '  and told what to do' said sudo
fi
run nonsense
check 'an unknown command shows the usage' said Usage

echo "$passed passed, $failed failed"
[[ $failed -eq 0 ]]
