# Avirasphere 360 Studio parity map

This document translates the visible CloudPano product workflows into an original, Avirasphere-branded implementation. It is a behavior and information-architecture reference, not a copy of CloudPano source code, private APIs, or media assets.

## Product shell

| Area | Observed behavior | Avirasphere target | Status |
| --- | --- | --- | --- |
| Sidebar | Home, teams, marketplace, onboarding, discovery, community, jobs, profile, white-label URLs, account and help | Persistent Studio navigation with a compact responsive rail | Control-complete; connected panels disclose module readiness |
| Top bar | Workspace identity, Tour Flash, global search, onboarding, notifications, create, account | Workspace-aware header connected to CRM SSO identity | Control-complete |
| Overview | Reach, monthly views, community, billing, and creation cards | Published-project totals plus honest analytics readiness and seven creation controls | Control-complete; viewer event ingestion remains |
| Tour library | Tabs, sort, grid/list modes, collections, tour cards, actions | Matching tab set, sorting controls, local account-scoped collections, and real tour actions | Control-complete; server-synced collections and recycle restore remain |
| Marketing | Growth, client billing, referrals, and marketplace prompts | Avirasphere marketing showcase and future billing/referral modules | Showcase retained |

## Creation flow

The primary Create action opens a five-format picker with:

1. Virtual Tour
2. Video Tour
3. Photo Slideshow
4. Vehicle Spin
5. Product Spin

Each selection is mapped into the existing upload pipeline. Virtual tours begin with panorama media, slideshows begin with still images, and video/spin formats begin with video ingestion. The current two-step title and media wizard remains the functional creation engine.

### Next creation milestones

- Expand the wizard to the seven-step structure: title, address, category, media, audience, add-ons, review.
- Add format-specific project models rather than representing every format as a tour with typed scenes.
- Add starter templates and safe demo previews without creating records until the user confirms.
- Add autosaved creation drafts and recent-template shortcuts.

## Tour editor parity

Already available:

- Matching editor rail: Edit Tour, Apps, Brand Kit, Lead Gen, Settings, Team, and AI Spin Centering
- Searchable app panel with clear entitlement/readiness feedback
- Scene manager and upload
- Fast rename
- Linked hotspots and automatic linkbacks
- Initial view controls
- Branding and tour settings
- Preview, publish, share, embed, and unbranded links
- Google Street View connection and publication workflow
- Interactive vehicle spin scenes

Remaining modules:

- App entitlement and installation state
- Reusable brand kits
- Lead-capture form builder and lead inbox
- Team roles and per-tour collaboration
- Floor plans and sidebar builder
- Custom CSS/JavaScript with account-level reusable scripts
- Video rendering, AI avatar, and guided tour narration
- Downloadable/offline packages

## Distribution and account parity

The matching dashboard controls now open informative, interactive account panels rather than dead placeholders. Remaining connected services are:

- Analytics reports with event ingestion, date filters, referrers, devices, and per-tour performance
- Onboarding checklist driven by completed actions
- Marketplace catalog and entitlement management
- Explore/community publishing and moderation
- Public creator profile
- Jobs board
- White-label domain provisioning and certificate status
- Billing, team seats, integrations, and referral management
- Notification center

## Delivery sequence

1. Dashboard shell and five-format picker.
2. Seven-step, format-aware creation workflow.
3. Brand kits, lead generation, apps, and team sharing in the editor.
4. Analytics, marketplace, onboarding, profiles, and account screens.
5. Collections, recycle bin, community distribution, billing, and white-label domain automation.
6. Cross-browser accessibility, responsive visual regression, load testing, and production rollout.

Every milestone should preserve CRM tenant isolation and use account-scoped server data. Visual assets, copy, and implementation remain original to Avirasphere.
