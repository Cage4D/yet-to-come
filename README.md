# Yet to Come

Developers can see what will break in their project next Christmas, so they can fix it today.

**It's a personal agent that lives on a [Sprite](https://fly.io/sprites).** It checks my side projects, finds what will break by next Christmas, and writes a fix for me to read. Anyone can also call it on a sample project, or paste a link to a public GitHub project, and watch.

**Try it:** https://ytc-home-caehq.sprites.app (no account needed)

![The same test on two dates: it passes today and fails on 25 December 2027](docs/images/two-dates.png)

*A real run of our sample project, humbug-coupons.*

Some code is fine today and fails on a date. A certificate runs out, an offer ends, a cookie expires. Nobody touched the code, so nobody is looking.

Yet to Come moves the clock and runs your tests, so you see the failure now. Three ghosts visit, as in *A Christmas Carol*:

| Ghost | Runs | On |
|---|---|---|
| Past | Your last release | Today |
| Present | Today's code | Today |
| Yet to Come | Today's code | 25 December 2027 |

A finding counts only if the test passes today, fails on the later date, and fails again when repeated. You then get the first day it breaks and the line to look at.

## Try it in three clicks

1. Press **Try it live**. The project is already picked.
2. Press **Call the ghosts** and watch. A visit to the sample took about 8 seconds when we timed it.
3. Press **Wake up on Christmas morning** to see [the pull request that fixes it](https://github.com/Cage4D/humbug-coupons/pull/1).

The featured project, [humbug-coupons](https://github.com/Cage4D/humbug-coupons), is a small sample we made for the demo and is always labelled Sample. We chose its end date. The tests, the failure and the fix are real.

## This happens to real projects

- **OpenSSL:** in May 2021, someone moved the date forward and [warned that its tests would fail after 1 June 2022](https://github.com/openssl/openssl/issues/15179). They did, and one person lost a whole day to it.
- **Go:** on 27 December 2024, a Debian developer [built it with the year set to 2028, and it failed](https://bugs.debian.org/cgi-bin/bugreport.cgi?bug=1091497). Five days later, [Go's own tests began failing](https://github.com/golang/go/issues/71077).
- **Cardano Wallet:** expired test certificates broke its tests in [April 2025](https://github.com/cardano-foundation/cardano-wallet/issues/5070) and again in [April 2026](https://github.com/cardano-foundation/cardano-wallet/issues/5240).

Debian and openSUSE developers already test with a later date, so the method isn't ours. We make it something one person can use on their own projects. Our sources and what we checked are in [docs/evidence.md](docs/evidence.md).

## Why not just search the code for dates?

- **Some dates can't be read.** One of the OpenSSL certificates expired on 1 June 2022, but "2022" appears nowhere in the file, because the date is encoded.
- **Some dates aren't written down.** "Valid for 365 days" becomes a date only when the code runs.
- **Most dates are harmless.** A search lists them all. Running the tests shows which ones break something, and on which day.

Moving the clock has a limit too: it finds only what your tests cover.

## What we've found so far

All of this was run on Sprites on 28 December 2026.

| Project | Tests passing today | Failing later |
|---|---|---|
| humbug-coupons (Sample) | 6 | 2, from 30 June 2027 |
| Countersign | 76 | None |
| Paper Trail | 83 | None |
| Keel | 45 | None |
| Proofmark | 168 | None |

The last four are Cage4D's own projects. Countersign's agent tests are left out, because they need a database and a local blockchain.

We also ran three open-source projects that looked likely to have a date in them, so this says nothing about how common the problem is. They aren't partners or users.

- [tough-cookie](https://github.com/salesforce/tough-cookie), at commit `a74b218`: 1,065 tests pass today, and 2 fail from April 2027. Someone had [already reported it](https://github.com/salesforce/tough-cookie/issues/699).
- Two others each have one test that fails in 2027. We won't name them until their maintainers know.

## How it uses Sprites

```mermaid
flowchart LR
  V[Visitor] --> H[Home<br/>site, worker, database]
  H -->|copies a checkpoint| G[Ghost<br/>one per visit, no internet]
  T[Template<br/>projects already installed] -.-> G
  G -->|results| H
  H -->|GitHub connector| P[Pull request]
```

- **A fresh copy for each visit.** Home forks a checkpoint of Template, runs the visit there and deletes the copy.
- **No internet.** Network access is blocked before any tests run, so a failed download can't look like a broken test.
- **Project code never runs on Home.** The machines that run it hold no key, login or connector.
- **A pasted project gets a clean machine of its own.** It installs with only GitHub and npm reachable and install scripts off. The network is blocked before its tests run.
- **GitHub without a key.** The agent opens pull requests through the Sprites GitHub connector, so no GitHub token is stored on any of the machines.

### The agent

For Cage4D's own projects, one nightly command looks for new commits, calls the ghosts and remembers what it found. For a new failure:

1. Claude Code drafts the smallest fix. It can read and edit one copy of the code, with no shell. Changes to tests, lockfiles or workflows are refused.
2. A fresh Ghost runs all the tests on both dates. The broken test also runs on the day it broke and every 30 days for a year after that.
3. It waits for a person to read the fix. Only then does it open the pull request.

A visitor's visit never calls an AI model. The [Ledger](https://ytc-home-caehq.sprites.app/ledger) shows what the agent did.

## Run it on your computer

You need Node 24 or later, pnpm, Git and Linux.

```bash
pnpm install
pnpm dev
```

Then open http://localhost:3000. Visits run the sample project on your own computer, not on a Sprite. If `faketime` isn't installed, a small stand-in moves the date for Node.

```bash
pnpm test
pnpm typecheck
```

| Folder | Holds |
|---|---|
| `src/app`, `src/components`, `src/story` | The site and its API |
| `src/worker` | The queue, visits, Sprites and the nightly run |
| `src/ghost` | What runs on a Ghost |
| `src/core` | Reading results, comparing them, finding the day and the line |
| `src/fix` | Drafting, checking and opening fixes |

## What it can't do yet

- Visits work for Node projects only. A pasted project must be public, use Vitest, Jest or node:test, and have an npm or pnpm lockfile if it installs anything. It gets 3 minutes, and each visitor gets 2 a day.
- Python results can be read, but Python projects can't be installed yet.
- Go programs ignored the moved clock when we tried them.
- Tests that need a database or another service are left out.
- If a test runner clears its environment, the moved clock can be lost, and a project could look safe when it isn't.
- The nightly run completed its first night on its own schedule on 30 December 2026. It hasn't yet fixed a new failure during one.

## Credits

Built by Cage4D for [Hack-mas 2026](https://fly.io/hackmas/). Art, fonts and the clock model are credited in [CREDITS.md](CREDITS.md).
