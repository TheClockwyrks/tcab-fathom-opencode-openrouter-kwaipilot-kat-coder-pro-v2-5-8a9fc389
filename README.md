# Fathom

A bioluminescent deep-sea maze chase that runs entirely in the browser.

You are a small glowing forager threading the flooded corridors of a pitch-dark trench, grazing drifting plankton while three very different predators hunt you. The trench is dark: you only know what your own light has touched or what a sonar pulse has revealed.

## Installing

```bash
npm ci
```

## Development

```bash
npm run dev
```

This starts the Vite dev server. Open the URL shown in your browser.

## Production build

```bash
npm run build
```

This produces a static site in `dist/` with an `index.html` entry point. The build uses a relative base path (`./`), so it runs correctly when served from any sub-path, not only the origin root. Serve `dist/` with any static file server to play.

## Controls

| Key | Action |
| --- | --- |
| Arrow keys / WASD | Move |
| Space | Sonar pulse |
| Shift | Ink cloud |
| Esc / P | Pause |
| Enter / Space | Confirm (menus) |
| Up / Down | Navigate menus |

## How to play

- **Eat plankton** to score points and brighten your glow.
- Your glow reveals the maze around you, but also draws the **Lanternjaw**.
- **Sonar** reveals corridors around corners but alerts the **Gloamfin**.
- **Ink** blinds the Lanternjaw and Flarefish but does nothing to the Gloamfin.
- Clear all plankton to descend to a deeper, faster trench.
- Three lives. Game over when you lose them all.

### The predators

- **Lanternjaw** (amber) — hunts your light. Go dim or drop ink to lose it.
- **Gloamfin** (violet) — hunts your sound. Cut corners to shake it; it slows on turns.
- **Flarefish** (orange) — hunts in its flare's light. Stay out of the flare radius.
