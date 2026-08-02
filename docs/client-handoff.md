# Client import and handoff

This runbook turns a fork of Avirasphere 360 Studio into a client-owned, independently deployed product. Complete every launch gate before directing customer traffic to the new domain.

## 1. Ownership package

Transfer or recreate these items in the client’s accounts:

- GitHub repository and branch protection;
- public domain and DNS;
- server or container platform;
- TLS and Traefik configuration, or equivalent reverse-proxy rules;
- OIDC/command-center application registration;
- Google Cloud project when Street View publishing is required;
- persistent media storage and backup target;
- command-center lead webhook;
- monitoring and incident contacts.

Do not transfer Avirasphere production secrets or the live media volume. Generate new encryption, session, webhook, OAuth, and emergency-access secrets for the client.

## 2. Configure the product identity

Copy `.env.example` to the client’s secret/configuration store. These values are build-time UI settings:

```dotenv
VITE_STUDIO_BRAND_NAME=Client Brand
VITE_STUDIO_PRODUCT_NAME=360 Studio
VITE_STUDIO_LOGO_URL=/branding/client-logo.svg
VITE_STUDIO_COMMAND_CENTER_URL=https://command.client.example
VITE_STUDIO_MARKETING_BANNER_URL=/branding/studio-banner.jpg
VITE_STUDIO_SALES_SHEET_URL=/branding/studio-sales-sheet.pdf
```

Place referenced files below `apps/studio/public/branding/`, or use HTTPS URLs controlled by the client. Rebuild the Studio image after any `VITE_` value changes.

Set the deployment identity separately:

```dotenv
STUDIO_HOST=studio.client.example
STUDIO_ALT_HOST=studio.client.example
STUDIO_PUBLIC_ORIGIN=https://studio.client.example
STUDIO_CONTAINER_NAME=client-360-studio
MEDIA_API_CONTAINER_NAME=client-360-media-api
MEDIA_DATA_PATH=/srv/client-360-media
```

`STUDIO_PUBLIC_ORIGIN` is authoritative for share links, embed links, OAuth callbacks, origin validation, and public manifests. It must match the browser origin exactly.

## 3. Connect the command center

The production path uses account-bound OpenID Connect. Configure the server-only values for the client’s registered application:

```dotenv
STUDIO_OIDC_ISSUER=https://identity-provider.example
STUDIO_OIDC_CLIENT_ID=registered-client-id
STUDIO_OIDC_CLIENT_SECRET=registered-client-secret
STUDIO_SESSION_SECRET=generate-at-least-32-random-characters
STUDIO_OIDC_AUTH_ACCOUNT_PARAMETER=account_id
STUDIO_OIDC_ACCOUNT_CLAIM=
STUDIO_OIDC_ACCESS_CHECK_URL_TEMPLATE=https://command.client.example/api/users/{userId}/accounts/{accountId}
STUDIO_OIDC_NAME_CLAIM=name
STUDIO_OIDC_EMAIL_CLAIM=email
STUDIO_OIDC_SCOPES=openid profile
STUDIO_OIDC_REDIRECT_URI=https://studio.client.example/api/v1/auth/callback
```

The implementation supports either a signed account claim or a post-login account-access check. The contextual account from the launch URL must equal the verified account before the server issues its HttpOnly session.

For a Business Center marketplace integration, also provision the marketplace private key, vendor app ID, token URL, and permission-check template documented in [Business Center SSO](business-center-sso.md).

### Diagnosing `sso_access_token_invalid`

This error means the CRM permission service rejected the server’s marketplace access token. Verify all of the following before changing application code:

1. The private key mounted in the media API matches the public key registered for the marketplace app.
2. `STUDIO_VENDOR_APP_ID` belongs to that same app registration.
3. The marketplace token URL and permission URL are for the same environment.
4. The client assertion and server clocks are within the provider’s accepted time window.
5. The launched user has access to the contextual account.
6. The callback and public origin use the exact registered HTTPS host.

Rotate a rejected key and secret; never commit them to GitHub or place them in a `VITE_` variable.

## 4. Configure optional integrations

### Google Street View

