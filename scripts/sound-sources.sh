#!/usr/bin/env bash
# The pinned sources of mobius-sound (.github/workflows/sound.yml), into <dir>/ace, <dir>/moss, <dir>/demucs and <dir>/voice: each
# at the commit the workflow pins, with its submodules (acestep.cpp's ggml, openmoss's llama.cpp) at the commits that
# commit names. demucs.cpp brings only Eigen: its other submodules (libnyquist, googletest, Python Demucs) aren't built.
# audio.cpp vendors what it builds; its one submodule (web front ends) isn't fetched.
set -euo pipefail
dir=${1:?usage: sound-sources.sh <dir>}
fetch() { # repo sha folder [submodule...]
  mkdir -p "$dir/$3"
  git -C "$dir/$3" init -q
  git -C "$dir/$3" remote add origin "https://github.com/$1"
  git -C "$dir/$3" fetch -q --depth 1 origin "$2"
  git -C "$dir/$3" checkout -q FETCH_HEAD
  test "$(git -C "$dir/$3" rev-parse HEAD)" = "$2"
  # "-" takes no submodules at all.
  if [ "${4:-}" != - ]; then git -C "$dir/$3" submodule update -q --init --recursive --depth 1 -- "${@:4}"; fi
  echo "$1 at $2"
  git -C "$dir/$3" submodule status --recursive
}
fetch "${ACESTEP_REPO:?}" "${ACESTEP_SHA:?}" ace
fetch "${OPENMOSS_REPO:?}" "${OPENMOSS_SHA:?}" moss
fetch "${DEMUCS_REPO:?}" "${DEMUCS_SHA:?}" demucs vendor/eigen
fetch "${AUDIOCPP_REPO:?}" "${AUDIOCPP_SHA:?}" voice -
