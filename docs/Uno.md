# Uno — Architecture & Algorithms

Real-time multiplayer [Uno](https://en.wikipedia.org/wiki/Uno_(card_game)) in one HTML file (`Uno.html`).  
**Play:** [Uno.html](../Uno.html) · PeerJS online + bots · voice · shared kit in [`shared/`](../shared/README.md)

Sister game: [Uno Flip](UnoFlip.md) ([`unoflip.html`](../unoflip.html)) — same networking, double-sided deck.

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

### Game modes (setup chips; `MODES`, `MODE_INFO`, `buildModeDeck`)

The host picks one mode: Classic, Liar's UNO, All Wild or Teams. The mode travels in the lobby snapshot (`md`) and is stored as `g.mode`. Add-on packs and +2/+4 stacking apply only in Classic. Every mode deck has 112 cards.

- **Liar's UNO** (Mattel JLH43):
  - Cards with the speech-bubble icon (`lr`) may be played face down with a claimed colour and value. The claim must match the top card.
  - Everyone else has 7 s to challenge (`g.claim`, `CLAIM_MS`). If the claim was a lie, the player takes the card back and draws 1. If it was true, the challenger draws 1, and the claimed effect then happens.
  - Liar's 7 swaps hands with a chosen player. Liar's 0 passes every hand one seat.
  - Wild Liar's Challenge (`g.liarRound`): everyone puts down a card face down. The challenge is resolved like a normal claim, and a player who empties their hand this way wins.
- **All Wild** (Mattel HHL33): every card is wild, so any card can always be played. Wild Skip, Skip Two, Reverse, Draw Two, Draw Four, Targeted Draw Two and Forced Swap.
  - The Mattel sheet gives no card counts, so the split is our own; see `buildModeDeck`.
- **Teams** (Mattel HXT58 / JLG93): 2 teams of 2, with partners sitting opposite each other. Empty seats are filled by bots.
  - Before play starts, everyone passes 1 card to their partner. Cards with a Passing Symbol make you pass 1 more.
  - When you go out, your partner gives you half of their cards (chosen at random), and you keep playing.
  - Wild Team Play: the turn goes straight to your partner (`g.teamPlay`). If your partner can't play, you draw 2.
  - Wild Team Draw Four: the next opponent and their partner each draw 2.
  - The team wins when both partners have emptied their hands. A partner may call UNO for you.

## Summary

> “Uno here is a pure rules engine behind a host-authoritative WebRTC shell — stacked draws as an FSM, private views, and reconnect/NAT hardening so the multiplayer story survives the real world.”
