# Dykes Motors · Studio and AI handoff

## Put a vehicle spin on one listing

Use the Dykes account in Studio. Create a vehicle spin for a test listing, check the image order, and publish its approved revision. In Share, copy the generated Embed code. Store its HTTPS viewer URL against that listing's stable inventory ID. Use the same field in both the desktop and mobile listing template. When the field is empty, keep the existing photo gallery. Keep a stock number or VIN match between the listing and the spin before publishing.

For the Next.js template, supply a validated Studio embed URL from the listing record as shown below. Restrict the field to the exact deployed Studio HTTPS origin and its published viewer route. If the site sets a frame-src policy, allow that same origin. For a CMS template use Studio's generated iframe in its HTML block.

```tsx
{studioEmbedUrl && (
  <iframe
    src={studioEmbedUrl}
    title={`360° view of ${listingTitle}`}
    loading="lazy"
    allowFullScreen
    style={{ width: "100%", aspectRatio: "16 / 9", border: 0 }}
  />
)}
```

Open the staging listing signed out on desktop and phone. Rotate the vehicle, enter fullscreen, and check that the photo gallery still works on a listing without a spin. Confirm the direct share link shows the same vehicle. To roll back, clear the listing’s embed field. A staging listing and a Dykes-published viewer URL are still needed for this check.

## Run Studio on the second server

The private source is https://github.com/contact142/avirasphere-media-platform. Follow the repository's docs/client-handoff.md for the deploy layout, the account-bound sign-in, storage, backup and launch checks. Use Dykes-owned deployment credentials and hostname. Run the repository checks with Node 24. The dealership can use a hosted viewer iframe without moving its website to the Studio server.

## Apply Question Rule to Casey’s AI

Copy RULE.md from the pinned Question Rule release below into the project instructions Casey’s AI actually loads, or reference it from that instruction file. Source https://github.com/contact142/question-rule/blob/830b5394b988f1f018cb25a61fece99724403243/RULE.md. Start a fresh session in the dealership repo. Give it one listing URL and its approved inventory identifier, then ask whether a spin is ready for publication. It should check the available evidence and identify any missing viewer or staging proof before claiming readiness.

