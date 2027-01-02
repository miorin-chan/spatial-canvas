# Agent Guidelines

Package-specific rules for `@miorin/spatial-canvas`, supplementing the enclosing workspace `AGENTS.md`,
`AGENTS.local.md`, and `packages/AGENTS.md`.

## Scope

- This package is the domain-free engine shared by `@miorin/resonance` and `miorin/obyczm`.
  Add something here only when both need it and it carries no domain vocabulary.
- Boundaries and invariants live in [DESIGN.md](DESIGN.md).

## Implementation

- Keep `src/core` free of DOM, React, and Node; keep `types: []` in `tsconfig.build.json`.
- Keep the package unstyled: consumers pass class names, and colors come from computed styles.
- Camera frames must not query the DOM, set React state, or write custom properties on the world element.

## Verification

- Run `pnpm run check` and `pnpm pack --dry-run`.
- After changing `src/react`, compare a consumer in a real browser before and after,
  including states recorded while a gesture is still moving.
