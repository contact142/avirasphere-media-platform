import { createMediaServer } from "./app.js";

const port = Number(process.env.PORT ?? "8080");
const dataDir = process.env.MEDIA_DATA_DIR ?? "/data";
const uploadKey = process.env.MEDIA_UPLOAD_KEY ?? "";
const publicOrigin = process.env.PUBLIC_ORIGIN ?? "http://127.0.0.1:8080";
const googleClientId = process.env.GOOGLE_CLIENT_ID ?? "";
const googleClientSecret = process.env.GOOGLE_CLIENT_SECRET ?? "";
const googleMapsApiKey = process.env.GOOGLE_MAPS_API_KEY ?? "";
const googleRedirectUri = process.env.GOOGLE_REDIRECT_URI ?? "";

const server = createMediaServer({ dataDir, uploadKey, publicOrigin, googleClientId, googleClientSecret, googleMapsApiKey, googleRedirectUri });
server.listen(port, "0.0.0.0", () => {
  console.log(`Avirasphere media API listening on port ${port}`);
});

const shutdown = () => server.close(() => process.exit(0));
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
