# Brand and creative assets

The committed Avirasphere 360 Studio creative kit is designed for the repository overview, product dashboard, campaign handoff, and client rebranding. All assets live in `apps/studio/public/marketing/` so a fork can keep, replace, or host them without changing application source.

## Asset inventory

| Asset | Dimensions | Intended use |
| --- | ---: | --- |
| `avirasphere-github-cover-v2.png` | 2172 × 724 (3:1) | Ultrawide GitHub README cover and repository presentation |
| `avirasphere-workflow-creative.png` | 1672 × 941 (16:9) | Capture-to-publish workflow story |
| `avirasphere-360-studio-banner.png` | 1672 × 941 (16:9) | In-product dashboard marketing banner |
| `avirasphere-360-studio-hero.png` | 1672 × 941 (16:9) | Product campaign hero |
| `avirasphere-360-studio-social-square.png` | 1254 × 1254 (1:1) | Social and marketplace creative |
| `Avirasphere-360-Studio-Sales-Sheet.pdf` | PDF | Client-facing product overview |

## Where the assets are wired

- `README.md` uses the ultrawide cover, workflow creative, campaign hero, and square creative through repository-relative paths.
- `VITE_STUDIO_MARKETING_BANNER_URL` selects the dashboard banner.
- `VITE_STUDIO_SALES_SHEET_URL` selects the sales-sheet destination.
- Client forks can keep the same filenames or point the two environment variables at hosted assets.

Vite values are compiled into the Studio bundle. Rebuild the `studio` image after changing a `VITE_` value.

## Replacement checklist

1. Preserve the target aspect ratio so GitHub and dashboard containers do not crop the subject unexpectedly.
2. Keep critical content away from the outer 5% of the canvas.
3. Use text-free raster artwork when the same creative must work across multiple client brands.
4. Remove third-party marks, customer data, readable addresses, license plates, and private product UI before committing.
5. Confirm the client owns or is licensed to use every logo, font, photo, panorama, vehicle image, and PDF included in a transferred fork.
6. Render the README on GitHub and test the dashboard at desktop and mobile widths before handoff.

The supplied creative set is product-specific and intentionally contains no third-party branding. A receiving client should still complete its own brand and rights review before launch.
