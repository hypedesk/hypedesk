# Spike #6 — direct TikTok connector (tiktok-live-connector) as fallback

Throwaway code. Findings: [`docs/spikes.md`](../../docs/spikes.md#direct-tiktok-connector-6). Event shapes, fixtures and the normalizer live in `spikes/tikfinity/` (spike #4), which already used this connector.

```sh
bun install
cp .env.example .env              # optional: EULER_API_KEY (each user brings their own key)
bun src/soak.ts <uniqueId> 10     # stay connected 10 min to a public live, force one drop, report lag/volume/dupes
```
