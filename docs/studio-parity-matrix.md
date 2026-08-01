# Avirasphere Studio capability matrix

Last verified against the visible reference-product dashboard and editor controls on 2026-08-01.

This document tracks useful behavior, not source-code or brand cloning. Avirasphere 360 Studio uses original code, copy, assets, storage, and API contracts.

## Dashboard and account shell

| Workflow | Avirasphere behavior | Status |
| --- | --- | --- |
| Sidebar and top bar | Home, teams, marketplace, onboarding, community/account surfaces, Tour Flash, search, notifications, and Create controls | Interactive; external modules disclose readiness |
| Studio overview | Total public reach and current-month views from server event storage | Live |
| Creation launchpad | 360 photo/tour, video, slideshow, vehicle spin, product spin, AI/floor-plan/demo readiness controls | Core media formats live; AI/floor-plan require adapters |
| Tour tabs | My Tours, Shared, GSV, Demos, Win Clients, and Recycle Bin | Live filters; unsupported remote catalogs return honest empty states |
| Tour library | Search, date/name sorting, direction toggle, grid/list display, Share/Edit/More card controls | Live |
| Collections | Account-scoped server collections and tour membership | Live |
| Recycle Bin | Recoverable archive and restore without deleting sources or revisions | Live |
| Team/account isolation | Contextual OIDC account scopes tours, collections, analytics, leads, and integrations | Live when OIDC is configured |

## Creation and media

| Workflow | Avirasphere behavior | Status |
| --- | --- | --- |
| Virtual tour | Multi-scene 2:1 panorama upload and walkthrough | Live |
| Video tour / spins | Bounded MP4/MOV validation and FFmpeg extraction to immutable 12–72-frame sequences | Live |
| Photo slideshow | JPEG/PNG image scenes within the same ordered experience model | Live |
| Multi-file upload | Per-file progress, partial-draft preservation, failed-file retry, and a 24-scene batch limit | Live |
| Source preservation | Private original plus immutable public derivative/frame delivery | Live |
| AI Skybox | Readiness panel; no model or credit system is bundled | Adapter required |
| Floorplan creation | Readiness panel; no proprietary floor-plan processor is bundled | Adapter required |
| Demo tours | No fake records are inserted into a real client account | Deliberate boundary |

## Editor controls

The left rail covers the primary control set observed during the product audit:

1. Edit Tour
2. Apps
3. Brand Kit
4. Lead Gen
5. Settings
6. Team
7. AI Spin Centering

| Control | Avirasphere behavior | Status |
| --- | --- | --- |
| Add Scenes | Panorama, image, and video-spin uploads | Live |
| Fast Rename | Guided per-scene naming | Live |
| Sort Scenes | Drag plus accessible move controls | Live |
| Add Infospot | Spherical label, description, safe URL/action, target behavior, and visual style | Live |
| Link Hotspot | Spherical scene link with optional automatic linkback | Live |
| Set Initial View | Saves current yaw, pitch, and field of view | Live |
| Coming-from views | Scene-specific incoming camera views are not yet modeled | Planned model extension |
| Reset controls | Individual scene settings are editable; global reset command is not exposed | Minor gap |
| Preview | Private current-draft viewer | Live |
| Brand Kit | Per-tour accent, auto-rotation, and scene-ribbon settings | Live core; reusable kits/custom scripts need adapters |
| Lead Gen | Public CTA/form, private destination, server inbox, and optional webhook | Live |
| Team | Account ownership and team-aware sharing | Live account boundary; granular collaborator roles need adapter |
| AI Spin Centering | Uses the selected spin view as its centered opening state | Live manual centering; AI automation not bundled |

## Publishing and viewer

| Workflow | Avirasphere behavior | Status |
| --- | --- | --- |
| Hosted publish | Validates links and writes a new immutable public revision | Live |
| Draft after publish | Edits mark unpublished changes without mutating the active revision | Live |
| Direct and social share | Stable link plus Facebook/LinkedIn actions | Live |
| Iframe embed | Responsive iframe code and embed-specific viewer mode | Live |
| MLS-safe link | `clean=1` hides the configured viewer header | Live |
| Scene controls | Thumbnail ribbon, scene links, fullscreen, auto-rotation, and hotspot dialogs | Live |
| Spin controls | Drag, touch, arrow buttons, keyboard, and scrubber | Live |
| View analytics | One recorded event per browser session and tour, with aggregate/per-tour totals | Live |
| Lead capture | Public form, durable storage, delivery status, and private editor inbox | Live |
| Google Street View | Places search, OAuth, resumable upload, place/pose/heading, and scene connections | Live when configured |
| Offline package/download | Not bundled | Adapter required |

## External product modules

The following controls are useful navigation and integration seams but are not represented as completed third-party services:

- marketplace catalog, entitlement, and installation state;
- subscription billing, seats, and referral accounting;
- public community, forum, profile, jobs, and moderation;
- AI skybox, avatar, video, narration, and credit metering;
- floor-plan generation and dollhouse processing;
- automatic custom-domain DNS and certificate provisioning;
- downloadable/offline packages.

Client deployments should connect owned services through explicit adapters, permissions, and readiness states. The UI must never claim an external module is live merely because its control exists.

## Controls and accessibility acceptance

Parity requires the controls to work, not only look familiar. The repository verifies:

- pointer, touch, button, keyboard, and scrubber input for spins;
- pointer/wheel/pinch panorama movement and field-of-view bounds;
- keyboard-focus styles and semantic buttons/dialogs;
- responsive dashboard, creation, editor, share, viewer, lead, and account panels;
- immutable-public-versus-mutable-draft behavior;
- tenant isolation for tours and collections;
- recoverable archive/restore;
- real view and lead persistence.

See [Client import and handoff](client-handoff.md) for the external integrations and launch gates that remain the client owner’s responsibility.
