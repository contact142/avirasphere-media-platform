# Business Center SSO and project setup

The Studio can run as an account-scoped Business Center project. It is an OpenID Connect client: Business Center launches an account-specific URL, the media API verifies the signed CRM identity, and the resulting HttpOnly session can read and change only tours owned by that CRM account.

## 1. Register the Studio identity client

Create the OAuth2 client on the product's Integration page in Vendasta Vendor Center. Vendor Center supplies the client ID and one-time client secret. Vendasta publishes the production issuer, authorization context parameter, and required account-access endpoint.

Register this callback exactly:

```text
https://studio.avirasphere.com/api/v1/auth/callback
```

Configure the media API:

```dotenv
PUBLIC_ORIGIN=https://studio.avirasphere.com
STUDIO_OIDC_ISSUER=https://iam-prod.apigateway.co
STUDIO_OIDC_CLIENT_ID=client-id-from-vendor-center
STUDIO_OIDC_CLIENT_SECRET=client-secret-from-vendor-center
STUDIO_SESSION_SECRET=a-random-server-only-secret-of-at-least-32-characters
STUDIO_VENDOR_APP_ID=MP-QJ3NBN3WXGTVNTHJCM8DDL8WFQW45XLG
STUDIO_OIDC_AUTH_ACCOUNT_PARAMETER=account_id
STUDIO_OIDC_ACCESS_CHECK_URL_TEMPLATE=https://developers.vendasta.com/api/v1/user/{userId}/permissions/{accountId}
STUDIO_MARKETPLACE_PRIVATE_KEY_PATH=/run/secrets/vendasta-marketplace-private.pem
STUDIO_MARKETPLACE_TOKEN_URL=https://developers.vendasta.com/api/v1/oauth/token
STUDIO_OIDC_ACCOUNT_CLAIM=
STUDIO_OIDC_NAME_CLAIM=name
STUDIO_OIDC_EMAIL_CLAIM=email
STUDIO_OIDC_SCOPES=openid profile
STUDIO_OIDC_REDIRECT_URI=https://studio.avirasphere.com/api/v1/auth/callback
```

`STUDIO_SESSION_SECRET` can be generated with `openssl rand -base64 48`. Keep it stable and server-only; changing it signs every user out. `MEDIA_UPLOAD_KEY` may remain as a 24+ character emergency credential during rollout, or be blank in SSO-only mode. Vendasta restricts the `email` scope, so production requests only `openid profile`; Studio falls back to the signed subject when an email address is unavailable.

Studio appends the Business Center account ID as Vendasta's `account_id` authorization parameter. After validating the signed ID token and UserInfo subject, it exchanges a short-lived, RS256-signed application assertion for Vendasta's Marketplace V1 bearer token. Studio then calls the required `HEAD /api/v1/user/{legacyUserId}/permissions/{accountId}` endpoint before creating a session. A `403` or `404` response is denied. The Marketplace private key is mounted read-only and never included in the image or environment. The optional `STUDIO_OIDC_ACCOUNT_CLAIM` remains available for a second, provider-specific claim check but is not required by Vendasta's current flow.

Generate the Marketplace key pair once, store the private key in the deployment secret path with mode `0600`, and paste only the public key into the product's Integration page in Vendor Center:

```bash
openssl genpkey -algorithm RSA -pkeyopt rsa_keygen_bits:2048 -out vendasta-marketplace-private.pem
openssl rsa -pubout -in vendasta-marketplace-private.pem -out vendasta-marketplace-public.pem
```

Studio also loads `product_navbar_data_url` from Vendasta UserInfo, verifies that it belongs to the same signed subject, and renders Vendasta's required product navigation bar with the account ID and product ID on authenticated Studio pages. The production CSP permits only Vendasta's documented navbar script, fonts, and Business Center data origins in addition to the Studio's own assets.

## 2. Configure Product Access in Vendor Center

Create or edit the custom product and choose OAuth2 for Product Access. Use this account-specific launch URL:

```text
https://studio.avirasphere.com/api/v1/auth/login?accountId=<accountId>&returnTo=/
```

When `deploy/docker-compose.redirect.yml` is enabled on the Avirasphere host, the Nginx overlay must preserve this flow. It serves `/` when the callback-created `avirasphere_studio_session` cookie or an account launch parameter is present, while redirecting only a context-free root visit to the company website. An unconditional root redirect breaks the post-login return path.

Use this callback when generating the OAuth client:

```text
https://studio.avirasphere.com/api/v1/auth/callback
```

Leave the product's Logout URL blank until a Vendasta back-channel logout webhook keyed by `session_id` is implemented. The authenticated product navbar owns end-user logout in the current release; the Studio's same-origin `POST /api/v1/auth/logout` remains available for an explicit in-product session clear.

Vendasta documents the custom-product access choices and the `<accountId>` replacement value in [Create and manage custom products](https://docs.vendasta.com/marketplace/products/create-manage-custom-products/). Preserve the `accountId` and return path in any generated launch URL.

The default production Studio response permits framing only by `https://crm.avirasphere.com`. A white-label deployment must update `deploy/business-center-headers.conf` for the client’s command-center hostname before rollout. Hosting Studio and the command center on the same registrable site simplifies embedded sessions; the API still validates the exact `STUDIO_PUBLIC_ORIGIN` and emits secure embedded-session cookies.

## 3. Create the Business Center project

In the product’s Vendor Center integration settings:

1. Enable the Task Manager integration.
2. Select the project template that represents the 360 tour workflow.
3. Configure it to create a project for each product purchase or activation.
4. Choose Vendor or Reseller fulfillment as appropriate.
5. Publish the product and assign it only to a pilot account first.

Vendasta’s current project integration guide is [Create projects](https://support.vendasta.com/vendor-center/vendor-center-general/create-projects/), and its general product integration entry point is [Integrate your product](https://support.vendasta.com/vendor-center/vendor-center-general/integrate-your-product/).

The Task Manager project and the Studio tour library are intentionally separate records. Business Center owns the purchased project and launch context; Studio owns the account-scoped tour drafts and published media.

## 4. Migrate and verify

Tours created before SSO do not have an account owner. To expose all of those legacy tours to one approved CRM account during migration, set:

```dotenv
STUDIO_LEGACY_ACCOUNT_ID=the-approved-business-center-account-id
```

Leave it blank if old tours should remain visible only through the emergency access key.

Before broad release, verify:

- launching the product for account A signs in without a Studio password;
- account A can create, edit, publish, clone, and archive its tours;
- account B cannot list or retrieve account A’s draft;
- a published `/tour/{id}` link remains public;
- Google Street View connection status is separate for accounts A and B;
- the Vendasta navbar appears on every authenticated dashboard/editor/preview page;
- navbar logout leaves the Studio without draft access after its next session transfer;
- the dashboard renders inside the Business Center frame on desktop and mobile.
