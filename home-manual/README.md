# Our Home Manual

A simple shared app for two people living together. Both phones see the same lists.
Big buttons, plain words, nothing clever on screen.

| Tab | What it does |
| --- | --- |
| **Today** | Late promises, things to use up, money left until payday, pinned notes |
| **Shopping** | Shared list. Warns you if we already have it at home before you buy it again |
| **At Home** | What is in the fridge, freezer and cupboard. "Bought it" on the shopping list moves things here |
| **Promises** | Anything either of us said we would do, with a date. Late ones turn red |
| **Money** | Pay minus bills, loans and savings = spending money. Shows how much per day until payday, plus a moving-abroad fund |
| **Recipes** | Shows which ingredients we have. "Shop for this" adds the missing ones to the list |
| **Notes** | Health and care info, game and Lego guides, and "how we handle things" agreements. Pin one to show it on Today |

## Run it on your computer

Needs Node.js 18 or newer. No packages to install.

```bash
cd home-manual
APP_PASSCODE=pick-a-secret npm start
```

Open http://localhost:3000, type your first name and the passcode.

## Put it online (so both phones can use it)

Any host that runs Node.js **and keeps files on a persistent disk** works
(for example Render with a disk, Railway with a volume, Fly.io with a volume, or a small VPS).

1. Point the host at this repo, with `home-manual` as the root folder.
2. Start command: `npm start`
3. Set these settings (environment variables):
   - `APP_PASSCODE` - the shared secret you both type once. **Required.**
   - `DATA_FILE` - a path on the persistent disk, e.g. `/data/home.json`. Without a persistent disk, everything is wiped when the host restarts.
   - `PORT` - most hosts set this for you.
4. On each phone, open the link and choose "Add to Home Screen". It then opens like a normal app.

## Backups

Everything lives in one file (`DATA_FILE`, default `home-manual/data/home.json`). Copy it somewhere now and then.
