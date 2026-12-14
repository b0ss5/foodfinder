# checkmenu

Cornell dining halls and BRB eateries, ranked by the food you like.

Pick a day and meal and whether to show dining halls, eateries (cafés that take BRBs), or both. Everything open is listed, sorted one of two ways.

**Likes** (from the profile button):

1. **Exact.** Places serving something with every word of a like: "smoked gouda mac n cheese" matches *Smoked Gouda Macaroni & Cheese*.
2. **Similar.** Places serving the core food: plain *Mac & Cheese*, or any *Carrots* for "steamed baby carrots".
3. **Everything else**, on one line each.

Favorited dishes count as likes.

**Ratings:** places serving the best-rated dishes this meal come first. Everyone's food ratings are summed per dish (favorite +2, good +1, bad −1).

Tap a place to see its full menu. Tap the review icon next to its name to:

- give it stars, and choose whether those are public
- write a personal review (private, never shown to anyone)
- rate the foods on its menu as bad, good or favorite

## Accounts

The first time someone saves anything, the server quietly creates an anonymous account tied to that browser by a cookie. **Create account** in the profile sets a username and password on that same account, so nothing is lost. **Sign in** on another device switches to the account and merges in anything done anonymously there.

What other people can see:

- **Star ratings:** only if "Public" is on. Shown as the average next to each place.
- **Food ratings:** only as anonymous per-dish totals, used for the Ratings sort.
- **Personal reviews:** never.

Passwords are hashed with scrypt. Sessions are random tokens, stored hashed, in an HttpOnly SameSite=Lax cookie. Writes require a JSON body, which blocks cross-site form posts.

## Run it

Needs Node 22.13+. It uses the built-in `node:sqlite`, so there are no dependencies.

```bash
npm start            # http://localhost:3000
npm run dev          # restarts on changes
npm test
```

To work offline from a saved copy of the menus, run:

```bash
FIXTURE=path/to/eateries.json npm start
```

| env | default | |
|---|---|---|
| `PORT` | `3000` | |
| `DATA_DIR` | `./data` | SQLite database and last good menu copy |
| `CACHE_MINUTES` | `20` | how long to reuse fetched menus |
| `COOKIE_SECURE` | off | `1` to always mark the cookie Secure (it is set automatically behind an HTTPS proxy that sends `X-Forwarded-Proto`) |
| `TRUST_PROXY` | off | `1` to read the client IP from `X-Forwarded-For` (for sign-in rate limiting) |
| `UPSTREAM_URL` | Cornell's `eateries.json` | |
| `FIXTURE` | — | serve a saved JSON file instead of fetching |

Back up `DATA_DIR`. It holds every account.

## How it fits together

- `server.js` reads the settings and starts the server.
- `lib/app.js` handles the routes: the page, `/api/menus`, `/api/me`, `/api/community`, reviews, ratings, sign-up, sign-in and sign-out.
- `lib/db.js` has the SQLite tables for users, sessions, reviews and ratings.
- `lib/auth.js` does password hashing and session tokens.
- `lib/menus.js` fetches Cornell's menus, trims them down (about 450 KB becomes about 20 KB gzipped) and caches them. The last good copy is kept on disk, so the site keeps working when Cornell's API is down.
- `lib/normalize.js` converts Cornell's feed into places, meals and stations. Dining halls ("Dining Room") use their posted daily menus. Eateries are everything else that takes BRBs ("Meal Plan - Debit"). They have no daily menu, so they use their fixed item list and count for whichever meals their open hours overlap.
- `public/js/match.js` decides whether a like matches a dish exactly, is similar, or doesn't match.
- `public/js/rank.js` handles both sort orders.
- `public/js/app.js` runs the board.
- `public/js/profile.js` and `public/js/review.js` run the two popups.

The menu data comes from `https://admin-now.dining.cornell.edu/api/1.0/dining/eateries.json`. The old `now.dining.cornell.edu/api/...` address now returns the website instead of data.
