#!/usr/bin/env bash
set -euo pipefail

# Meson installs whole plugin directories. Keep untracked plugins, credentials
# and build artifacts out of both packages, including in a developer checkout.
mkdir -p "$1"
git -c safe.directory="$PWD" ls-files -z -- meson.build src data assets plugins packages \
    .agents LICENSE THIRD_PARTY_NOTICES.md |
    tar --no-recursion --null -T - -cf - | tar -C "$1" -xf -
