# CloudPano Studio behavior map

Last updated: 2026-08-01.

This document maps the public CloudPano Studio workflow into Avirasphere's original implementation. It is a clean-room behavior map: screen hierarchy, actions, state transitions, and output contracts are reproduced from public product/help evidence, while vendor source, assets, branding, copy, and pixel-identical layout are excluded.

## Core product loop

```text
My Tours dashboard
  → New Tour: name and inventory reference
  → Select stitched 360° JPEGs, vehicle-spin videos, or flat images
  → Tour editor: typed scene canvas plus left scene manager
  → Set per-scene initial views and north points
  → Add scene-link hotspots or information hotspots
  → Reorder and rename scenes
  → Preview the complete viewer
  → Publish an immutable revision
  → Share direct link, iframe embed, or social link
  → Measure public sessions and capture enabled viewer requests
  → Organize account collections or archive/restore from Recycle Bin
  → Optionally publish eligible panoramas to Google Street View
```

Public evidence:

- [Dashboard access and tour management](https://help.cloudpano.com/en/articles/5757684-dashboard-access-and-manage-tours)
- [Upload images](https://help.cloudpano.com/en/articles/5757648-upload-images)
- [Initial views and north points](https://help.cloudpano.com/en/articles/5757641-setup-navigation-using-initial-views-and-north-points)
- [Scene ordering](https://help.cloudpano.com/en/articles/5757638-how-can-i-change-the-order-of-scenes-in-my-tour)
- [Scene-link hotspots](https://help.cloudpano.com/en/articles/5757649-add-a-hotspot-to-link-scenes)
- [Infospots and hotspots](https://help.cloudpano.com/en/articles/6061940-how-to-add-infospots-and-hotspots)
- [Automatic linkback](https://help.cloudpano.com/en/articles/5757634-working-with-automatic-linkback)
- [Tour viewer overview](https://help.cloudpano.com/en/articles/5757674-tour-viewer-overview)
- [Finding a share link](https://help.cloudpano.com/en/articles/5757667-how-to-find-the-share-link-for-your-tour)
- [Fast Rename tool](https://blog.cloudpano.com/new-feature-the-fast-rename-tool-on-cloudpano/)
- [2D and 360 screenshot capture](https://blog.cloudpano.com/feature-update-how-to-take-360-and-2d-screen-shots-for-editing-on-your-virtual-tours/)
- [MLS-compliant publishing](https://help.cloudpano.com/en/articles/5757663-how-do-i-share-the-link-to-my-mls)
- [Interactive 360 virtual vehicle spins](https://help.cloudpano.com/en/articles/6061922-introduction-to-cloudpano-interactive-360-virtual-vehicle-spins)
- [360 video upload](https://help.cloudpano.com/en/articles/6753502-how-do-i-upload-360-video-to-cloudpano)
- [Current Google Street View publication process](https://help.cloudpano.com/en/articles/7939763-understanding-the-google-street-view-gsv-publishing-process-with-cloudpano)

## Screen map

### 1. My Tours dashboard — `/`

Purpose: visual library and the only default application surface.

Mapped structure:

- compact product header;
- active `My Tours` destination;
- prominent `New Tour` action;
- searchable grid of wide panorama cards;
- card status, tour title, inventory reference, scene count, and updated date;
- card actions: View, Edit, Share, Clone, and Delete;
- simple loading, empty, error, and no-results states.

Delete is recoverable at the storage boundary: the tour is archived from the library, while uploaded source files and published revision files remain preserved.

### 2. New Tour wizard

Step 1 asks for:

- tour name;
- optional stock number or VIN;
- Studio access password.

Step 2 accepts:

- multiple stitched panorama JPEGs with approximately 2:1 equirectangular projection and at least 2048 pixels of width;
- one or more MP4/MOV vehicle walkarounds between 2 seconds and 3 minutes, up to 500 MB each;
- flat JPEG/PNG images up to 200 MB each.

Each source is decoded and validated on the VPS. The VPS preserves the original and writes a separate web derivative. Vehicle video is inspected with FFprobe and extracted by FFmpeg into a bounded sequence of up to 72 JPEG frames; those public immutable frames drive the real spin viewer while the source video remains password-protected.

Uploads are tracked per image. A failed validation does not discard the tour or the scenes that already succeeded: the saved draft remains available, and failed files can be retried without creating a duplicate tour. Original camera filenames are URI-component encoded across the HTTP boundary, so spaces, punctuation, and Unicode filenames from Insta360 exports remain safe.

### 3. Tour Studio — `/studio/{tourId}`

Mapped structure:

- thin cyan-to-blue-to-violet product bar with Dashboard, editable title, save state, Preview, and split Publish actions;
- dark left tool rail for Edit Tour, Brand Kit, Settings, Share, and My Tours;
- adjacent vertical scene manager with Tour Properties, Add Images, Fast Rename, Sort Scenes, drag ordering, accessible up/down ordering, initial-scene markers, and Add Scene;
- full-canvas viewer that switches between interactive equirectangular panoramas, real car-spin frame sequences, and flat images;
- compass control at the upper right for the north point;
- scene identity at the upper left;
- floating bottom action strip for Infospot, Link Hotspot, Set Initial View, and Preview;
- right-click canvas menu for a 2D current-view capture or 360° scene download;
- contextual hotspot inspector only when a hotspot is selected;
- focused dialogs for Fast Rename, hotspot, scene, viewer, and share settings.

Fast Rename keeps the scene-manager order, previews one panorama at a time, offers automotive quick names, and commits the complete naming pass as one serialized draft save.

The editor does not contain inventory queues, processing statistics, API diagnostics, release-readiness cards, or synthetic-data warnings.

### 4. Hotspot behavior

Link Hotspot:

1. place at the center of the current camera view;
2. choose another scene;
3. save a spherical yaw/pitch anchor;
4. automatically add a return link when the target does not already link back.

Infospot:

1. place at the center of the current camera view;
2. enter a label, optional description, optional safe `http(s)` link, open-window preference, and visual style;
3. save a spherical yaw/pitch anchor;
4. open an information card when selected in the viewer.

Hotspots are projected against the WebGL camera during every render, so they stay attached to their panorama position while the viewer rotates or zooms.

### 5. Preview and public viewer — `/tour/{tourId}`

Mapped behavior:

- drag, touch, wheel, and keyboard camera controls;
- pointer, touch, arrow-button, keyboard, and scrubber controls for real vehicle-spin frames;
- tour title and current scene context;
- thumbnail scene ribbon;
- link-hotspot scene navigation;
- infospot information card;
- optional auto rotation;
- full-screen action;
- branded, unbranded, preview, and iframe modes.

`?preview=1` reads the current draft. The canonical public URL reads only the active published revision.

### 6. Share modal

Mapped structure:

- high-contrast gradient header;
- unbranded-link switch;
- direct-link field and Copy action;
- iframe-code field and Copy action;
- Facebook, LinkedIn, and email actions.

The editor's split Publish menu also exposes hosted publishing, website/embed sharing, an MLS-style unbranded link, and a JSON tour-structure backup. The backup is explicitly a manifest backup, not a self-hosted offline viewer bundle.

The public iframe URL uses `?embed=1`; Nginx supplies the embed-specific response headers on `/tour/*`. Dashboard and Studio routes use a separate frame policy that trusts only `crm.avirasphere.com` for the Business Center project.

### 7. Google Street View dialog

Mapped behavior:

- reports exact missing Google Cloud environment names and the callback URI without exposing credential values;
- opens a state-protected OAuth consent popup for the `streetviewpublish` scope and stores refresh credentials encrypted on the VPS;
- searches Places API (New) for the dealership/location and requires the operator to select the exact target;
- lists eligible and excluded scenes before submission;
- requires an active hosted revision and an explicit authority checkbox on each request;
- creates an XMP-bearing Google derivative for each eligible full panorama;
- uses Google's resumable upload protocol and queries the received offset after interrupted or failed transfers;
- publishes place, latitude/longitude, capture time, north-point heading, and inter-scene connections;
- persists Google photo IDs, share links, Maps processing status, partial failures, and retry state on the tour.

Car-spin and flat-image scenes remain part of the hosted tour but are intentionally excluded from Google Street View, whose photo endpoint accepts full 360 panoramas.

## Persistence and revision map

```text
Tour draft JSON
  ├─ ordered scene metadata
  ├─ initial scene and per-scene opening view
  ├─ north points
  ├─ link/info hotspots
  └─ viewer settings

Preserved scene media
  ├─ source.jpg / source.png / source.mp4 / source.mov
  ├─ preview.jpg / preview.png
  └─ frames/frame-NNN.jpg

Publish
  └─ immutable revision JSON
       └─ active revision pointer on the mutable draft

Optional Google publication
  ├─ encrypted OAuth token set
  ├─ XMP-bearing publication derivatives
  └─ persisted external photo IDs, status, and share links
```

Editing a published tour marks the draft as having unpublished changes. It does not mutate the active public revision. Publishing creates a new revision ID and atomically advances the active pointer.

Editor saves are serialized in interaction order. Preview and Publish wait for the latest queued save—including an in-progress title edit—before reading or activating the draft, preventing an older response from replacing newer edits.

## Runtime routes

| Route | Responsibility |
| --- | --- |
| `/` | My Tours dashboard and New Tour wizard |
| `/studio/{tourId}` | Draft editor |
| `/tour/{tourId}?preview=1` | Draft preview |
| `/tour/{tourId}` | Active public revision |
| `/tour/{tourId}?embed=1` | Website iframe viewer |
| `/pano/{panoramaId}` | Backward-compatible legacy one-scene viewer |

## Media API routes

| Method and route | Responsibility |
| --- | --- |
| `GET /api/v1/media/tours` | Tour-card library |
| `POST /api/v1/media/tours` | Authenticated draft creation |
| `GET /api/v1/media/tours/{id}` | Current draft manifest |
| `PATCH /api/v1/media/tours/{id}` | Authenticated scene/settings save |
| `DELETE /api/v1/media/tours/{id}` | Authenticated recoverable archive |
| `POST /api/v1/media/tours/{id}/scenes` | Authenticated validated panorama, car-spin, or flat-image upload |
| `POST /api/v1/media/tours/{id}/publish` | Immutable revision publication |
| `GET /api/v1/media/tours/{id}/public` | Active public revision |
| `POST /api/v1/media/tours/{id}/clone` | Authenticated draft clone |
| `GET /api/v1/media/google/status` | Google configuration and OAuth state |
| `POST /api/v1/media/google/oauth/start` | State-protected Google authorization start |
| `GET /api/v1/media/google/oauth/callback` | OAuth exchange and encrypted credential storage |
| `DELETE /api/v1/media/google/oauth` | Disconnect stored Google authorization |
| `POST /api/v1/media/google/places` | Google Places publication-target search |
| `POST /api/v1/media/tours/{id}/google/publish` | Explicitly confirmed Google Street View submission |
| `GET /media/tours/{tourId}/{sceneId}/preview.{jpg,png}` | Immutable web derivative |
| `GET /media/tours/{tourId}/{sceneId}/frames/frame-NNN.jpg` | Immutable real spin frame |
| `GET /media/tours/{tourId}/{sceneId}/source.{jpg,png,mp4,mov}` | Password-protected preserved original |

## Removed from the shipped Studio surface

- dealer inventory table;
- capture, processing, release, and issue queues;
- synthetic-shadow status banner;
- reconciliation and integration-health panels;
- summary metric cards;
- API status badges;
- derivative comparison/review panel;
- shopper lead-form demo;
- local standard-photo/video staging controls;
- speculative three-pane Media Lab inspector.

Those concepts may remain in isolated legacy source packages, but they are no longer imported into the production Studio application and are removed from the client bundle through tree shaking.
