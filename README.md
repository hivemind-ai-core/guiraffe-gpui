# guiraffe-gpui: release workspace

This branch holds the crates as they are published: the output of
`bun script/prepare-release.ts --tag v<version>` on the `guiraffe` branch, committed so that the
crates can be used as git dependencies before they are on crates.io.

**Do not edit this branch by hand.** Change the `guiraffe` branch and generate again. The commit
message names the `guiraffe` commit each release was generated from.

| Directory | Package | Library |
| --- | --- | --- |
| `gpui` | `guiraffe-gpui` | `gpui` |
| `gpui_linux` | `guiraffe-gpui-linux` | `gpui_linux` |
| `gpui_platform` | `guiraffe-gpui-platform` | `gpui_platform` |
| `gpui_wgpu` | `guiraffe-gpui-wgpu` | `gpui_wgpu` |
| `gpui_macos` | `guiraffe-gpui-macos` | `gpui_macos` |
| `gpui_apple` | `guiraffe-gpui-apple` | `gpui_apple` |
| `gpui_windows` | `guiraffe-gpui-windows` | `gpui_windows` |
| `gpui_web` | `guiraffe-gpui-web` | `gpui_web` |

Added by hand after generating: this README, `.gitignore`, `Cargo.lock`, and the
`[patch.crates-io]` table in the root `Cargo.toml`, which stands in for `guiraffe-taffy` until it
is published.

Publish order: `guiraffe-taffy` first (its own repository), then `guiraffe-gpui`,
`guiraffe-gpui-apple`, `guiraffe-gpui-wgpu`, `guiraffe-gpui-macos`, `guiraffe-gpui-linux`,
`guiraffe-gpui-windows`, `guiraffe-gpui-web`, `guiraffe-gpui-platform`.
