# Power Play — Architecture & Rules

Two-sided card game in one HTML file (`powerplay.html`). It was called Switchback before.
**Play:** [powerplay.html](../powerplay.html) · Same PeerJS lobby / voice / last-card catch / reconnect as [Uno](Uno.md) · shared kit in [`shared/`](../shared/README.md)

Peer prefix `switchbackhost-`, storage prefix `swb-` (kept from the old name so saved settings and rooms keep working). Its tables never mix with Uno, Flipside or Ruthless.

---

## Rules (what the engine enforces)

| Rule | Engine |
| --- | --- |
| 104-card deck, numbers 1–8, one power token per player (max 8 players) | `buildDeck`, `MAX_PLAYERS = 8` |
| 7 cards each. An action or wild start card is set aside until a number turns up | `createGame` |
| Match colour, number or symbol. Wilds always play | `faceMatches`, `canPlayMain` |
| You may draw even with a playable card. A playable drawn card can be played now or kept | `hostDraw`, `hostPass` |
| Switch side playable only with power ON. Playing it turns power OFF | `canPlayAlt`, `hostPlay` |
| After a switch-side play, the next player matches the **regular** side | `currentColor = card.color` |
| ⟲ flip-icon number (classic cards only) toggles your power either way | `card.flip` in `hostPlay` |
| Wild All Flip toggles every player's power | `hostPlay` |
| All power OFF at once → everyone back ON | `restorePowerIfAllOff` |
| Skip / Reverse / Draw 2 (next draws 2, loses turn). Reverse with 2 players acts as Skip | `resolveEffect` |
| Switch Skip → Skip All (you go again) · Switch Reverse → Reverse then Skip · Switch Draw 2 → everyone else +1, no skip | `resolveEffect` |
| Target Wild → plain Wild · switch: you pick who draws 2, no skip | `target2` |
| Crowd Wild → plain Wild · switch: everyone else draws 2, no skip | `all2` |
| Wild +4 → next takes 4 and is skipped, or challenges: a bluffer draws 4 (victim then plays), otherwise the challenger draws 6 and is skipped | `wild4`, `resolveChallengeCore` |
| Wild +4 switch side → you pick the target, who may challenge. Nobody is skipped | `target4` |
| "Honest" +4 = no card of the current colour **and no other wild** in hand | `hasColorMatch` |
| No draw stacking | (none) |
| Missing the last-card call → whoever taps Caught! first makes you draw 2 | catch windows (shared with Uno) |
| Round winner scores opponents' hands: numbers face value, actions 20, wilds 50. First to 500 wins the match | `finishGame`, `cardPoints`, `state.carryScores` |

### Deck (104)

| Per colour (×4) | Count |
| --- | --- |
| Classic 1–8 (2 and 7 carry ⟲) | 8 |
| Switch 1–8 (same number, another colour on the tab) | 8 |
| Skip, Reverse, Draw 2 | 3 |
| Switch Skip, Switch Reverse, Switch Draw 2 | 3 |

Plus 4 each of Wild All Flip, Target Wild, Crowd Wild, Wild +4 (16 wilds). 4 × 22 + 16 = 104.

---

## Domain model

```
card   = { id, color, value, alt: { color, value } | null, flip }
player = { …, power: boolean, score }
game   = { …, choosingColor, choosingTarget, pendingTarget, pendingWild, challenge }
```

Play resolves in stages. Each stage waits on one player (`deciderId`): **colour** (wilds) → **target** (Target +2 / +4) → **challenge** (+4) → next turn. The same function drives bots, the away-player auto move (`autoResolve`) and kicked-seat cleanup, so a missing player can never freeze the table.

The hand UI gets `mainLegal` / `altLegal`. A card legal on both sides opens a side picker. Switch number cards never ask, because their regular side does the same thing for free.

## Verified

Headless Chrome, 300 all-bot games of 2–8 players at all levels. After every move: 104 cards with unique ids, a valid colour, no switch side played with power OFF, all-OFF never persists, and round points match the leftover hands. Plus 48 targeted rule cases, one per row above.
