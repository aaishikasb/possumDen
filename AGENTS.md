# Dave the Possum

Dave the Possum is a desktop VS Code extension. The macOS pet walks along the upper edge of the status bar in a transparent AppKit window. The optional sidebar and editor habitat use local canvas artwork.

Use npm and Node's built-in test runner. The extension has no npm dependencies.

- Run `npm test` for the behavior and host checks.
- Press F5 in VS Code to launch an Extension Development Host.
- Run `node test/sprites.test.js --write` after changing the pet artwork to rebuild the native sprite sheet.
- Run `bash native/build.sh` on macOS after editing the Swift overlay. Include its universal executable in the VSIX.
- Run `vsce package --no-dependencies` to build the Marketplace VSIX.

The Marketplace package ID is `aaishika.possumden`. Early local builds used `local.vscode-possum`. VS Code installs these as separate extensions. Use just one per profile to avoid duplicate pets and commands.

Keep README image paths relative. GitHub renders them from the repository, and `vsce` rewrites them to public image URLs for the Marketplace listing.

Test upgrades in an open window with the older settings definitions. Dave saves choices for unregistered settings in profile storage, applies them immediately, and copies them to User Settings once VS Code registers the keys. Keep the original user value alongside a pending change so a newer native edit takes precedence.

Keep the sprite sheet and native cell order aligned. Each cell is 72 × 48 pixels with the ground at y = 45 from the top. Host updates use newline-delimited JSON over the helper's standard input. The helper reports taps on standard output and exits when its input closes.

Each usage reader returns `{ limited, usedPercent }` from the selected agent's quota interface. The monitor converts this to `remainingPercent` for both meters. Keep percentages nullable, query without sending a prompt, and cancel in-flight reads when the agent changes. User settings retain the `possumDen` prefix for upgrades.
