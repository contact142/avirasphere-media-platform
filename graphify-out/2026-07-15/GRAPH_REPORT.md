# Graph Report - .  (2026-07-15)

## Corpus Check
- cluster-only mode — file stats not available

## Summary
- 732 nodes · 1154 edges · 48 communities (44 shown, 4 thin omitted)
- Extraction: 98% EXTRACTED · 2% INFERRED · 0% AMBIGUOUS · INFERRED: 20 edges (avg confidence: 0.71)
- Token cost: 0 input · 0 output

## Community Hubs (Navigation)
- index.ts
- devDependencies
- index.ts
- server.ts
- package.json
- dependencies
- inventorySource.ts
- dependencies
- index.ts
- compilerOptions
- index.ts
- app.ts
- SqliteShadowInventoryRepository
- index.ts
- ShadowInventoryService
- index.test.ts
- package.json
- compilerOptions
- renderedSmoke.ts
- index.test.ts
- package.json
- package.json
- compilerOptions
- compilerOptions
- compilerOptions
- SpinViewer.tsx
- tsconfig.json
- ShadowSnapshot
- package.json
- Dealer Media Platform
- index.test.ts
- docs_next_production_slice_md_no_deployment_no_staging_boundary
- tsconfig.json
- tsconfig.json
- tsconfig.json
- package.json
- package.json
- InMemoryShadowInventoryRepository
- tsconfig.json
- tsconfig.json
- Concentric Teal Ring and Lavender Dot
- tsconfig.json
- rendered-smoke job
- vite-env.d.ts
- Canonical Application Index
- setup.ts
- Immutable Media Revisions

## God Nodes (most connected - your core abstractions)
1. `SqliteShadowInventoryRepository` - 25 edges
2. `ShadowSnapshot` - 18 edges
3. `createShadowApiServer()` - 16 edges
4. `compilerOptions` - 16 edges
5. `InventoryItem` - 15 edges
6. `MediaRevisionManifest` - 14 edges
7. `ShadowInventoryService` - 14 edges
8. `reconcileSnapshot()` - 12 edges
9. `IngestionRunEvent` - 11 edges
10. `scripts` - 11 edges

## Surprising Connections (you probably didn't know these)
- `createShadowApiServer()` --calls--> `verifyLocalBearer()`  [EXTRACTED]
  apps/api/src/app.ts → packages/local-read-auth/src/index.ts
- `createSyntheticShadowService()` --calls--> `reconcileSnapshot()`  [EXTRACTED]
  apps/api/src/runtime.ts → packages/shadow-service/src/index.ts
- `DealerStudioProps` --references--> `IngestionRunEvent`  [EXTRACTED]
  apps/studio/src/components/DealerStudio.tsx → packages/shadow-service/src/index.ts
- `DealerStudioProps` --references--> `ReconciliationReport`  [EXTRACTED]
  apps/studio/src/components/DealerStudio.tsx → packages/shadow-service/src/index.ts
- `InventoryTableProps` --references--> `InventoryItem`  [EXTRACTED]
  apps/studio/src/components/InventoryTable.tsx → packages/contracts/src/index.ts

## Import Cycles
- None detected.

## Hyperedges (group relationships)
- **Shared Readiness Boundary** — readme_readiness_auditor, docs_index_readiness_evidence_command, docs_architecture_readiness_auditor_boundary, docs_architecture_shared_shadow_read_set [INFERRED 0.85]

## Communities (48 total, 4 thin omitted)

### Community 0 - "index.ts"
Cohesion: 0.06
Nodes (63): DealerStudio(), DealerStudioProps, filterLabels, ingestionErrorLabels, ingestionOutcomeLabels, NavigationItem, reconciliationIssueLabels, Icon() (+55 more)

### Community 1 - "devDependencies"
Cohesion: 0.04
Nodes (45): jsdom, devDependencies, jsdom, @testing-library/jest-dom, @testing-library/react, @testing-library/user-event, tsx, @types/better-sqlite3 (+37 more)

### Community 2 - "index.ts"
Cohesion: 0.08
Nodes (36): CliOptions, rootDir, auditBuild(), auditDatabase(), auditLiveApi(), auditOpenApi(), auditPrivateFiles(), CountRow (+28 more)

### Community 3 - "server.ts"
Cohesion: 0.08
Nodes (27): gatewayHeaders, localReadToken, readHeaders, createSyntheticShadowService(), createSyntheticSnapshot(), databasePath, localReadToken, mediaSeedResult (+19 more)

### Community 4 - "package.json"
Cohesion: 0.06
Nodes (34): @avirasphere/shadow-persistence, @avirasphere/shadow-service, @avirasphere/synthetic-data, better-sqlite3, dependencies, @avirasphere/shadow-service, better-sqlite3, devDependencies (+26 more)

### Community 5 - "dependencies"
Cohesion: 0.06
Nodes (34): dependencies, @avirasphere/contracts, @avirasphere/local-read-auth, @avirasphere/shadow-service, @avirasphere/spin-viewer, @avirasphere/synthetic-data, react, react-dom (+26 more)

