# Shared MiniGames kit — Architecture

Reusable lobby / invite / PeerJS chrome so each game HTML stays **theme + rules + board**.  
Files: `boot.css` · `shell.css` · `kit.js`

---

## Overview

> “The kit is a **multiplayer shell library** for static sites: room codes, invite URLs, QR, warm-up against CDN cold starts, PeerJS ICE helpers, and consistent leave/join UX. Games plug in callbacks (`onCreate`, `onStart`, …) and keep their own authoritative rules. It’s separation of concerns — **transport & lobby ≠ game logic**.”

---

## What this kit solves

| Pain | Approach |
| --- | --- |
| Every game reimplements lobby | Shared DOM IDs + `MG.bindHome` |
| Netlify cold start feels broken | `boot.css` + warmup overlay (“don’t tap again”) |
| PeerJS CDN slow | `waitForPeer` |
| NAT / same-ISP fails | `wifiHint`, optional TURN via `peerOptions` |
| Invite links hide Create forever | `stripRoomFromUrl` + `clearInviteHome` on Leave |
| Link/QR still shows Create / Solo | `setInviteHome(room)` — **kit `init` does this automatically** |
| Room ID collisions across games | **Per-game Peer prefix** (`unohost-`, `dobblehost-`, …) |

---

## Architecture

```
index.html (hub)
    │
    ├─ Dobble.html / Uno.html / flipside.html / Cubestacc.html
    ├─ docs/          (architecture notes)
    ├─ assets/icons/  (SVGs)
    ├─ assets/images/ (reference art)
    └─ shared/        (boot.css, shell.css, kit.js)
         │
         └─ each game owns: Peer prefix, rules engine, board UI
```

**Dependency direction:** games depend on kit; kit never imports a game. New title = copy skeleton + unique prefix + rules.

---

## API surface (what to memorize)

| Helper | Role |
| --- | --- |
| `MG.init({ nameKey, hubHref, maxPlayers })` | Local name persistence, caps |
| `MG.bindHome({ onCreate, onJoin, onSolo, onStart, … })` | Wire stable button IDs |
| `MG.randomCode()` | Font-safe 4-char alphabet |
| `MG.inviteUrl(room)` | `?room=` for QR / copy |
| `MG.peerOptions(extraIce)` | STUN (+ optional TURN) |
| `MG.showWarmup` / `hideWarmup` | Cold-start UX |
| `MG.waitForPeer` | CDN ready gate |
| `MG.renderPlayerList` | Lobby roster |
| `MG.wifiHint` / `stripRoomFromUrl` | NAT copy + invite cleanup |
| `MG.setInviteHome(code)` / `MG.clearInviteHome()` | Hide Create/Solo on link·QR join; restore home |
| `MG.setHomeMode("choose" \| "solo" \| "multi")` | Home step 1 = Solo play / Multiplayer chooser; step 2 shows only that mode's controls |

---

## Home flow: Solo play / Multiplayer

Every game's home screen opens on a two-button chooser (**Solo play** · **Multiplayer**) that `MG.init` injects into `#screen-home .panel`. Picking one shows step 2 with a **← Back** link.

- Tag home controls with `data-mode="solo"` (bot count, level, Practice solo) or `data-mode="multi"` (Create, join code, Join, join status, Wi‑Fi tip, room hint).
- Untagged controls (name, edition / deck theme, how-to, errors) show in both modes.
- Invite links / QR (`?room=ABCD`) skip the chooser and open Multiplayer directly; *Leave this invite* returns to the chooser.
- Optional labels: `MG.init({ modes: { soloTitle, soloSub, multiTitle, multiSub } })`.
- A game with no `data-mode` tags keeps its old single-page home.

## Design patterns

1. **Facade** — `MiniGames` hides PeerJS boilerplate  
2. **Template method** — bindHome expects game callbacks  
3. **Convention over configuration** — fixed element IDs  
4. **Prefix multiplexing** — one public PeerServer, many apps  

---

## Design notes

- **Adding a game quickly:** kit skeleton + unique Peer prefix + rules/board.  
- **No npm monorepo:** static hosting, zero build step, easy to read as source.  
- **Cold start:** boot splash + warmup so users don’t double-tap Create while PeerJS loads.

## Summary

> The shared kit is the multiplayer shell for this collection; each game is a rules and board plugin.
## First-game coach

`MiniGames.init({ coach: [{ el: "#hand", text: "…" }, …] })` shows a one-line bubble with a pulsing ring around `el` the first time the player reaches the game screen. It advances on **Next / Got it** or when the player taps the highlighted element, and it never shows again (`<prefix>coached`). A step can name another phase, e.g. `{ phase: "loadout", el: … }` in Bullet.

## CrazyGames build

`scripts/build-crazygames.sh [Game …]` writes `dist/crazygames/<Game>.zip`: the game as `index.html`, `shared/`, only the `assets/` folders it uses, and the CrazyGames SDK v3 `<script>` in `<head>`. The kit's CrazyGames code only runs when that SDK is on the page, so the Netlify and itch builds are unchanged.

What the kit does on CrazyGames:

| Requirement | How |
| --- | --- |
| Full gameplay in ≤ 1 click | On a first visit it starts a solo game straight away. The coach bubble explains the first move |
| Data Module (progress save) | The game's own settings (`<prefix>*` localStorage keys and `minigames-zoom`, not seat tokens or session keys) are mirrored into one `SDK.data` item, `mg-save`, and restored on load |
| Username | The CrazyGames username fills the name box (and updates on login). Guests get `PlayerNNN`, so no typing is needed |
| Mute | `settings.muteAudio` suspends every `AudioContext` and media element, blocks `resume()`, and overrides the in-game 🔊 button |
| Chat | `settings.disableChat` sets `body.chat-off`, hides the mic buttons, stops the mic and rejects voice calls (`MiniGames.onChatChange`, `MiniGames.chatDisabled()`) |
| Gameplay events | `gameplayStart/Stop` follow `body[data-phase]`; `loadingStart/Stop` wrap boot |
| Rooms and invites | `updateRoom` (joinable only in the lobby), `leftRoom` on home, QR and Copy link use `SDK.game.inviteLink`. Invite params and the join-room listener reuse the `?room=` auto-join |
| Instant multiplayer | `isInstantMultiplayer` → straight into a new private room |
| No hub links | `.all-games` links are hidden |

Test a zip locally: unzip it, serve the folder over http, and open `index.html?useLocalSdk=true`.
