# Infinite RSC prefetch loop for links whose href is a `redirects()` source

Minimal reproduction of an unbounded client-side prefetch loop in the App
Router segment cache. Once triggered, the router re-issues the same prefetch
request for a redirected URL several times per second, indefinitely —
**~200 requests/s on localhost** (~40/s against a real deployment). Every
request succeeds (`308 → 200`); the client just never accepts the response.

Reproduced on `next@16.2.11`, `16.3.0`, and `16.3.1-canary.15`
(canary includes #97128, which does not fix this case).

## Setup

The app has two dynamic catch-all routes and a redirect between them —
the classic "retired product → its category" SEO redirect:

- `app/(shop)/products/[...slug]` — product page (dynamic, `cookies()`)
- `app/(shop)/categories/[[...slug]]` — category page (dynamic, `cookies()`)
- `next.config.js` — `redirects()`: `/products/retired-N` → `/categories/wine/<x>` (308)

The category page renders:

1. links to 5 category paths (redirect targets),
2. **24 links to live products first** — their prefetches teach the client
   the `/products/[...slug]` route pattern (optimistic route discovery),
3. **12 links to redirected products, mounted 3 s later** (`LateTiles`,
   simulating below-the-fold tiles entering the viewport after scroll),
4. a `Ticker` client component re-rendering every 300 ms (simulating any
   live UI — store updates, timers, analytics — that keeps re-pinging
   prefetch tasks).

All four ingredients are load-bearing. In particular, without the ticker the
unsatisfied task just sits idle, and if the redirected links prefetch in the
same wave as the live ones (before the pattern is learned), the tree request
follows the redirect and the entry settles normally.

## Steps

```bash
npm install
npm run build
npm start          # port 3000
```

Open `http://localhost:3000/categories/wine`, scroll to the bottom
(the redirected tiles must enter the viewport **after** the live products
were prefetched), open DevTools → Network, filter `_rsc`.

Measured with a clean resource-timing window:

```js
performance.setResourceTimingBufferSize(10000);
performance.clearResourceTimings();
setTimeout(() => {
  const c = {};
  for (const x of performance.getEntriesByType('resource')) {
    if (!x.name.includes('_rsc=')) continue;
    const p = new URL(x.name).pathname;
    c[p] = (c[p] || 0) + 1;
  }
  console.table(c);
}, 10_000);
```

## Observed

10-second window, per version (this repro, M-series MacBook):

| next | requests / 10 s | per redirected link |
|---|---|---|
| 16.2.11 | 4 525 | ~1 130 |
| 16.3.0 | 7 820 | ~1 950 |
| 16.3.1-canary.15 | 2 925 | ~730 |

The loop never terminates. Against a production deployment behind a CDN the
same loop runs at the network round-trip rate (~40 req/s per page) until the
rate limiter starts returning 429s, which the client also retries.

## Mechanism (from instrumenting the live loop)

1. Prefetches of the live products teach the client the
   `/products/[...slug]` route pattern (optimistic route discovery).
2. When a redirected product link is pinged later, its route cache entry is
   **predicted from the pattern** instead of fetched — `canonicalUrl` points
   at `/products/retired-N` and the predicted tree describes a product page.
   The redirect is invisible to the prediction.
3. The segment/data prefetch (`Next-Router-State-Tree` + `Next-Router-Prefetch`
   headers) is issued against the predicted canonical URL, the browser
   follows the 308, and the response is a full flight render of the
   **category** page.
4. That response can never satisfy the predicted **product** tree, so the
   task's pending segments never fulfill. Every re-render re-pings the task,
   which re-issues the identical request — same URL, same `_rsc` hash —
   forever. Captured stacks show a single call site
   (`createFetch`, no replays: the `_rsc` param survives the redirect, so the
   anti-loop check inside `createFetch` passes; the loop is one level up).

## Real-world impact

Observed on a production e-commerce app (Next 16.3.0, App Router) where
category listings link to products whose slugs appear in `redirects()`:
2 270 requests within 57 s of opening one category page, sustained until
Cloud Armor rate limiting kicked in, at which point the 429s were retried
too. The pattern-learning precondition is the natural state of any listing
page that mixes live and redirected product links.