### Community 6 - "inventorySource.ts"
Cohesion: 0.10
Nodes (15): App(), AppProps, currentPath(), defaultInventorySource, createInventorySource(), HttpShadowInventorySource, InventoryData, InventorySource (+7 more)

### Community 7 - "dependencies"
Cohesion: 0.09
Nodes (21): dependencies, @avirasphere/contracts, @avirasphere/local-read-auth, @avirasphere/shadow-persistence, @avirasphere/shadow-service, @avirasphere/source-ingestion, @avirasphere/synthetic-data, @avirasphere/contracts (+13 more)

### Community 8 - "index.ts"
Cohesion: 0.12
Nodes (20): MediaAssetEvidence, QualityFinding, CurrentRow, FindingProjectionRow, HistoryCursorRow, IngestionRunRecordInput, MediaAssetRow, MediaManifestImportResult (+12 more)

### Community 9 - "compilerOptions"
Cohesion: 0.10
Nodes (19): DOM, DOM.Iterable, compilerOptions, allowJs, allowSyntheticDefaultImports, esModuleInterop, forceConsistentCasingInFileNames, isolatedModules (+11 more)

### Community 10 - "index.ts"
Cohesion: 0.12
Nodes (16): IngestionRunEvent, IngestionRunListRequest, IngestionRunListResult, IngestionRunRepositoryQuery, InventoryListRequest, InventoryListResult, MediaManifestListResult, ReconciliationIssue (+8 more)

### Community 11 - "app.ts"
Cohesion: 0.17
Nodes (15): baseHeaders(), createShadowApiServer(), decodeSegment(), firstHeader(), HttpProblem, parsePrincipal(), ProblemDetails, sendJson() (+7 more)

### Community 12 - "SqliteShadowInventoryRepository"
Cohesion: 0.20
Nodes (5): shutdown(), assertValidIngestionRun(), canonicalMediaManifest(), payloadHash(), SqliteShadowInventoryRepository

### Community 13 - "index.ts"
Cohesion: 0.18
Nodes (9): SnapshotImportResult, ReconciliationReport, BlockedSnapshotError, ingestReadOnlySnapshot(), ShadowImportPolicy, ShadowIngestionRepository, ShadowIngestionResult, SourceBoundaryError (+1 more)

### Community 14 - "ShadowInventoryService"
Cohesion: 0.20
Nodes (5): assertTenantScope(), parseTimelineCursor(), ShadowInventoryRepository, ShadowInventoryService, timelineCursor()

### Community 15 - "index.test.ts"
Cohesion: 0.27
Nodes (13): isIngestionRunEvent(), isIngestionRunListResult(), isInventoryListResult(), isMediaManifestListResult(), isNonNegativeInteger(), isReconciliationReport(), isRuntimeRecord(), isRuntimeString() (+5 more)

### Community 16 - "package.json"
Cohesion: 0.13
Nodes (14): dependencies, @avirasphere/shadow-persistence, @avirasphere/shadow-service, devDependencies, @avirasphere/synthetic-data, exports, @avirasphere/shadow-persistence, @avirasphere/shadow-service (+6 more)

### Community 17 - "compilerOptions"
Cohesion: 0.15
Nodes (12): compilerOptions, allowImportingTsExtensions, composite, lib, tsBuildInfoFile, types, extends, include (+4 more)

### Community 18 - "renderedSmoke.ts"
Cohesion: 0.24
Nodes (9): evaluateRenderedHtml(), FirecrawlResponse, RenderedSmokeOptions, RenderedSmokeReport, requiredMarkers, requireHttpsUrl(), runRenderedSmoke(), options (+1 more)

### Community 19 - "index.test.ts"
Cohesion: 0.15
Nodes (8): InventoryIdentityMutationError, MediaManifestConflictError, SnapshotCursorConflictError, SnapshotReplayError, expectedMediaManifests, snapshot, tempDirectories, inventoryFixtures

### Community 20 - "package.json"
Cohesion: 0.15
Nodes (12): dependencies, @avirasphere/contracts, devDependencies, @avirasphere/synthetic-data, exports, @avirasphere/contracts, @avirasphere/synthetic-data, name (+4 more)

### Community 21 - "package.json"
Cohesion: 0.15
Nodes (12): exports, ./styles.css, react, react-dom, name, peerDependencies, react, react-dom (+4 more)

### Community 22 - "compilerOptions"
Cohesion: 0.17
Nodes (11): compilerOptions, composite, lib, tsBuildInfoFile, types, extends, include, ES2022 (+3 more)

### Community 23 - "compilerOptions"
Cohesion: 0.17
Nodes (11): compilerOptions, composite, lib, tsBuildInfoFile, types, extends, include, ES2022 (+3 more)

### Community 24 - "compilerOptions"
Cohesion: 0.17
Nodes (11): compilerOptions, composite, lib, tsBuildInfoFile, types, extends, include, ES2022 (+3 more)

### Community 25 - "SpinViewer.tsx"
Cohesion: 0.45
Nodes (8): angleForFrame(), frameFromPointerDelta(), normalizeFrame(), DragState, drawSyntheticVehicle(), drawWheel(), SpinViewer(), SpinViewerProps

