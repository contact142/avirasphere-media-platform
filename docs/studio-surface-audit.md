# 360 Studio surface audit

Last updated: 2026-08-01.

This is the client-safe coverage ledger for Avirasphere 360 Studio. It records generic product behaviors only. It does not include third-party names, branding, copy, assets, private APIs, customer data, credentials, or screenshots from authenticated accounts.

## Audit coverage

| Evidence surface | Coverage | Notes |
| --- | --- | --- |
| Public support corpus | Complete | All 14 core collections plus 5 adjacent-product collections were indexed: 167 current article listings in total. |
| Public product and plan surfaces | Complete | Core tours plus automotive capture, measurement, floor-plan, capture-service, generated-video, video-editing, SDK/API, collaboration, sharing, branding, analytics, team, and plan-dependent surfaces were inventoried. |
| Current release announcements | Complete | Recent download, infospot, floor-plan, collaboration, splash, watermark, library, navigation, transition, and team-clone announcements were reviewed. |
| Signed-in dashboard and account navigation | Connection required | Must be rechecked in the connected Chrome profile because controls can vary by account and plan. |
| Signed-in editor, dialogs, and viewer | Connection required | Must be rechecked with a disposable test tour; no customer tour or media may be changed. |
| Paid, enterprise, and external-service execution | Not claimable | Billing, team, mobile, live-call, AI, floor-plan, DNS, and partner integrations require entitlements or credentials not bundled with this repository. |

“Complete” means every visible collection or listing in the stated public surface was indexed on the audit date. It does not imply access to hidden, experimental, enterprise-only, or account-restricted features.

## Production-backed Avirasphere coverage

| Capability family | Current implementation |
| --- | --- |
| Dashboard and library | Account-scoped tours, search, filters, sorting, grid/list views, collections, analytics, archive, and restore |
| Creation | Panorama tours, image slideshows, vehicle spins, product spins, bounded upload validation, partial-draft preservation, and retry |
| Scene editing | Add, order, accessible move, fast rename, initial scene/view, north point, link hotspots, automatic linkback, and infospots |
| Viewer | Panorama pointer/touch/wheel/keyboard interaction, spin pointer/touch/button/keyboard/scrubber interaction, scene ribbon, hotspots, auto-rotation, and fullscreen |
| Publishing | Immutable revisions, unpublished-change tracking, private preview, hosted public link, iframe mode, social actions, and MLS-safe output |
| Engagement | Durable public-view events, account reports, viewer lead capture, private lead inbox, and optional webhook delivery |
| Google publication | OAuth, Places search, resumable panorama upload, pose, heading, connections, status, and retry when configured |
| Identity and ownership | OIDC account isolation, emergency access-key mode, build-time white labeling, durable client-owned storage, and documented backup/restore |

## Known capability gaps and adapter boundaries

These were present in the audited reference surface or support corpus but are not production-backed in this repository. They must not be presented as live until an implementation, test, entitlement, and operating owner exist.

| Area | Missing or adapter-dependent capability |
| --- | --- |
| Account commerce | Plans, upgrades, invoices, receipts, commissions, referrals, entitlements, seats, and hosted account deletion |
| Team collaboration | Granular permissions, feedback, joined/owned team workspaces, ownership transfer, and cloning from a team workspace |
| Multi-tour organization | Public collection links, tags, combined-tour viewers, and cross-account transfer |
| Tour privacy | Viewer passwords, privacy schedules, unlock flows, and plan-based publication limits |
| Offline delivery | Downloadable self-hosted viewer packages, downloaded-tour revision workflow, expiry policy, and offline share-control settings |
| Live collaboration | In-tour video calls, participant presence, synchronized navigation, screen sharing, chat, file sharing, drawing, device testing, and appointment scheduling |
| Floor plans and spatial models | Scanner ingestion, 2D plans, multi-floor navigation, room naming, dollhouse views, depth maps, and plan ordering |
| Motion and VR | Gyroscope navigation, headset mode, mobile fullscreen compatibility, and device capability fallbacks |
| Additional scene media | Native 360-video playback, native 2D-video scenes, cubemap conversion, and video-specific viewer controls |
| Sound | Ambient audio, custom tracks, hover sounds, click sounds, mute state, and autoplay-safe playback |
| Scene utilities | Replace media while retaining metadata, horizontal rotation limits, back-history navigation, depth/parallax transitions, and legacy compass migration |
| Advanced infospots | Image slideshows, arbitrary embedded media, custom HTML, custom scripts, custom icons, and reusable media/icon libraries |
| Per-tour branding | Uploaded logo, contact card, font, watermark, splash/play screen, share-preview image, reusable brand kits, and per-tour domain selection |
| External analytics | GA4 configuration, documented event mapping, consent policy, and customer-owned analytics delivery |
| Capture applications | Mobile capture, camera pairing, automotive capture timing, detail-photo workflow, spin hardware guidance, and app-store delivery |
| Partner integrations | Automotive listing feeds, MLS provider registration, website/CMS plugins, marketplace apps, and custom enterprise workflows |
| Domain operations | In-app domain onboarding, multiple domains, DNS validation, CAA/A-record/CNAME guidance, certificate issuance, and automated activation status |
| Localization and compliance | Runtime language selection, translation management, documented device matrix, and formal accessibility conformance evidence |
| Generated media | AI skyboxes, virtual staging, image-to-video, avatars, narration, floor-plan generation, credit metering, and moderation |
| Community and support | Public demos/community browsing, jobs, forum/profile surfaces, support content, and hosted moderation |
| Developer platform | Client SDK, external creation API, partner provisioning, usage limits, developer credentials, and integration support |
| Measurement and reporting | In-panorama measurement, damage markers, notes, remote room/wall measurement, sketches, professional reports, and ESX/FML/CSV/PDF exports |
| Managed services | Photographer ordering, capture packages, project assignment, service-area routing, turnaround tracking, deliverables, revisions, and quality control |
| Hardware and fulfillment | Mobile rotator kits, camera bundles, shipping, activation, warranties, and order support |
| Video post-production | Footage upload, editing orders, turnaround, revision requests, branded outputs, and downloadable deliverables |

## Release rule

A capability may move from the gap table to production-backed coverage only when all of the following are true:

1. The client-facing control performs a real operation or clearly identifies an external adapter requirement.
2. Account and permission boundaries are enforced server-side.
3. Data is durable, recoverable, and included in the backup procedure.
4. Automated tests cover success, failure, and tenant isolation where applicable.
5. Required credentials, plans, legal rights, and operating owners are documented.
6. The production container and public route pass health and smoke checks.

## Signed-in crawl checklist

When the connected Chrome profile is available, inspect without changing customer data:

- dashboard sidebar, top bar, search, tabs, sorting, cards, overflow menus, collections, teams, and account menus;
- every create-menu format and plan/upgrade boundary;
- editor rail, scene manager, canvas menus, hotspot/infospot types, brand, lead, privacy, team, application, and publish panels;
- preview/viewer controls across desktop and responsive layouts;
- share, embed, MLS-safe, download, analytics, and Google publication dialogs;
- billing, domain, marketplace, community, referral, profile, notification, and help surfaces;
- disabled, locked, empty, loading, validation, success, and failure states visible to the audit account.

Record generic labels, control types, state transitions, and dependencies only. Do not capture customer names, emails, tour titles, media, access tokens, request payloads, or private API details.
