# Uno Games — Architecture overview

A collection of **single-file shedding card games** with **real-time multiplayer** and **no game server**. Static host (Netlify) + PeerJS WebRTC. Shared lobby chrome in [`shared/`](shared/README.md).

Split out of the MiniGames project. The games, the shared kit and the deploy setup work the same way here.

---

## Games (technical map)

| Game             | File                               | Technical highlight                                  | Deep notes                          |
| ---------------- | ---------------------------------- | ---------------------------------------------------- | ----------------------------------- |
| **Hub**          | [index.html](index.html)           | Product surface / discovery                          | —                                   |
| **Uno**          | [Uno.html](Uno.html)               | Draw-stack FSM, UNO catch window, NAT/reconnect      | [Uno.md](docs/Uno.md)               |
| **UNO No Mercy** | [UnoNoMercy.html](UnoNoMercy.html) | Equal-or-higher draw stack, 7/0 hands, Mercy @ 25    | [UnoNoMercy.md](docs/UnoNoMercy.md) |
| **Uno Flip**     | [unoflip.html](unoflip.html)       | Dual-face cards + O(1) global flip                   | [UnoFlip.md](docs/UnoFlip.md)       |
| **UNO Flex**     | [UnoFlex.html](UnoFlex.html)       | Per-player power token gates each card's switch side | [UnoFlex.md](docs/UnoFlex.md)       |

Each game uses its own Peer prefix (`unohost-`, `unofliphost-`, `switchbackhost-`, …), so tables never mix.

---

## How to play (short)

### Uno

Match **color** or **number**. Stack +2/+4 (house rules). Call **UNO!** at 2 cards or risk **Caught!**. Details: [Uno.md](docs/Uno.md). · [Play](Uno.html)

### UNO No Mercy

Brutal Uno — stack **+2/+4/+6/+10** (equal or higher), **7** swaps, **0** passes hands, **25+ cards = out**. Optional **No Mercy Expansion** (10 Play Again, Wild Discard All, Reverse +8, Final Attack, Sudden Death, Mercy / No Mercy coins). Details: [UnoNoMercy.md](docs/UnoNoMercy.md). · [Play](UnoNoMercy.html)

### Uno Flip

Double-sided deck; **Flip** turns the whole table Light↔Dark. Details: [UnoFlip.md](docs/UnoFlip.md). · [Play](unoflip.html)

### UNO Flex

Two-sided cards and a **power token** per player. While power is ON, play a card's switch side (another colour, Skip All, Target +4…), which turns it OFF. **⟲** flip-icon numbers and **Wild All Flip** recharge you. Details: [UnoFlex.md](docs/UnoFlex.md). · [Play](UnoFlex.html)

---

## Screenshots

### Mobile

**Flip** · [unoflip.html](unoflip.html)

![Flip mobile 1](Pics/Mobile/flip1.png)![Flip mobile 2](Pics/Mobile/flip2.png)![Flip mobile 3](Pics/Mobile/flip3.png)

**Uno** · [Uno.html](Uno.html)

![Uno mobile 1](Pics/Mobile/uno1.png)![Uno mobile 2](Pics/Mobile/uno2.png)

**No Mercy** · [UnoNoMercy.html](UnoNoMercy.html)

![No Mercy mobile 1](Pics/Mobile/NM.png)![No Mercy mobile 2](Pics/Mobile/NM1.png)

### Desktop

**Flip** · [unoflip.html](unoflip.html)

![Flip desktop 1](Pics/Desktop/flip1.png)![Flip desktop 2](Pics/Desktop/flip2.png)![Flip desktop 3](Pics/Desktop/flip3.png)

**Uno** · [Uno.html](Uno.html)

![Uno desktop 1](Pics/Desktop/uno1.png)![Uno desktop 2](Pics/Desktop/uno2.png)

**No Mercy** · [UnoNoMercy.html](UnoNoMercy.html)

![No Mercy desktop 1](Pics/Desktop/NM.png)![No Mercy desktop 2](Pics/Desktop/NM1.png)

---

## Repo layout

```
UnoGames/
  index.html          # hub
  *.html              # games (root URLs for Netlify)
  docs/               # architecture notes
  Pics/Mobile/        # mobile screenshots
  Pics/Desktop/       # desktop screenshots
  assets/icons/       # SVGs (flip.svg)
  shared/             # lobby kit (css/js), a copy of MiniGames/shared
  scripts/            # build-crazygames.sh
```

## Run & deploy

```bash
npx serve .
```

Open `http://localhost:3000/`. Deploy the **whole folder** to Netlify (`netlify.toml` and `_redirects` are included). HTTPS matters for WebRTC.

**CrazyGames:** `scripts/build-crazygames.sh` → `dist/crazygames/<Game>/`.

`shared/` is a copy of the MiniGames kit. If you change the kit in one project, copy it to the other.
# UNOGames
