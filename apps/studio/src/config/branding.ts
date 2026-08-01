function configured(value: string | undefined, fallback: string): string {
  return value?.trim() || fallback;
}

const brandName = configured(import.meta.env.VITE_STUDIO_BRAND_NAME, "Avirasphere");
const productName = configured(import.meta.env.VITE_STUDIO_PRODUCT_NAME, "360 Studio");

export const studioBrand = Object.freeze({
  brandName,
  wordmark: brandName.toLocaleUpperCase(),
  productName,
  fullName: `${brandName} ${productName}`,
  logoUrl: import.meta.env.VITE_STUDIO_LOGO_URL?.trim() || "",
  commandCenterUrl: configured(import.meta.env.VITE_STUDIO_COMMAND_CENTER_URL, "https://crm.avirasphere.com"),
  marketingBannerUrl: configured(import.meta.env.VITE_STUDIO_MARKETING_BANNER_URL, "/marketing/avirasphere-360-studio-banner.png"),
  salesSheetUrl: configured(import.meta.env.VITE_STUDIO_SALES_SHEET_URL, "/marketing/Avirasphere-360-Studio-Sales-Sheet.pdf"),
});

export function brandInitials(): string {
  return studioBrand.brandName.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]?.toUpperCase()).join("") || "ST";
}
