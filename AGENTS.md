# Shared agent operating contract

This workspace is the independent Avirasphere dealer-media application. Read `README.md`, `docs/INDEX.md`, and `docs/architecture.md` before changing architecture or runtime behavior.

## Standing boundaries

- Use synthetic inventory and procedural media unless a separately approved integration task names an authoritative source and owner.
- Do not add production credentials, customer/lead data, private dealer media, or copied competitor source/assets.
- Keep publishing, CRM delivery, uploads, inventory write-back, and deployment disabled until their documented entry gates are satisfied.
- The local shadow API remains bound to `127.0.0.1`; preserve gateway-injected scope and never print, commit, or expose `var/dev-read-token`. This local service token is not the production user identity model.
- Preserve immutable-source, versioned-derivative, explicit-approval, last-known-good, tenant-isolation, and public-manifest privacy invariants.

## Change discipline

1. Reuse shared contracts instead of introducing UI-only state vocabulary.
2. Validate all external data at the boundary and fail closed on cursor, identity, or tenant mismatch.
3. Add failure-path and authorization tests with every new integration seam.
4. Keep `docs/INDEX.md`, the OpenAPI contract, and implementation handoff current when routes or capabilities change.
5. Run `npm run check` before handoff. Run browser QA for visible behavior.
6. Never hide a failing gate by weakening or deleting the test; fix the boundary or document a genuine blocker.

## Collaboration

- Treat existing uncommitted work as another collaborator's work and preserve unrelated changes.
- Before parallel work, divide ownership by files or packages and communicate shared-contract changes first.
- Leave the workspace runnable, stop local test processes, and record the next safe action in `docs/next-production-slice.md`.