### Community 26 - "tsconfig.json"
Cohesion: 0.18
Nodes (10): compilerOptions, types, extends, include, node, src, ../../tsconfig.base.json, @testing-library/jest-dom (+2 more)

### Community 27 - "ShadowSnapshot"
Cohesion: 0.27
Nodes (4): parseSnapshot(), ShadowSnapshot, ReadOnlyShadowSourceAdapter, StaticShadowSourceAdapter

### Community 28 - "package.json"
Cohesion: 0.20
Nodes (9): dependencies, @avirasphere/contracts, exports, @avirasphere/contracts, name, private, type, types (+1 more)

### Community 29 - "Dealer Media Platform"
Cohesion: 0.22
Nodes (9): Independent Application Boundary, Readiness Auditor Boundary, Shared Shadow Read Set, Four-Envelope Verification, Readiness Evidence Command, Dealer Media Platform, Dykes Shadow Pilot, Read-Only Readiness Auditor (+1 more)

### Community 30 - "index.test.ts"
Cohesion: 0.36
Nodes (8): createFixture(), fixedNow(), fixedTimestamp(), temporaryDirectories, duplicateIssues(), normalized(), ReadPrincipal, reconcileSnapshot()

### Community 31 - "docs_next_production_slice_md_no_deployment_no_staging_boundary"
Cohesion: 0.29
Nodes (8): Next production slice: Dykes shadow pilot, No deployment and no staging-access boundary, Production mutation block, Quality workflow documentation reference, Rendered staging smoke, Quality verification gate, Quality workflow, verify

### Community 32 - "tsconfig.json"
Cohesion: 0.25
Nodes (7): compilerOptions, composite, tsBuildInfoFile, extends, include, src, ../../tsconfig.base.json

### Community 33 - "tsconfig.json"
Cohesion: 0.25
Nodes (7): compilerOptions, composite, tsBuildInfoFile, extends, include, src, ../../tsconfig.base.json

### Community 34 - "tsconfig.json"
Cohesion: 0.25
Nodes (7): compilerOptions, composite, tsBuildInfoFile, extends, include, src, ../../tsconfig.base.json

### Community 35 - "package.json"
Cohesion: 0.29
Nodes (6): exports, name, private, type, types, version

### Community 36 - "package.json"
Cohesion: 0.29
Nodes (6): exports, name, private, type, types, version

### Community 38 - "tsconfig.json"
Cohesion: 0.40
Nodes (4): extends, include, src, ../../tsconfig.base.json

### Community 39 - "tsconfig.json"
Cohesion: 0.40
Nodes (4): extends, include, src, ../../tsconfig.base.json

### Community 40 - "Concentric Teal Ring and Lavender Dot"
Cohesion: 0.50
Nodes (4): Concentric Teal Ring and Lavender Dot, Rounded Diamond Frame, Studio Favicon Emblem, Target-Like Motif

### Community 41 - "tsconfig.json"
Cohesion: 0.50
Nodes (3): extends, files, ./tsconfig.base.json

### Community 42 - "rendered-smoke job"
Cohesion: 0.67
Nodes (3): readiness:rendered, rendered-smoke job, Rendered staging smoke

### Community 44 - "Canonical Application Index"
Cohesion: 0.67
Nodes (3): Canonical Application Index, Local API Route Sitemap, Workspace Package Index

## Knowledge Gaps
- **312 isolated node(s):** `name`, `version`, `private`, `type`, `dev` (+307 more)
  These have ≤1 connection - possible missing edges or undocumented components.
- **4 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `SqliteShadowInventoryRepository` connect `SqliteShadowInventoryRepository` to `index.ts`, `server.ts`, `index.ts`, `index.ts`, `index.ts`, `ShadowInventoryService`, `index.test.ts`, `ShadowSnapshot`?**
  _High betweenness centrality (0.014) - this node is a cross-community bridge._
- **Why does `ShadowSnapshot` connect `ShadowSnapshot` to `server.ts`, `inventorySource.ts`, `index.ts`, `index.ts`, `SqliteShadowInventoryRepository`, `index.ts`, `index.test.ts`, `index.test.ts`, `index.test.ts`?**
  _High betweenness centrality (0.013) - this node is a cross-community bridge._
- **Why does `InventoryItem` connect `index.ts` to `index.ts`, `server.ts`, `SqliteShadowInventoryRepository`?**
  _High betweenness centrality (0.007) - this node is a cross-community bridge._
- **What connects `name`, `version`, `private` to the rest of the system?**
  _312 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `index.ts` be split into smaller, more focused modules?**
  _Cohesion score 0.0609009009009009 - nodes in this community are weakly interconnected._
- **Should `devDependencies` be split into smaller, more focused modules?**
  _Cohesion score 0.043478260869565216 - nodes in this community are weakly interconnected._
- **Should `index.ts` be split into smaller, more focused modules?**
  _Cohesion score 0.08456659619450317 - nodes in this community are weakly interconnected._