#!/bin/sh
set -eu
cd "$(dirname "$0")"
# Build both slices and sign the final Mach-O so it can launch on Apple Silicon.
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
for arch in arm64 x86_64; do
    xcrun swiftc -parse-as-library -O -target "$arch-apple-macos13.0" \
        -module-cache-path "$work/modules" Overlay.swift -o "$work/$arch"
done
xcrun lipo -create "$work/arm64" "$work/x86_64" -output "$work/possum-overlay"
codesign --force --sign - "$work/possum-overlay"
install -m 755 "$work/possum-overlay" possum-overlay
