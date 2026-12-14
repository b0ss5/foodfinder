# checkmenu

Cornell dining halls and BRB eateries, ranked by the food you like.

Add foods you like, pick a day and meal, and choose whether to show dining halls, eateries (cafés that take BRBs), or both. Everything open is ranked:

1. **Exact.** Halls serving something with every word of a like: "smoked gouda mac n cheese" matches *Smoked Gouda Macaroni & Cheese*.
2. **Similar.** Halls serving the core food: plain *Mac & Cheese*, or any *Carrots* for "steamed baby carrots".
3. **Everything else**, dimmed.

A hall with more likes matched ranks higher (exact counts 10, similar counts 3). Tap a hall to see its full menu.

## Run it

Needs Node 20+. There are no dependencies.

```bash
npm start            # http://localhost:3000
npm test
```

To work offline from a saved copy of the menus, run:

```bash
FIXTURE=path/to/eateries.json npm start
```

| env | default | |
|---|---|---|
| `PORT` | `3000` | |
| `CACHE_MINUTES` | `20` | how long to reuse fetched menus |
| `UPSTREAM_URL` | Cornell's `eateries.json` | |
| `FIXTURE` | — | serve a saved JSON file instead of fetching |

## How it fits together

- `server.js` serves `public/` and `GET /api/menus`. It fetches Cornell's menus, trims them down (about 450 KB becomes about 20 KB gzipped) and caches them. The last good copy is saved to `data/menus.json`, so the site keeps working when Cornell's API is down.
- `lib/normalize.js` converts Cornell's feed into places, meals and stations. Dining halls ("Dining Room") use their posted daily menus. Eateries are everything else that takes BRBs ("Meal Plan - Debit"). They have no daily menu, so they use their fixed item list and count for whichever meals their open hours overlap.
- `public/js/match.js` decides whether a like matches a dish exactly, is similar, or doesn't match. It handles spelling variants (mac n cheese / macaroni & cheese), plurals and two-word foods.
- `public/js/rank.js` scores and orders the halls.
- `public/js/app.js` runs the page. Likes are saved in the browser for now.

The menu data comes from `https://admin-now.dining.cornell.edu/api/1.0/dining/eateries.json`. The old `now.dining.cornell.edu/api/...` address now returns the website instead of data.