```dotenv
GOOGLE_CLIENT_ID=google-web-client-id
GOOGLE_CLIENT_SECRET=google-web-client-secret
GOOGLE_MAPS_API_KEY=server-side-places-key
GOOGLE_REDIRECT_URI=https://studio.client.example/api/v1/media/google/oauth/callback
```

Enable the Street View Publish API and Places API for the same project. Add the exact redirect URI to the web OAuth client. Google refresh tokens are encrypted at rest using a key derived from the Studio server secret.

### Lead webhook

```dotenv
LEAD_WEBHOOK_URL=https://command.client.example/hooks/tour-leads
LEAD_WEBHOOK_SECRET=generate-a-dedicated-webhook-secret
```

The endpoint receives this shape:

```json
{
  "event": "tour.lead.created",
  "lead": {
    "id": "uuid",
    "tourId": "uuid",
    "name": "Viewer name",
    "email": "viewer@example.com",
    "phone": "",
    "message": "",
    "createdAt": "2026-08-01T00:00:00.000Z"
  },
  "tour": {
    "id": "uuid",
    "title": "Tour title",
    "stockNumber": "OPTIONAL-ID"
  },
  "destinationEmail": "owner@example.com"
}
```

The request uses `Authorization: Bearer <LEAD_WEBHOOK_SECRET>` when a secret is configured. The lead is written to Studio storage before delivery is attempted.

## 5. Deploy

The included Compose stack assumes an existing Traefik network/router environment. Adapt the labels if the client uses another ingress.

The base stack serves the complete Studio application. Do not include `deploy/docker-compose.redirect.yml` in a client launch; that optional overlay is reserved for redirecting context-free visits to the Avirasphere-hosted root while retaining its SSO and viewer routes.

```bash
npm ci
npm run check
docker compose --env-file .env -f deploy/docker-compose.yml config
docker compose --env-file .env -f deploy/docker-compose.yml up -d --build
```

Verify:

```bash
curl --fail https://studio.client.example/healthz
curl --fail https://studio.client.example/api/v1/auth/session
```

The first endpoint is served by Nginx and the second reports the configured authentication mode. Do not expect an unauthenticated OIDC request to list account data.

## 6. Back up and restore

Back up the entire `MEDIA_DATA_PATH`, preserving file names and permissions. The directory contains tour manifests, source media, derivatives, immutable revisions, collections, analytics, leads, and encrypted integration state.

A recovery rehearsal must:

1. stop writes or snapshot the volume atomically;
2. restore the full directory to an isolated environment;
3. start the media API with matching server secrets;
4. open an account-owned draft and published tour;
5. verify source/preview delivery, collections, reports, leads, and Google connection state;
6. confirm an archived tour can be restored.

Encrypted Google tokens cannot be decrypted after losing or changing the relevant server secret. A client can reconnect Google, but this should still be part of the recovery plan.

## 7. Launch acceptance checklist

- [ ] Branding contains no Avirasphere names or assets unless licensed for the client.
- [ ] Production domain, TLS, CSP, and frame-ancestor rules are correct.
- [ ] Two different command-center accounts cannot see each other’s tours, collections, analytics, or leads.
- [ ] A 2:1 panorama can be uploaded, edited, previewed, published, shared, and embedded.
- [ ] A video spin is processed by FFmpeg and works with drag, touch, buttons, keyboard, and scrubber controls.
- [ ] Scene links, infospots, initial view, north, auto-rotate, and scene ribbon behave correctly.
- [ ] Lead capture stores a request and the webhook reports delivered or delivery failed accurately.
- [ ] Recycle Bin archive and restore preserve source media and revision history.
- [ ] Google publication passes when enabled, or clearly reports its missing configuration when disabled.
- [ ] Full repository check and container builds pass from a clean clone.
- [ ] Backup and restore have been rehearsed.
- [ ] Client owns the GitHub organization, domain, infrastructure, identity app, secrets, and operational contacts.

## 8. Deliberate external-service boundaries

The repository does not include third-party source code or hosted marketplace, billing, community, AI, floor-plan, referral, or job services. Corresponding UI surfaces are explicit integration/readiness panels. Connect client-owned services through documented APIs and entitlements instead of presenting unavailable services as live.
