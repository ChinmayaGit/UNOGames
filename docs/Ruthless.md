# Ruthless (`ruthless.html`)

Host-authoritative PeerJS fork of classic Uno with brutal draw-stacking rules (similar in spirit to UNO Show ’Em No Mercy).

## Rules implemented

- **Deck (168):** per color 0–9 ×2; Skip, Reverse, +2, Discard All ×3; +4, Skip Everyone ×2; Wild Reverse +4 ×8, Wild +6 ×4, Wild +10 ×4, Color Roulette ×8
- **Start card:** action/wild cards are skipped until a number card turns up
- **Draw until playable**: drawing stops on the first playable card and the player is asked to **Play it** or **Keep it** (Keep ends the turn). Note: the printed rules say to play it.
- **Reverse +4 with 2 players**: skips the opponent and the player who played it draws 4 (or stacks to send it back); the Play/Keep prompt warns about this
- **Discard All**: the extra cards go *under* the Discard All card, which stays on top
- **Stacking** — +2 / +4 / +6 / +10; next draw must be **≥ last draw value**; totals accumulate
- **7** — must swap hands with a chosen player
- **0** — all hands pass in current direction
- **Mercy** — **25+** cards → eliminated (`OUT`); last player standing can win
- **UNO / Caught** — same window as classic Uno

## Networking

- `PEER_PREFIX = "unonmhost-"`
- `MAX_PLAYERS = 6`
- Storage keys prefixed `uno-nm-*`

## Shared shell

Uses `shared/kit.js` (`init` + `bindHome`) — invite `?room=` hides Create / Solo like every other game.

## Ruthless Expansion (optional, Mattel JJB29 "Show 'Em Ruthless Expansion pack")

The host turns it on in setup (`state.expansion`, stored as `uno-nm-expansion`, sent in the lobby snapshot as `xe`). The deck grows from 168 to 192 cards (`buildDeck(true)`).

| Card | Count | Engine |
| --- | --- | --- |
| 10 · Play Again | 2 per colour | number card; `applyActionThenAdvance` keeps the turn |
| Wild Discard All | 8 | two colour picks: `g.colorStep = "discard"` throws away that colour under the card, then the colour that continues play |
| Wild Reverse +8 | 4 | `DRAW_VALUES.wildRev8 = 8`, handled with Reverse +4 via `REV_DRAW` (stack +8 or higher) |
| Wild Final Attack | 2 | `finalAttack`: next player draws 1 per action/wild card in your hand and loses their turn; 7+ → 25 for them, 5 for everyone else. The hand is shown to all (`g.reveal`) |
| Wild Sudden Death | 2 | `suddenDeath`: every player draws up to 24 |

**Coins** (one per player, once per game). Each player picks Mercy or Ruthless in setup (`uno-nm-coin`; guests send it with `join` / `coin`); bots pick at random. Sides are public in the lobby and on the table.
- **Mercy** (`useMercyCoin`): on your turn, your whole hand goes to the bottom of the discard pile and you draw 7. `checkMercy` uses it automatically when you would reach 25 cards.
- **Ruthless** (`hostCoin` arms it, `g.boostId` marks the card): your next Draw card's penalty is doubled (`amountFor`), and the doubled value is the new stacking step. An armed coin also counts when checking what you may stack.
