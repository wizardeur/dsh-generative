#!/usr/bin/env bash
# publish-verdaccio.sh - publish this package to the private registry.
#
# Proofs that must pass before anything is uploaded (the same ones the
# dsh-nerve release pays for, see docs/RELEASE.md there):
#   - the tree is clean: the commit is the release's identity (a real publish
#     also refuses any branch but main; --dry-run may run on a branch)
#   - every entry of package.json "files" is in the tarball, by name, and
#     nothing else rides along (tests, tools, dotfiles)
#   - the version is not in the registry yet: it is immutable there, a broken
#     version is removed from `latest`, never overwritten
#
# usage: tools/publish-verdaccio.sh [--dry-run] [--tag TAG]
# The proofs run on the exact tarball that is uploaded (never on the working
# tree after a dry run): `npm pack` writes it, the proof reads it, `npm
# publish <tarball>` sends it. Every version we ship is a prerelease
# (`0.1.1-rc.1`), and npm refuses to publish one without an explicit tag:
# --tag names the dist-tag, `latest` by default, the channel the profile
# pins resolve against.
# The token is read by npm from ~/.npmrc (//npm.lhst.net/:_authToken=...).
# This script never prints it and never takes it from an argument.
set -euo pipefail

REGISTRY="https://npm.lhst.net"
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$HERE"
DRY_RUN=0
TAG="latest"
while [ $# -gt 0 ]; do
  case "$1" in
    --dry-run) DRY_RUN=1 ;;
    --tag) [ $# -ge 2 ] || fail "--tag needs a value"; TAG="$2"; shift ;;
    *) fail "unknown argument $1" ;;
  esac
  shift
done

fail() { echo "FATAL: $*" >&2; exit 1; }

NAME="$(node -p "require('./package.json').name")"
VERSION="$(node -p "require('./package.json').version")"
echo "== publish $NAME@$VERSION -> $REGISTRY ($([ "$DRY_RUN" = 1 ] && echo dry-run || echo real))"

[ -z "$(git status --porcelain)" ] || fail "the tree is dirty: commit first (the commit is the release's identity)"
COMMIT="$(git rev-parse HEAD)"
grep -q "^//npm.lhst.net/:_authToken=" "$HOME/.npmrc" || fail "no //npm.lhst.net/:_authToken line in ~/.npmrc"

# The tarball is written next to nothing else and removed before the exit.
PACK_JSON="$(npm pack --json --pack-destination "$HERE" 2>/dev/null)"
PACK="$PACK_JSON"
TARBALL="$(printf '%s' "$PACK_JSON" | node -e 'const raw = JSON.parse(process.argv[1]); const p = Array.isArray(raw) ? raw[0] : Object.values(raw)[0]; console.log(p.filename);' "$PACK_JSON")"
trap 'rm -f "$HERE/$TARBALL"' EXIT
printf '%s' "$PACK" | node -e '
// npm 10 prints an array; npm 12 prints an object keyed by package name.
const raw = JSON.parse(process.argv[1]);
const pack = Array.isArray(raw) ? raw[0] : Object.values(raw)[0];
const pkg = require("./package.json");
const files = pack.files.map((f) => f.path);
const inside = (file, entry) => {
  const dir = entry.replace(/\/$/, "");
  return file === dir || file.startsWith(dir + "/");
};
const bad = [];
for (const entry of pkg.files) {
  const n = files.filter((f) => inside(f, entry)).length;
  console.log(`  declared ${entry}: ${n} file(s)`);
  if (n === 0) bad.push(`declared but absent: ${entry}`);
}
for (const must of ["lib/index.js", "lib/client.js", "cordis.patch.yml"]) {
  if (!files.includes(must)) bad.push(`missing from the tarball: ${must}`);
}
// npm always adds these three; everything else must be declared.
const always = new Set(["package.json", "README.md", "LICENSE"]);
const stray = files.filter((f) => !always.has(f) && !pkg.files.some((e) => inside(f, e)));
if (stray.length > 0) bad.push(`not declared, in the tarball: ${stray.join(", ")}`);
if (bad.length > 0) {
  console.error("FATAL: pack proof failed: " + bad.join("; "));
  process.exit(1);
}
console.log(`  pack proof ok: ${files.length} files, ${pack.size} bytes`);
' "$PACK"

EXISTING="$(npm view "$NAME@$VERSION" version --registry "$REGISTRY" 2>/dev/null | tail -1 || true)"
[ -z "$EXISTING" ] || fail "$NAME@$VERSION is already in the registry (immutable: bump the version)"

if [ "$DRY_RUN" = 1 ]; then
  echo "DRY RUN: proofs passed, nothing uploaded"
  exit 0
fi

BRANCH="$(git symbolic-ref --short HEAD)"
[ "$BRANCH" = "main" ] || fail "publish from main only (now on $BRANCH)"

npm publish "$HERE/$TARBALL" --registry "$REGISTRY" --tag "$TAG"
PUBLISHED="$(npm view "$NAME@$VERSION" version --registry "$REGISTRY" | tail -1)"
[ "$PUBLISHED" = "$VERSION" ] || fail "read-back mismatch: the registry says '$PUBLISHED'"
echo "DONE: published $NAME@$VERSION from commit $COMMIT"
