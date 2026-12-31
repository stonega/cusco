#!/usr/bin/env bash
set -euo pipefail

output=$(realpath -m "${1:?Specify the output .flatpak path}")
cd "$(dirname "$0")/.."
work=$(mktemp -d)
trap 'rm -r -- "$work"' EXIT
id=io.github.stonega.Cusco
manifest="packaging/flatpak/$id.yml"

packaging/stage-source.sh "$work/source"
mkdir -p "$work/source/packaging/flatpak"
cp "$manifest" "$work/source/$manifest"
cp -r tests/packaging "$work/probe"
cd "$work"
flatpak-builder --download-only app "source/$manifest" ||
    flatpak-builder --download-only app "source/$manifest"
flatpak-builder --disable-download --disable-rofiles-fuse --repo=repo app "source/$manifest"
mkdir "$work/cusco-package-test"
for phase in first restart; do
    flatpak build --runtime --readonly --bind-mount="/probe=$work/probe" \
        --bind-mount="/tmp/cusco-package-test=$work/cusco-package-test" \
        --env=CUSCO_PKGDATADIR=/probe --env=XDG_DATA_HOME=/tmp/cusco-package-test \
        app /app/bin/cusco "$phase"
done
mkdir -p "$(dirname "$output")"
flatpak build-bundle repo "$output" "$id" stable \
    --runtime-repo=https://dl.flathub.org/repo/flathub.flatpakrepo
