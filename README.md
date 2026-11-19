# Night Chess — Private 4-Player Real-Time Chess

Mobile-first real-time multiplayer Chess in Black Night Mode built for **Saif**, **Walid**, **Mohamed Essam**, and **Ziad** using Next.js (App Router), TypeScript, and Tailwind CSS.

## Local Development

```bash
npm install
npm run dev
```

Open `http://localhost:3000` across multiple browser tabs or devices on the same network.

## Deploying to Vercel

1. Push this directory to a GitHub repository and import it into Vercel (or run `npx vercel`).
2. For multi-region/serverless production state persistence across Vercel Lambda instances, attach **Vercel KV / Upstash Redis** (automatically injects `KV_REST_API_URL` and `KV_REST_API_TOKEN` or `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN`). Without KV configured, the app automatically falls back to an in-memory room store for local development and single-instance previews.
