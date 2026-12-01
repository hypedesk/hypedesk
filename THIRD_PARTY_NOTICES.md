# Third-party notices

HypeDesk is licensed under AGPL-3.0-only (core apps, `packages/shared`, `packages/ui`) and MIT (`packages/widget-sdk`, `packages/theme-kit`, `schemas/`, `themes/`). See `LICENSE` and each package's own `LICENSE` file.

This file lists third-party software that HypeDesk distributes, with its license. It must be updated in the same pull request that adds, removes or upgrades a runtime dependency, or that vendors third-party code or assets (fonts, icons, images).

## Distributed with HypeDesk

None yet. No package has runtime dependencies, and no third-party code or assets are bundled.

When the first compiled binary ships, it embeds the [Bun](https://github.com/oven-sh/bun) runtime (MIT, with bundled components under their own licenses) and must be listed here.

## Development tools (not distributed)

Used only to build and test HypeDesk. They are not part of released binaries or packages.

| Package                                                             | License           |
| ------------------------------------------------------------------- | ----------------- |
| [`@biomejs/biome`](https://github.com/biomejs/biome)                | MIT OR Apache-2.0 |
| [`@types/node`](https://github.com/DefinitelyTyped/DefinitelyTyped) | MIT               |
| [`typescript`](https://github.com/microsoft/TypeScript)             | Apache-2.0        |
| [`vitest`](https://github.com/vitest-dev/vitest)                    | MIT               |

## License compatibility rules

- MIT packages (`packages/widget-sdk`, `packages/theme-kit`, `schemas/`, `themes/`) must not depend on or include GPL- or AGPL-licensed code, such as `tiktok-live-connector`.
- AGPL-3.0-only packages may use code under licenses compatible with the AGPL-3.0, such as MIT, BSD, Apache-2.0, LGPL and GPL-3.0.
