# Elevator Rush

A lift dispatching game for Android and iOS. People turn up on every floor of an office
tower with a tag showing where they're going. Tap a lift, tap a floor, and it goes there:
it picks everyone up, then drops each rider at their floor. Keep three in four riders happy
through the morning, lunch and evening rushes to open the next, taller tower. Coins buy
faster doors, a fourth shaft and an express lift.

Free, with ads from Google AdMob: a banner on menu screens only (never during a rush), an
optional video to double a rush's coins, and an occasional full-screen ad between rushes
(never in the first three, at most every third).

Built with [Tauri 2](https://tauri.app): a Rust core shared by Android and iOS, and an
HTML/TypeScript interface drawn on canvas.

## Layout

| Path | What |
| --- | --- |
| `crates/elevatorrush-core` | Towers, rushes (who arrives where, going where), lift settings, scoring, coins, upgrades (with tests) |
| `src-tauri` | One `core` command into the Rust rules, and the progress file |
| `src/screens.ts` | Title, the rush, results, towers and upgrades |
| `src/kit` | Shared game kit: ads (banner, rewarded, interstitial pacing), sound, screens, loop |
| `plugins/mobilekit` | Native side (Kotlin/Swift): AdMob, safe-area insets, system bars, rating prompt |
| `scripts/smoke` | Emulator smoke test and store screenshot run |

## Build

```sh
npm ci
cargo test --manifest-path crates/elevatorrush-core/Cargo.toml
npm run tauri android build -- --debug --apk --target aarch64
```

## Privacy

See [PRIVACY.md](PRIVACY.md). No account, no permissions; progress stays on the phone.
