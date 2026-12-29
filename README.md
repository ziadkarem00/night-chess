# Night Chess

A mobile-first shared chess room for a small friend group, built with Next.js App Router, TypeScript, React and Tailwind CSS. Two players compete in standard chess while others can spectate and rotate into later matches. 

## Local development

```bash
npm install
npm run dev
```

Open `http://localhost:3000` in multiple browser tabs. For production builds use `npm run build` followed by `npm start`.

## Architecture

- `src/lib/chessEngine.ts`: chess rules, legal move generation, position tracking and move notation.
- `src/lib/roomStore.ts`: shared room state, seat claims, clock, game actions and persistence.
- `src/app/api/room/route.ts`: JSON GET/POST room API; the client polls every 450 ms rather than using WebSockets.
- `src/components/NightChessApp.tsx`: lobby, chessboard, spectator and match interaction.

## Optional Redis persistence

Set `KV_REST_API_URL` / `KV_REST_API_TOKEN` or `UPSTASH_REDIS_REST_URL` / `UPSTASH_REDIS_REST_TOKEN` on the server for shared state across instances. Without both values, state falls back to a single process's memory and can disappear on restart. Do not commit credentials.

## Scope and limitations

This is a single shared-room prototype, not a public matchmaking service. Seat controls and client IDs are not authenticated identities. The API has no user-account authentication; Redis persistence alone does not provide access controls or atomic concurrent updates. Use trusted participants or add real authentication and concurrency handling before making it a public service. Existing personal artwork is retained without introducing new imagery.
