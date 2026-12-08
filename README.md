# Daily Button

**One try a day. A number climbs. Cash out before it blows.**

Daily Button is a one-button daily game that runs inside a Reddit post (Devvit Web). Everyone in the subreddit plays the same day, gets exactly one try, and is ranked on the same board. A new try unlocks every day at 00:00 UTC.

Built for the Reddit Game of the Day Hackathon 2026.

## How to play

1. Tap **Arm**. A multiplier starts at 1.00x and climbs by 0.25x every second.
2. Tap **Cash out** whenever you like. Your score is `floor(100 x multiplier)`.
3. Somewhere ahead is a hidden bust time. If the multiplier reaches it before you cash out, you **bust** and score 0.
4. You get one try per day. Your score goes on today's board, ranked against everyone else.

## Game mechanics

| Rule | Detail |
| --- | --- |
| Multiplier | `1 + 0.25 x seconds`. 1.00x at 0 s, 5.00x at 16 s. |
| Score | `floor(100 x multiplier)` at the moment you cash out. A bust scores 0. |
| Hidden bust time | Different for every player and every day, drawn from an exponential distribution and clamped to between 1 s and 30 s. It is computed on the server and never sent to the client. |
| Day profile | Each day has a mood that sets the average bust time: **Calm** (14 s), **Windy** (10 s), **Stormy** (6.5 s). Everyone sees the same mood on the same day. |
| One try a day | Enforced on the server with an atomic Redis set-if-absent. Reloading or reopening the post cannot give a second try. |
| Leaving mid-run | If you close the post while armed, the run is settled by the server as a bust once the longest possible bust time has passed. |
| Ties | Equal scores are ranked by who finished first. |

### Fairness

- The server owns the clock. The client sends how long it believes the run lasted, and the server credits that time but never more than the real elapsed time, and never less than 1.5 s under it. Honest network lag is forgiven, cheating is capped at 1.5 s.
- The per-player bust time comes from an HMAC of the date and the user id with a secret stored in Redis. It cannot be predicted from the client.

### Streaks and flair

- **Day N in a row**: consecutive days you played, shown top right.
- **Win streak**: consecutive days with a cash-out of **2.0x or more**. Early taps do not count, so the streak cannot be farmed.
- **User flair**: a win sets your flair in the subreddit to `Survivor N`, where N is your win streak.
- **Dry spells**: the game counts consecutive days without a win and teases you about it.

### Reddit-native features

- Names, ranks and the "beat X% of players" stat come from the community's daily board (Redis sorted set).
- Live ticker over Devvit realtime: other players' results appear anonymously as they happen ("Someone cashed out at 5.87x").
- User flair rewards (`Survivor N`).
- A share card: a generated image of your result that you can send or post anywhere.

## Tech

- Devvit Web (`@devvit/web`), React 19, Vite, Hono, Redis, Realtime, Reddit API.
- `src/shared/game.ts`: pure game rules, shared by client and server, covered by unit tests (`npm run test:unit`).
- `src/server/routes/play.ts`: the game API (`state`, `arm`, `cashout`).
- `src/client/game.tsx`: the game screen. `src/client/splash.tsx`: the feed card.
- `src/client/voice.ts`: the game's teasing voice (result lines, rotating verbs).

## Run it

```bash
npm install
npm run test:unit   # game rules
npm run build
npx devvit playtest <your-test-subreddit>
```

## License

BSD-3-Clause, see `LICENSE`.
