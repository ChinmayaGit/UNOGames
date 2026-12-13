# Uno — Architecture & Algorithms

Real-time multiplayer [Uno](https://en.wikipedia.org/wiki/Uno_(card_game)) in one HTML file (`Uno.html`).  
**Play:** [Uno.html](../Uno.html) · PeerJS online + bots · voice · shared kit in [`shared/`](../shared/README.md)

Sister game: [Flipside](Flipside.md) ([`flipside.html`](../flipside.html)) — same networking, double-sided deck.

Technical notes on the **authoritative turn engine**, **draw-stack state machine**, and **WebRTC resilience**.

---

## Overview

> “Uno is a **host-authoritative** card engine over WebRTC with no backend. The interesting bits aren’t matching color — they’re a **draw-stack state machine** (+2/+4 with asymmetric stacking rules), **hidden UNO catch windows**, **optimistic UI with host confirm**, and production-hardened **reconnect / NAT / away-turn** handling so a phone lock doesn’t kill the table.”

---

## Challenges I faced

| Constraint | Why it was hard |
| --- | --- |
| Classic 108-card rules + house stacking | Many edge cases (wild +4 legality, +2 on +4 ban) |
| Private hands | Projection per seat |
| Phone backgrounding | WebRTC drops ≠ leave |
| Same-ISP CGNAT | Join fails until mobile data / TURN |
| Slow links | Compact state, backoff, RTT-aware grace |

---

## System architecture

```
┌─────────────────────────────────────────────────────┐
│  Uno.html + shared/kit.js (+ optional Metered TURN) │
└───────────────────────┬─────────────────────────────┘
                        │ PeerJS  unohost-CODE
           ┌────────────┴────────────┐
           │ Host                    │ Guests
           │ full deck + all hands   │ actions: play / draw / uno / caught
           │ canPlayCard / apply     │ optimistic paint → host nack/fix
           │ playerView(id)          │ seat token rejoin
           │ mic mesh (optional)     │
           └─────────────────────────┘
```

**Room isolation:** Peer ID `unohost-ABCD` (alphabet without `I/O/0/1`). Prefix avoids collisions with `dobblehost-` / `cubestacchost-`. `unavailable-id` → new code.

---

## Domain model

```
game = {
  deck, discard[],
  players[].hand,
  currentColor, direction (±1),
  turn index,
  pendingDraw, pendingKind,   // + stack
  catchTarget / catchUntil,   // hidden UNO window
  …
}
```

**Deck (108):** 4 colors × (1×0, 2×1–9, 2×Skip/Reverse/+2) + 4 Wild + 4 Wild +4.  
Draw empty → reshuffle discard under the top card.

---

## Core algorithms

### 1. Legality — `canPlayCard`

Match **color** or **value**, or Wild. Extra rules:

| Card | Constraint |
| --- | --- |
| Wild +4 (normal) | Only if hand has **no** card of `currentColor` |
| Wild +4 (on stack) | May stack on +2/+4 even if you hold the color |
| +2 on stack | Allowed on +2; **forbidden** on +4 |

**Rationale:** “Legality is a pure function of `(card, top, color, stackKind, hand)` — easy to unit-test and to run only on the host.”

### 2. Draw-stack state machine

```
idle ──play +2/+4──► pending(N, kind)
                        │
          ┌─────────────┼─────────────┐
          ▼             ▼             ▼
   has legal +     no legal +     choose UI
   → prompt        → auto draw N   Use+ / Take N
                   skip turn
```

Stacking matrix (house rules):

| On \ Play | +2 | +4 |
| --- | --- | --- |
| +2 | ✅ add 2 | ✅ add 4, kind→+4 |
| +4 | ❌ | ✅ add 4 |

**Rationale:** “Effects aren’t fire-and-forget; they’re a small FSM with prompts only when the next seat *could* stack — avoids pointless modals.”

### 3. Turn advance

`direction ∈ {+1,-1}`; Skip adds extra step; 2-player Reverse ≡ Skip. After resolving pending draws, turn lands on the next *connected* seat.

### 4. UNO / Caught (hidden window)

1. At 2 cards, player should tap **UNO!** before going to 1.  
2. If they forget: **no public announce**.  
3. Host opens a **1.5–2s** catch window; others may tap **Caught!** → draw 2.  
4. Optional low-probability spectator hint (`UNO_HINT_CHANCE`).

**Rationale:** “Asymmetric information + short timers — closer to a distributed ‘challenge’ than a simple flag.”

### 5. View projection — `playerView`

Private hand + public discard, color, counts, stack size, banners. Never other hands.

### 6. Optimistic play

Guest paints the card immediately; host validates and broadcasts. Illegal → state correction. Feels instant on slow RTT.

---

## Resilience (what broke in practice)

| Failure | Mitigation |
| --- | --- |
| Guest tab background | Seat token; rejoin same hand |
| False “away” | Ping/pong; open channel ⇒ not away |
| Away on turn | Skip after ~15s; auto-kick ~3 min |
| Host gone | Retry ~3 min (+ optional +2); Leave strips `?room=` |
| Last player | Auto-win |
| CGNAT join fail | Wi‑Fi tip, Debug ICE log, optional TURN |
| Slow pipe | Compact snapshots, reconnect backoff, longer join waits |

**Rationale:** “Most demos ignore NAT and phone locks. This build treats them as first-class product bugs.”

---

## Voice

🎤 opens a WebRTC audio path (lobby + in-game). Separate from SFX mute. HTTPS required. Solo has no mic.

---

## Design patterns to name

1. Host-authoritative server-in-a-tab  
2. Command pattern (play/draw/uno/caught)  
3. Effect FSM (pending draw stack)  
4. View DTO / projection  
5. Optimistic UI + authoritative reconcile  
6. Session resume via durable seat token  
7. ICE/TURN diagnostics as a user-facing tool  

---

## Walkthrough

1. Solo: +2 then +4 stack; show prompt vs auto-take.  
2. Try +2 on +4 → rejected.  
3. Forget UNO → Caught window.  
4. Debug panel: ICE candidates.  
5. Lock phone → rejoin with same hand.

## Design decisions & FAQ

**Q: Why not Firebase?**  
A: Static deploy + zero cost; PeerJS enough for ≤8 friends. Scale → extract pure rules to Node.

**Q: Complexity of a play?**  
A: `O(|hand|)` legality on host; broadcast `O(players · handSize)` — fine at Uno scale.

**Q: Cheating?**  
A: Host sees all. Same honesty model as Cubestacc; serverize for ranked play.

---

## Rules appendix (short)

Match color or number. Skip / Reverse / +2 / Wild / Wild +4 as above. Call **UNO!** at 2 cards. First empty hand wins.

- **Start card (official):** +2: first player draws 2 and is skipped · Skip: first player skipped · Reverse: dealer (last seat) goes first, play runs the other way · Wild: first player picks the color, then plays · Wild +4: returned to the deck.
- **Drawing:** draw 1; if it is playable a prompt asks **Play it / Keep it**. You may also draw instead of playing a playable card (then only the drawn card may be played).
- **2 players:** Reverse acts as Skip; +2 / +4 victim draws and play comes back to you.
- **House rules (not in the Mattel sheet):** +2/+4 stacking; UNO penalty is 2 cards (the 2001 sheet says 4).

### Add-on packs (toggle at setup; `PACKS`, `PACK_INFO`)

Each pack adds 16 cards (108 + 16 per pack). The host's choice travels in the lobby snapshot (`xp`) and is stored as `g.packs`.

- **Reverse:** Reverse +2 (counts as Reverse and +2), Reverse Skip (counts as Reverse and Skip), Wild Power Reverse (reverse, then take another turn), Wild No U (reverses and sends a pending draw back to whoever played it, or acts as a Reverse).
- **Stack:** Stack +1 and +2 (same colour, or on any Stack card), Wild Stack +3, Wild Stack Number (flip cards until a number; the next player draws that many). No U and the wild stacks can answer any penalty.
- **Swap:** Swap 1 (take a random card from a chosen player, give one back), Refresh Hand (put your hand under the discard pile, draw the same count), Wild Force Trade (two players swap hands), Wild Pass Hands (every hand moves one seat).
- **Speed:** numbered cards with a speed icon raise the speed by 1; Wild Double Speed raises it by 2. At speed N you play N matching cards in a row, and only the last card's action counts. Drawing instead is a crash: draw N and reset to speed 1.
- Prompts (`g.prompt`: swapTarget, swapGive, forceTrade) are answered with the `choice` action; away players and bots auto-resolve them.
- **Frenemies, Defense, Comeback: house rules** (Mattel hasn't published official rules; the setup list and the "i" popup say so):
  - Frenemies: Gift ×2 per colour (prompt `giftTarget` → `giftGive`; giving your last card wins), Wild Betray (prompt `betrayTarget`, they draw 2, can't be stacked), Wild Share the Load (everyone else draws 1).
  - Defense: Shield ×2 per colour (cancels a same-colour penalty; played normally it sets `player.shield`, which blocks the next forced draw of any kind, via `forceDraw` and `offerStackOrForce`), Wild Block (cancels any penalty), Wild Mirror (passes the penalty on unchanged).
  - Comeback: Catch Up ×2 per colour (fewest-card players other than you draw 2), Wild Fresh Start (if you held the most cards, every card of the chosen colour goes under the discard pile; `g.freshOk`), Wild Even Out (everyone with fewer cards than you draws 1).

### Game modes (one library tile each; `MODES`, `MODE_INFO`, `buildModeDeck`)

Each mode opens from its own tile (`Uno.html?mode=…`); plain `Uno.html` is Classic. Bluff (`liar`), Wild Frenzy (`allwild`) and Partners (`teams`) keep their old internal keys so links still work. The mode travels in the lobby snapshot (`md`) and is stored as `g.mode`. Add-on packs and +2/+4 stacking apply only in Classic. Every mode deck has 112 cards.

- **Bluff (`liar`):**
  - Cards with the speech-bubble icon (`lr`) may be played face down with a claimed colour and value. The claim must match the top card.
  - Everyone else has 7 s to challenge (`g.claim`, `CLAIM_MS`). If the claim was a lie, the player takes the card back and draws 1. If it was true, the challenger draws 1, and the claimed effect then happens.
  - A Bluff 7 swaps hands with a chosen player. a Bluff 0 passes every hand one seat.
  - Wild Bluff Challenge (`g.liarRound`): everyone puts down a card face down. The challenge is resolved like a normal claim, and a player who empties their hand this way wins.
- **Wild Frenzy (`allwild`):** every card is wild, so any card can always be played. Wild Skip, Skip Two, Reverse, Draw Two, Draw Four, Targeted Draw Two and Forced Swap.
- **Partners (`teams`):** teams of 2 (see Team setups below), with partners sitting opposite each other. Empty seats are filled by bots.
  - Before play starts, everyone passes 1 card to their partner. Cards with a Passing Symbol make you pass 1 more.
  - When you go out, your partner gives you half of their cards (chosen at random), and you keep playing.
  - Wild Team Play: the turn goes straight to your partner (`g.teamPlay`). If your partner can't play, you draw 2.
  - Wild Team Draw Four: the next opponent and their partner each draw 2.
  - The team wins when both partners have emptied their hands. A partner may call UNO for you.

### Our own modes (original rules; same `MODES` / `MODE_INFO` system)

These modes are written for this site. They are not copies of any published product. Each has its own library tile (`Uno.html?mode=…`), and stacking is off in all of them except Big Table and the four gadget modes (Robo Host, Light Box, Hot Box, All-Stars).

Full how-to-play text for every game and mode lives in `rules.html?game=<key>` (keys: `uno`, `flip`, `nomercy`, `flex` and the mode keys). Each game links to it from its home screen and its in-game help, and the page names the published game each one is similar to.

- **Quick Play (`quick`):**
  - A 76-card deck: per colour one 0, two each of 1–5, and two each of Skip, Reverse and +2; plus 4 Wild and 4 Wild +4. Everyone gets 5 cards.
  - The host runs a 10-second clock (`quickTick`, keyed by `quickKeyOf`). When time runs out, `quickTimeout` makes the move for the player: they draw 1, and any colour or player choice is picked for them.
  - Clients get the time left in `mx.left` and animate the `#turn-clock` bar.
- **Low Score (`golf`):**
  - 9 rounds. When someone goes out, `finishGame` calls `golfRoundOver`, which adds `handPoints` to everyone else's total. Numbers score their face value, colour actions score 20 and wilds score 50.
  - Each new round gets a fresh `createGame` and the first player moves one seat. After round 9 the lowest total wins. The totals are shown in `#mode-strip` and on the end screen.
- **Blaster (`blast`):**
  - Drawing becomes `fireBlaster`: a weighted roll of 0–6 cards (`BLAST_ODDS`, 0 about half the time). Firing ends your turn.
  - Blast (2 per colour, replacing +2): the next player fires and loses their turn.
  - Wild Double Blast (replacing Wild +4): the next player fires twice and loses their turn.
- **Spinner (`spin`):**
  - The classic deck plus 2 Spin cards per colour. `spinWheel` picks one of six outcomes:
    - Colour Dump: discard your cards of the current colour.
    - Everyone Draws: every other player draws 1.
    - Hand Swap: swap hands with a player you choose (`handSwap` prompt).
    - Free Turn: you play again.
    - Gift Two: give 2 random cards to the next player.
    - Hunt the Colour: the next player draws until they get the current colour (at most 8) and loses their turn.

- **Face-Off (`faceoff`):**
  - The classic deck plus 2 Face-Off cards per colour. Playing one opens a `faceTarget` prompt to pick a rival.
  - `startDuel` sets `goAt` 1.2–3 s ahead. Clients get `duel.goIn` and turn the button green at that moment.
  - `hostTap` decides the duel: tapping before `goAt` loses, and otherwise the first tap wins. The loser draws 3. If nobody taps within 5 s, both draw 2.
  - Bots tap 0.3–1.2 s after the signal.
- **Three Piles (`triple`):**
  - The classic deck and three piles. `g.piles` holds the piles, `g.pileColors` their colours and `g.activePile` the active one.
  - `g.discard` is always the active pile's array (`selectPile`), so the rest of the engine works unchanged. `pilesFor` lists the piles a card fits.
  - A play can name a pile. If a card fits more than one pile, the client asks the player to tap one (`state.pilePick`).
  - `ensureDeck` reshuffles every pile except its top card. Turns have a 10 s clock.
- **Dare (`dare`):**
  - The classic deck plus 2 Dare cards per colour. The next player gets a `dare` prompt with a random line from `DARES`.
  - Refusing means drawing 4. "I did it" starts `g.dare`, a 10 s vote by everyone else (`hostVote`; not voting counts as Yes). More No than Yes votes means drawing 4.
  - The dared player's turn ends either way.
- **House Rules (`remix`):**
  - The classic deck plus 2 blank House Rule cards per colour. The first play opens a `houseRule` prompt, and the chosen effect is stored on the card itself (`card.hr`, sent as the 5th packed field).
  - Later plays of that card apply the effect straight away (`applyHouseRule`). The effects are: skip two, everyone else draws 1, next player draws 3, swap hands, play again, everyone passes their hand.
- **Gadget modes (`GADGET_MODES`: `robo`, `light`, `hot`, `stars`):**
  - All four use the classic deck with the stacking house rule. `createGame` wraps `createGameBase` with `initGadgets`, which sets up each mode's state.
  - A host-only `gadgetTick` (every 250 ms) drives the robot, the light and the fuse. `gadgetSettled` is true when nothing is waiting on anyone (no colour pick, prompt, stack, drawn card, vote or duel), which is when a fresh turn is in front of the current player.
  - Orders that a player must obey are one shape, `g.demand {src, pid, color, until, seq}`. `demandAfterPlay` (in `hostPlay`) and the start of `hostDraw` apply the 2-card penalty (`DEMAND_DRAW`). Only the Light Box sets `until`; the tick enforces that timeout.
  - Clients get each gadget's state in `mx` and draw it in `#gadget` (`renderGadget`, CSS-only art). `gOnce` makes sure an event animates once, not again on the first view after a reconnect.
- **Robo Host (`robo`):** `g.robo {meter, need, seen, seq, said}`. Each new `playSeq` fills the meter; at `need` (3–5) `roboOrder` picks one of `ROBO_ORDERS`: a colour demand, everybody draws 1, swap the biggest and smallest hands, skip the current player, take a random card from them (to the bottom of the deck), or reverse.
- **Light Box (`light`):** when a settled turn starts (`lightKey` = turn, playSeq, deck size), `LIGHT_CHANCE` (30%) lights the dome for that player with a 5 s demand (`LIGHT_MS`). While it's lit, `canPlayCard` lets that player's cards of the lit colour go on anything.
- **Hot Box (`hot`):** `g.hot {start, until, heat, seq, boom}`, a hidden 20–45 s fuse that freezes while the game is paused. When it pops, `quickDecider(g)` (the player who has to act) draws `HOT_DRAW` (4). Clients only see `heat` 0–3, which sets how hard the box shakes.
- **All-Stars (`stars`):** `initGadgets` deals each player a different hero from `HEROES` (Wall, Sprinter, Courier, Captain, Wizard, Rewind). A `power` message goes to `hostPower`, which checks `heroUsable` (your turn, unused, the hero's own condition). Wizard reuses the colour picker with `continueTurn = "hero"`, so the turn stays with the player. Bots use `botHero`.
- **Blaster launcher:** `fireBlaster` records `g.blastFx {seq, pid, n}`. The client shakes the launcher box and sprays `n` cards out of it (a puff of smoke for 0). Tapping the box fires, like the deck.
- **Big Table (`party`):**
  - 2–16 players (`maxPlayersFor`), two classic decks (216 cards, renumbered ids), the classic stacking house rule and a 15 s clock.
  - With more than 6 players, opponents shrink to name-and-count chips (`body.big-table`). Solo games can have up to 15 bots.
- **Team setups (Teams mode):**
  - 2 vs 2, three teams of 2 or four teams of 2 (`state.teamSetup`, chips on the setup screen).
  - `team = seat % teamCount` and `partnerOf` = the seat `teamCount` places ahead, so partners always sit across. Empty seats get bots.

## Summary

> “Uno here is a pure rules engine behind a host-authoritative WebRTC shell — stacked draws as an FSM, private views, and reconnect/NAT hardening so the multiplayer story survives the real world.”
