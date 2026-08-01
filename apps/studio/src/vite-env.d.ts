/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_SHADOW_API_ENABLED?: string;
  readonly VITE_SHADOW_API_BASE_URL?: string;
  readonly VITE_STUDIO_BRAND_NAME?: string;
  readonly VITE_STUDIO_PRODUCT_NAME?: string;
  readonly VITE_STUDIO_LOGO_URL?: string;
  readonly VITE_STUDIO_COMMAND_CENTER_URL?: string;
  readonly VITE_STUDIO_MARKETING_BANNER_URL?: string;
  readonly VITE_STUDIO_SALES_SHEET_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
