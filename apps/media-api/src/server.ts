import { readFileSync } from "node:fs";
import { createMediaServer } from "./app.js";

const port = Number(process.env.PORT ?? "8080");
const dataDir = process.env.MEDIA_DATA_DIR ?? "/data";
const uploadKey = process.env.MEDIA_UPLOAD_KEY ?? "";
const publicOrigin = process.env.PUBLIC_ORIGIN ?? "http://127.0.0.1:8080";
const googleClientId = process.env.GOOGLE_CLIENT_ID ?? "";
const googleClientSecret = process.env.GOOGLE_CLIENT_SECRET ?? "";
const googleMapsApiKey = process.env.GOOGLE_MAPS_API_KEY ?? "";
const googleRedirectUri = process.env.GOOGLE_REDIRECT_URI ?? "";
const leadWebhookUrl = process.env.LEAD_WEBHOOK_URL?.trim() ?? "";
const leadWebhookSecret = process.env.LEAD_WEBHOOK_SECRET ?? "";
const oidcIssuer = process.env.STUDIO_OIDC_ISSUER?.trim() ?? "";
const oidcClientId = process.env.STUDIO_OIDC_CLIENT_ID?.trim() ?? "";
const oidcClientSecret = process.env.STUDIO_OIDC_CLIENT_SECRET?.trim() ?? "";
const sessionSecret = process.env.STUDIO_SESSION_SECRET ?? "";
const oidcProductAppId = process.env.STUDIO_VENDOR_APP_ID?.trim() ?? "";
const oidcAccountClaim = process.env.STUDIO_OIDC_ACCOUNT_CLAIM?.trim() ?? "";
const oidcAuthorizationAccountParameter = process.env.STUDIO_OIDC_AUTH_ACCOUNT_PARAMETER?.trim() ?? "";
const oidcAccessCheckUrlTemplate = process.env.STUDIO_OIDC_ACCESS_CHECK_URL_TEMPLATE?.trim() ?? "";
const marketplacePrivateKeyPath = process.env.STUDIO_MARKETPLACE_PRIVATE_KEY_PATH?.trim() ?? "";
const marketplaceTokenUrl = process.env.STUDIO_MARKETPLACE_TOKEN_URL?.trim() || "https://developers.vendasta.com/api/v1/oauth/token";
const oidcNameClaim = process.env.STUDIO_OIDC_NAME_CLAIM?.trim() || "name";
const oidcEmailClaim = process.env.STUDIO_OIDC_EMAIL_CLAIM?.trim() || "email";
const oidcScopes = process.env.STUDIO_OIDC_SCOPES?.trim() || "openid profile";
const oidcRedirectUri = process.env.STUDIO_OIDC_REDIRECT_URI?.trim() ?? "";
const legacyAccountId = process.env.STUDIO_LEGACY_ACCOUNT_ID?.trim() ?? "";
let marketplacePrivateKey = "";
if (marketplacePrivateKeyPath) {
  try {
    marketplacePrivateKey = readFileSync(marketplacePrivateKeyPath, "utf8");
  } catch {
    throw new Error("STUDIO_MARKETPLACE_PRIVATE_KEY_PATH could not be read");
  }
}
const oidcRequested = Boolean(
  oidcIssuer
  || oidcClientId
  || sessionSecret
  || oidcProductAppId
  || oidcAccountClaim
  || oidcAuthorizationAccountParameter
  || oidcAccessCheckUrlTemplate
  || marketplacePrivateKeyPath
);

if (
  oidcRequested
  && (
    !oidcIssuer
    || !oidcClientId
    || sessionSecret.length < 32
    || (!oidcAccountClaim && !oidcAccessCheckUrlTemplate)
    || (oidcAccessCheckUrlTemplate && (!oidcProductAppId || !marketplacePrivateKey))
  )
) {
  throw new Error("Studio OIDC requires the issuer, client ID, a 32+ character session secret, and either an account claim or the Vendasta access-check URL with app ID and Marketplace private key");
}

const server = createMediaServer({
  dataDir,
  uploadKey,
  publicOrigin,
  googleClientId,
  googleClientSecret,
  googleMapsApiKey,
  googleRedirectUri,
  ...(leadWebhookUrl ? { leadWebhookUrl } : {}),
  ...(leadWebhookSecret ? { leadWebhookSecret } : {}),
  ...(legacyAccountId ? { legacyAccountId } : {}),
  ...(oidcRequested ? {
    oidc: {
      issuer: oidcIssuer,
      clientId: oidcClientId,
      ...(oidcClientSecret ? { clientSecret: oidcClientSecret } : {}),
      sessionSecret,
      ...(oidcProductAppId ? { productAppId: oidcProductAppId } : {}),
      ...(oidcAccountClaim ? { accountClaim: oidcAccountClaim } : {}),
      ...(oidcAuthorizationAccountParameter ? { authorizationAccountParameter: oidcAuthorizationAccountParameter } : {}),
      ...(oidcAccessCheckUrlTemplate ? { accessCheckUrlTemplate: oidcAccessCheckUrlTemplate } : {}),
      ...(marketplacePrivateKey ? { marketplacePrivateKey, marketplaceTokenUrl } : {}),
      nameClaim: oidcNameClaim,
      emailClaim: oidcEmailClaim,
      scopes: oidcScopes,
      ...(oidcRedirectUri ? { redirectUri: oidcRedirectUri } : {}),
    },
  } : {}),
});
server.listen(port, "0.0.0.0", () => {
  console.log(`Avirasphere media API listening on port ${port}`);
});

const shutdown = () => server.close(() => process.exit(0));
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
