// ============================================================
// FATHOM — Bioluminescent Deep-Sea Maze Chase
// ============================================================

// --- Constants ---
const STAGE_W = 1280;
const STAGE_H = 720;
const TILE = 32;
const COLS = 36;
const ROWS = 18;
const MAZE_X = 64;
const MAZE_Y = 80;
const MAZE_W = COLS * TILE; // 1152
const MAZE_H = ROWS * TILE; // 576

function hexToRgba(hex: string, alpha: number): string {
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

const COLORS = {
  bg: '#03060c',
  floor: '#0a1422',
  wall: '#16293d',
  wallRim: '#24506b',
  player: '#46f0e0',
  plankton: '#b8f5c8',
  sonar: '#5ef2ff',
  lanternjaw: '#ffd166',
  drifter: '#ffd166',
  gloamfin: '#c46bff',
  flarefish: '#ff7a59',
  ink: '#0b0a1f',
  text: '#e6edf3',
  textDim: '#8a94a6',
  orange: '#ff8c42',
};

// --- Types ---
type Dir = 'up' | 'down' | 'left' | 'right' | null;
type TileType = 'wall' | 'open' | 'den' | 'gate';
type Visibility = 'unrevealed' | 'remembered' | 'lit';
type GameState = 'title' | 'howto' | 'playing' | 'countdown' | 'paused' | 'cleared' | 'gameover';
type PredatorType = 'lanternjaw' | 'gloamfin' | 'flarefish';
type PredatorState = 'den' | 'wander' | 'chase' | 'search';

interface Tile {
  type: TileType;
  visibility: Visibility;
}

interface Vec2 { x: number; y: number; }

interface Plankton {
  col: number;
  row: number;
  eaten: boolean;
}

interface Drifter {
  x: number;
  y: number;
  dir: Dir;
  frame: number;
  frameTimer: number;
}

interface InkCloud {
  x: number;
  y: number;
  timer: number;
  maxTime: number;
}

interface SonarWave {
  sourceX: number;
  sourceY: number;
  isPlayer: boolean;
  isGloamfinLost: boolean;
  color: string;
  // BFS flood fill state
  visited: Set<string>;
  frontier: { col: number; row: number; dist: number; fromDir: Dir }[];
  maxDist: number;
  timer: number;
  maxTimer: number;
  // For rendering crests
  revealed: Map<string, { dist: number; fromDir: Dir; time: number }>;
}

interface Predator {
  type: PredatorType;
  state: PredatorState;
  x: number;
  y: number;
  col: number;
  row: number;
  dir: Dir;
  desiredDir: Dir;
  speed: number;
  baseSpeed: number;
  frame: number;
  frameTimer: number;
  // Fix
  fixCol: number;
  fixRow: number;
  lingerTimer: number;
  // Detection
  detected: boolean;
  alertTimer: number;
  alertColor: string;
  // Den
  releaseTime: number;
  released: boolean;
  // Lanternjaw specific
  hunting: boolean;
  // Gloamfin specific
  pingTimer: number;
  pingCd: number;
  lastPingTime: number;
  searchTimer: number;
  chaseSpeed: number;
  cornerSlowTimer: number;
  currentSpeed: number;
  // Flarefish specific
  flareTimer: number;
  flareCd: number;
  flareState: 'idle' | 'charge' | 'bloom' | 'fade';
  flareFrame: number;
  flareTimer2: number;
}

// --- Globals ---
let canvas: HTMLCanvasElement;
let ctx: CanvasRenderingContext2D;
let state: GameState = 'title';
let prevGameState: GameState = 'title';
let score = 0;
let lives = 3;
let depth = 1;
let brightness = 0; // G in [0,1]
let brightnessHoldTimer = 0;
let playerCol = 17;
let playerRow = 14;
let playerX = 0;
let playerY = 0;
let playerDir: Dir = 'left';
let desiredDir: Dir = null;
let playerSpeed = 128;
let playerFrame = 0;
let playerFrameTimer = 0;
let playerMoving = false;
let sonarCd = 0;
let sonarCdMax = 1.5;
let inkCd = 0;
let inkCdMax = 8;
let maze: Tile[][] = [];
let plankton: Plankton[] = [];
let drifters: Drifter[] = [];
let predators: Predator[] = [];
let inkClouds: InkCloud[] = [];
let sonarWaves: SonarWave[] = [];
let drifterSpawnTimer = 0;
let countdownTimer = 0;
let clearedTimer = 0;
let howtoPage = 0;
let menuSelection = 0;
let simTime = 0;
let dtAccum = 0;
let lastFrameTime = 0;
const SIM_STEP = 1 / 120;
let audioCtx: AudioContext | null = null;
let audioUnlocked = false;
let muted = false;

// Asset maps
const spriteSheets: Record<string, HTMLImageElement[]> = {};
let assetsLoaded = false;

// --- Audio ---
function ensureAudio() {
  if (!audioCtx) {
    audioCtx = new (window.AudioContext || (window as any).webkitAudioContext)();
  }
  if (audioCtx.state === 'suspended') audioCtx.resume();
  audioUnlocked = true;
}

function playTone(freq: number, dur: number, type: OscillatorType = 'sine', vol = 0.08) {
  if (!audioCtx || muted) return;
  try {
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, audioCtx.currentTime);
    gain.gain.setValueAtTime(vol, audioCtx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + dur);
    osc.connect(gain);
    gain.connect(audioCtx.destination);
    osc.start();
    osc.stop(audioCtx.currentTime + dur);
  } catch (e) {}
}

function sfxPlankton() { playTone(880, 0.1, 'sine', 0.06); setTimeout(() => playTone(1100, 0.1, 'sine', 0.06), 50); }
function sfxDrifter() { playTone(660, 0.15, 'sine', 0.08); setTimeout(() => playTone(880, 0.15, 'sine', 0.08), 80); setTimeout(() => playTone(1100, 0.2, 'sine', 0.08), 160); }
function sfxSonar() { playTone(440, 0.15, 'sine', 0.05); playTone(660, 0.1, 'sine', 0.04); }
function sfxInk() { playTone(120, 0.3, 'sawtooth', 0.04); }
function sfxCaught() { playTone(200, 0.4, 'sawtooth', 0.1); playTone(150, 0.5, 'sawtooth', 0.08); }
function sfxDescend() { for (let i = 0; i < 5; i++) setTimeout(() => playTone(300 + i * 100, 0.2, 'sine', 0.06), i * 80); }
function sfxFlare() { playTone(300, 0.3, 'square', 0.04); playTone(500, 0.2, 'square', 0.03); }
function sfxGloamfinPing() { playTone(550, 0.12, 'sine', 0.04); }
function sfxAlert() { playTone(800, 0.15, 'square', 0.08); playTone(600, 0.15, 'square', 0.06); }
function sfxCountdown() { playTone(523, 0.15, 'sine', 0.06); }

// --- Asset Loading ---
const ASSET_DIRS = ['glimmerfin', 'lanternjaw', 'gloamfin', 'flarefish', 'drifter', 'flare-bloom', 'trench-walls'];

async function loadAssets(): Promise<void> {
  for (const dir of ASSET_DIRS) {
    const maxFrames = dir === 'trench-walls' ? 19 : (dir === 'flare-bloom' ? 8 : (dir === 'lanternjaw' ? 16 : 8));
    const imgs: HTMLImageElement[] = [];
    for (let i = 0; i < maxFrames; i++) {
      const img = new Image();
      img.src = `./assets/${dir}/${i}.png`;
      imgs.push(img);
    }
    spriteSheets[dir] = imgs;
  }
  // Wait for images to load
  await new Promise<void>((resolve) => {
    let loaded = 0;
    const total = Object.values(spriteSheets).reduce((s, arr) => s + arr.length, 0);
    if (total === 0) { resolve(); return; }
    for (const arr of Object.values(spriteSheets)) {
      for (const img of arr) {
        if (img.complete || img.src === '') {
          loaded++;
          if (loaded >= total) resolve();
          continue;
        }
        img.onload = () => { loaded++; if (loaded >= total) resolve(); };
        img.onerror = () => { loaded++; if (loaded >= total) resolve(); };
      }
    }
  });
  assetsLoaded = true;
}

function getSprite(dir: string, frame: number): HTMLImageElement | null {
  const sheet = spriteSheets[dir];
  if (!sheet) return null;
  return sheet[frame] || null;
}

// --- Maze Generation ---
function generateMaze(): void {
  maze = [];
  for (let r = 0; r < ROWS; r++) {
    maze[r] = [];
    for (let c = 0; c < COLS; c++) {
      maze[r][c] = { type: 'wall', visibility: 'unrevealed' };
    }
  }

  // We'll generate a symmetric maze using a modified recursive backtracker
  // then ensure no dead ends by adding extra connections.
  // Grid is 36 cols x 18 rows.
  // Symmetry axis is between col 17 and 18.
  // Den is around cols 15-20, rows 7-9.
  // Wrap tunnel at row 12.

  const wrapRow = 12;

  // First, carve a main loop structure
  // Use a grid of "cells" where each cell is a tile
  // We'll carve corridors (1-tile wide)

  // Start by making a spanning structure then add loops
  const visited = Array.from({ length: ROWS }, () => Array(COLS).fill(false));

  // Mark borders as walls except wrap tunnel
  for (let r = 0; r < ROWS; r++) {
    maze[r][0].type = 'wall';
    maze[r][COLS - 1].type = 'wall';
  }
  for (let c = 0; c < COLS; c++) {
    maze[0][c].type = 'wall';
    maze[ROWS - 1][c].type = 'wall';
  }
  // Wrap tunnel openings
  maze[wrapRow][0].type = 'open';
  maze[wrapRow][COLS - 1].type = 'open';

  // Carve corridors using randomized DFS from multiple seeds
  // Start from player start position
  const startCol = 17;
  const startRow = 14;

  function carveFrom(sc: number, sr: number) {
    const stack: [number, number][] = [[sc, sr]];
    visited[sr][sc] = true;
    maze[sr][sc].type = 'open';

    const dirs = [[0, -1], [1, 0], [0, 1], [-1, 0]];

    while (stack.length > 0) {
      const [cc, cr] = stack[stack.length - 1];
      // Shuffle dirs
      const shuffled = dirs.sort(() => Math.random() - 0.5);
      let found = false;
      for (const [dc, dr] of shuffled) {
        const nc = cc + dc * 2;
        const nr = cr + dr * 2;
        if (nc > 0 && nc < COLS - 1 && nr > 0 && nr < ROWS - 1 && !visited[nr][nc]) {
          // Skip den area
          if (nc >= 15 && nc <= 20 && nr >= 7 && nr <= 9) continue;
          visited[nr][nc] = true;
          maze[nr][nc].type = 'open';
          maze[cr + dr][cc + dc].type = 'open'; // carve between
          stack.push([nc, nr]);
          found = true;
          break;
        }
      }
      if (!found) stack.pop();
    }
  }

  // Carve from multiple starting points to ensure coverage
  const seeds = [
    [2, 2], [33, 2], [2, 15], [33, 15],
    [10, 5], [25, 5], [10, 12], [25, 12],
    [17, 14], [17, 4],
  ];

  for (const [sc, sr] of seeds) {
    if (!visited[sr][sc] && maze[sr][sc].type === 'wall') {
      carveFrom(sc, sr);
    }
  }

  // Ensure symmetry: for each open tile, mirror it
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < 18; c++) {
      const mirrorC = COLS - 1 - c;
      if (maze[r][c].type === 'open') {
        if (maze[r][mirrorC].type === 'wall') {
          maze[r][mirrorC].type = 'open';
        }
      }
    }
  }

  // Make sure wrap tunnel connects
  // Find nearest open tile to left edge at wrapRow and connect
  let leftConn = -1;
  for (let c = 1; c < COLS - 1; c++) {
    if (maze[wrapRow][c].type === 'open') {
      leftConn = c;
      break;
    }
  }
  if (leftConn > 0) {
    for (let c = 1; c <= leftConn; c++) {
      maze[wrapRow][c].type = 'open';
    }
  }
  // Right side
  let rightConn = -1;
  for (let c = COLS - 2; c >= 0; c--) {
    if (maze[wrapRow][c].type === 'open') {
      rightConn = c;
      break;
    }
  }
  if (rightConn >= 0) {
    for (let c = rightConn; c < COLS - 1; c++) {
      maze[wrapRow][c].type = 'open';
    }
  }

  // Create den
  const denColStart = 15, denColEnd = 20;
  const denRowStart = 7, denRowEnd = 9;
  for (let r = denRowStart; r <= denRowEnd; r++) {
    for (let c = denColStart; c <= denColEnd; c++) {
      maze[r][c].type = 'den';
    }
  }
  // Den gate at top center
  const gateCol = 17;
  const gateRow = denRowStart;
  maze[gateRow][gateCol].type = 'gate';
  maze[gateRow][gateCol + 1].type = 'gate';
  // Open gate row
  for (let c = denColStart; c <= denColEnd; c++) {
    maze[gateRow][c].type = 'gate';
  }

  // Ensure connectivity from den gate to maze
  // Carve a corridor from gate down to the maze
  let gateConnected = false;
  for (let c = denColStart; c <= denColEnd; c++) {
    // Check below den
    if (denRowEnd + 1 < ROWS && maze[denRowEnd + 1][c].type === 'open') {
      // carve down
      for (let r = denRowEnd; r > denRowStart; r--) {
        if (maze[r][c].type === 'den') {
          // keep as den but make passable
        }
      }
      gateConnected = true;
      break;
    }
  }

  // If not connected below, connect from gate upward or sideways
  if (!gateConnected) {
    // Connect gate to nearest open tile
    for (let r = denRowStart; r >= 1; r--) {
      if (maze[r][gateCol].type === 'open' || maze[r][gateCol + 1].type === 'open') {
        for (let rr = r + 1; rr <= denRowStart; rr++) {
          maze[rr][gateCol].type = 'open';
        }
        gateConnected = true;
        break;
      }
    }
  }

  // Also ensure there's a path from the gate area to the rest
  // Carve downward from den
  for (let c = gateCol; c <= gateCol + 1; c++) {
    let r = denRowEnd + 1;
    while (r < ROWS - 1 && maze[r][c].type === 'wall') {
      maze[r][c].type = 'open';
      r++;
    }
    // Now connect this to existing open area horizontally
    if (r < ROWS - 1) {
      // Found open or edge, connect horizontally
      let cc = c;
      while (cc > 0 && maze[r][cc].type === 'wall') {
        maze[r][cc].type = 'open';
        cc--;
      }
      cc = c;
      while (cc < COLS - 1 && maze[r][cc].type === 'wall') {
        maze[r][cc].type = 'open';
        cc++;
      }
    }
  }

  // Remove dead ends: iterate and add connections
  function getOpenNeighbors(col: number, row: number): number {
    let n = 0;
    const dirs = [[0, -1], [1, 0], [0, 1], [-1, 0]];
    for (const [dc, dr] of dirs) {
      const nc = col + dc;
      const nr = row + dr;
      if (nc >= 0 && nc < COLS && nr >= 0 && nr < ROWS) {
        const t = maze[nr][nc].type;
        if (t === 'open' || t === 'gate' || t === 'den') n++;
      }
    }
    // Wrap tunnel
    if (row === wrapRow) {
      if (col === 0) n++;
      if (col === COLS - 1) n++;
    }
    return n;
  }

  // Add extra corridors to eliminate dead ends
  let changed = true;
  let iterations = 0;
  while (changed && iterations < 100) {
    changed = false;
    iterations++;
    for (let r = 1; r < ROWS - 1; r++) {
      for (let c = 1; c < COLS - 1; c++) {
        if (maze[r][c].type !== 'open') continue;
        if (r >= denRowStart && r <= denRowEnd && c >= denColStart && c <= denColEnd) continue;
        const neighbors = getOpenNeighbors(c, r);
        if (neighbors <= 1) {
          // Dead end — try to connect to another open tile
          const dirs = [[0, -1], [1, 0], [0, 1], [-1, 0]];
          for (const [dc, dr] of dirs) {
            const nc = c + dc * 2;
            const nr = r + dr * 2;
            if (nc > 0 && nc < COLS - 1 && nr > 0 && nr < ROWS - 1) {
              if (maze[nr][nc].type === 'open' && maze[r + dr][c + dc].type === 'wall') {
                // Don't carve through den
                if (nr >= denRowStart && nr <= denRowEnd && nc >= denColStart && nc <= denColEnd) continue;
                if (r + dr >= denRowStart && r + dr <= denRowEnd && c + dc >= denColStart && c + dc <= denColEnd) continue;
                maze[r + dr][c + dc].type = 'open';
                changed = true;
                break;
              }
            }
          }
        }
      }
    }
  }

  // Ensure symmetry again
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < 18; c++) {
      const mirrorC = COLS - 1 - c;
      if (maze[r][c].type === 'open' && maze[r][mirrorC].type === 'wall') {
        maze[r][mirrorC].type = 'open';
      }
      if (maze[r][c].type === 'wall' && maze[r][mirrorC].type === 'open') {
        maze[r][c].type = 'open';
      }
    }
  }

  // Final: make sure player start is open
  maze[playerRow][playerCol].type = 'open';
  maze[playerRow][COLS - 1 - playerCol].type = 'open';

  // Verify connectivity from player start using BFS
  const connVisited = Array.from({ length: ROWS }, () => Array(COLS).fill(false));
  const connQueue: [number, number][] = [[playerCol, playerRow]];
  connVisited[playerRow][playerCol] = true;
  let connCount = 0;
  while (connQueue.length > 0) {
    const [cc, cr] = connQueue.shift()!;
    connCount++;
    for (const [dc, dr] of [[0, -1], [1, 0], [0, 1], [-1, 0]]) {
      const nc = cc + dc;
      const nr = cr + dr;
      if (nc >= 0 && nc < COLS && nr >= 0 && nr < ROWS && !connVisited[nr][nc]) {
        const t = maze[nr][nc].type;
        if (t === 'open' || t === 'gate') {
          connVisited[nr][nc] = true;
          connQueue.push([nc, nr]);
        }
      }
    }
  }
  // Mark unreachable open tiles as walls (shouldn't happen but safety)
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      if (maze[r][c].type === 'open' && !connVisited[r][c]) {
        // Check if it's in den
        if (!(r >= denRowStart && r <= denRowEnd && c >= denColStart && c <= denColEnd)) {
          maze[r][c].type = 'wall';
        }
      }
    }
  }

  // Reset visibility
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      maze[r][c].visibility = 'unrevealed';
    }
  }
}

// --- Pathfinding ---
function bfsPath(fromCol: number, fromRow: number, toCol: number, toRow: number): [number, number][] {
  if (fromCol === toCol && fromRow === toRow) return [];

  const key = (c: number, r: number) => `${c},${r}`;
  const visited = new Set<string>();
  const parent = new Map<string, [number, number]>();
  const queue: [number, number][] = [[fromCol, fromRow]];
  visited.add(key(fromCol, fromRow));

  while (queue.length > 0) {
    const [cc, cr] = queue.shift()!;
    for (const [dc, dr, dir] of [[0, -1, 'up'], [0, 1, 'down'], [-1, 0, 'left'], [1, 0, 'right']] as [number, number, Dir][]) {
      let nc = cc + dc;
      let nr = cr + dr;
      // Wrap tunnel
      if (nc < 0) nc = COLS - 1;
      if (nc >= COLS) nc = 0;
      if (nr < 0 || nr >= ROWS) continue;
      const k = key(nc, nr);
      if (visited.has(k)) continue;
      const t = maze[nr]?.[nc]?.type;
      if (t !== 'open' && t !== 'gate' && t !== 'den') continue;
      visited.add(k);
      parent.set(k, [cc, cr]);
      if (nc === toCol && nr === toRow) {
        // Reconstruct
        const path: [number, number][] = [];
        let cur: [number, number] = [nc, nr];
        while (cur[0] !== fromCol || cur[1] !== fromRow) {
          path.unshift(cur);
          cur = parent.get(key(cur[0], cur[1]))!;
        }
        return path;
      }
      queue.push([nc, nr]);
    }
  }
  return [];
}

function bfsDist(fromCol: number, fromRow: number, toCol: number, toRow: number): number {
  if (fromCol === toCol && fromRow === toRow) return 0;
  const key = (c: number, r: number) => `${c},${r}`;
  const visited = new Set<string>();
  const queue: [number, number, number][] = [[fromCol, fromRow, 0]];
  visited.add(key(fromCol, fromRow));
  while (queue.length > 0) {
    const [cc, cr, d] = queue.shift()!;
    for (const [dc, dr] of [[0, -1], [0, 1], [-1, 0], [1, 0]]) {
      let nc = cc + dc;
      let nr = cr + dr;
      if (nc < 0) nc = COLS - 1;
      if (nc >= COLS) nc = 0;
      if (nr < 0 || nr >= ROWS) continue;
      const k = key(nc, nr);
      if (visited.has(k)) continue;
      const t = maze[nr]?.[nc]?.type;
      if (t !== 'open' && t !== 'gate' && t !== 'den') continue;
      if (nc === toCol && nr === toRow) return d + 1;
      visited.add(k);
      queue.push([nc, nr, d + 1]);
    }
  }
  return Infinity;
}

function isTileOpen(col: number, row: number, allowDen = false): boolean {
  if (col < 0 || col >= COLS || row < 0 || row >= ROWS) return false;
  const t = maze[row][col].type;
  if (allowDen && (t === 'den' || t === 'gate')) return true;
  return t === 'open' || t === 'gate';
}

// --- Line of sight ---
function hasLineOfSight(c1: number, r1: number, c2: number, r2: number): boolean {
  const x1 = c1 + 0.5;
  const y1 = r1 + 0.5;
  const x2 = c2 + 0.5;
  const y2 = r2 + 0.5;
  const dx = x2 - x1;
  const dy = y2 - y1;
  const dist = Math.sqrt(dx * dx + dy * dy);
  const steps = Math.ceil(dist * 4);
  for (let i = 1; i < steps; i++) {
    const t = i / steps;
    const cx = x1 + dx * t;
    const cy = y1 + dy * t;
    const cc = Math.floor(cx);
    const cr = Math.floor(cy);
    if (cc < 0 || cc >= COLS || cr < 0 || cr >= ROWS) return false;
    const tile = maze[cr][cc].type;
    if (tile === 'wall') return false;
  }
  return true;
}

// --- Game Init ---
function initGame(newDepth = false): void {
  if (!newDepth) {
    score = 0;
    lives = 3;
    depth = 1;
  }

  generateMaze();

  playerCol = 17;
  playerRow = 14;
  playerX = MAZE_X + (playerCol + 0.5) * TILE;
  playerY = MAZE_Y + (playerRow + 0.5) * TILE;
  playerDir = 'left';
  desiredDir = null;
  brightness = 0;
  brightnessHoldTimer = 0;
  sonarCd = 0;
  inkCd = 0;
  playerFrame = 0;
  playerFrameTimer = 0;

  // Plankton
  plankton = [];
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      if (maze[r][c].type === 'open') {
        // Skip wrap tunnel edges
        const wrapRow = 12;
        if (r === wrapRow && (c === 0 || c === COLS - 1)) continue;
        // Skip near den gate
        if (r >= 7 && r <= 9 && c >= 15 && c <= 20) continue;
        plankton.push({ col: c, row: r, eaten: false });
      }
    }
  }

  drifters = [];
  drifterSpawnTimer = 0;
  inkClouds = [];
  sonarWaves = [];

  // Predators
  predators = [];
  const depthMult = 1 + 0.08 * (depth - 1);

  predators.push({
    type: 'lanternjaw',
    state: 'den',
    x: MAZE_X + (17 + 0.5) * TILE,
    y: MAZE_Y + (8 + 0.5) * TILE,
    col: 17, row: 8,
    dir: 'down', desiredDir: null,
    speed: 116 * depthMult,
    baseSpeed: 116 * depthMult,
    frame: 8, frameTimer: 0,
    fixCol: 17, fixRow: 8,
    lingerTimer: 0,
    detected: false, alertTimer: 0, alertColor: COLORS.lanternjaw,
    releaseTime: 0, released: false,
    hunting: false,
    pingTimer: 0, pingCd: 0, lastPingTime: -999,
    searchTimer: 0, chaseSpeed: 116 * depthMult,
    cornerSlowTimer: 0, currentSpeed: 64,
    flareTimer: 0, flareCd: 0, flareState: 'idle', flareFrame: 0, flareTimer2: 0,
  });

  predators.push({
    type: 'gloamfin',
    state: 'den',
    x: MAZE_X + (18 + 0.5) * TILE,
    y: MAZE_Y + (8 + 0.5) * TILE,
    col: 18, row: 8,
    dir: 'down', desiredDir: null,
    speed: 116 * depthMult,
    baseSpeed: 116 * depthMult,
    frame: 0, frameTimer: 0,
    fixCol: 18, fixRow: 8,
    lingerTimer: 0,
    detected: false, alertTimer: 0, alertColor: COLORS.gloamfin,
    releaseTime: 5, released: false,
    hunting: false,
    pingTimer: 2, pingCd: 4, lastPingTime: -999,
    searchTimer: 0, chaseSpeed: 134 * depthMult,
    cornerSlowTimer: 0, currentSpeed: 116 * depthMult,
    flareTimer: 0, flareCd: 0, flareState: 'idle', flareFrame: 0, flareTimer2: 0,
  });

  predators.push({
    type: 'flarefish',
    state: 'den',
    x: MAZE_X + (17 + 0.5) * TILE,
    y: MAZE_Y + (9 + 0.5) * TILE,
    col: 17, row: 9,
    dir: 'down', desiredDir: null,
    speed: 116 * depthMult,
    baseSpeed: 116 * depthMult,
    frame: 0, frameTimer: 0,
    fixCol: 17, fixRow: 9,
    lingerTimer: 0,
    detected: false, alertTimer: 0, alertColor: COLORS.flarefish,
    releaseTime: 10, released: false,
    hunting: false,
    pingTimer: 0, pingCd: 0, lastPingTime: -999,
    searchTimer: 0, chaseSpeed: 116 * depthMult,
    cornerSlowTimer: 0, currentSpeed: 116 * depthMult,
    flareTimer: 7, flareCd: 7, flareState: 'idle', flareFrame: 0, flareTimer2: 0,
  });
  // Fix the y assignment above
  predators[2].y = MAZE_Y + (9 + 0.5) * TILE;
}

function resetAfterDeath(): void {
  playerCol = 17;
  playerRow = 14;
  playerX = MAZE_X + (playerCol + 0.5) * TILE;
  playerY = MAZE_Y + (playerRow + 0.5) * TILE;
  playerDir = 'left';
  desiredDir = null;
  brightness = 0;
  brightnessHoldTimer = 0;
  sonarCd = 0;
  inkCd = 0;
  drifters = [];
  drifterSpawnTimer = 0;
  inkClouds = [];
  sonarWaves = [];

  // Reset predators to den
  const depthMult = 1 + 0.08 * (depth - 1);
  for (const p of predators) {
    p.state = 'den';
    p.released = false;
    p.hunting = false;
    p.detected = false;
    p.alertTimer = 0;
    p.lingerTimer = 0;
    p.searchTimer = 0;
    p.currentSpeed = p.type === 'gloamfin' ? 116 * depthMult : p.baseSpeed;
    if (p.type === 'lanternjaw') {
      p.releaseTime = 0;
      p.currentSpeed = 64;
      p.frame = 8;
    } else if (p.type === 'gloamfin') {
      p.releaseTime = 5;
      p.pingTimer = 2;
      p.currentSpeed = 116 * depthMult;
    } else {
      p.releaseTime = 10;
      p.flareTimer = 7;
    }
    p.x = MAZE_X + (17 + 0.5) * TILE;
    p.y = MAZE_Y + (8 + 0.5) * TILE;
    p.col = 17;
    p.row = 8;
  }

  countdownTimer = 3;
  state = 'countdown';
}

// --- Sonar Wave ---
function emitSonarWave(x: number, y: number, isPlayer: boolean, isGloamfinLost = false): void {
  const maxTiles = isPlayer ? Math.max(5, 9 - (depth - 1)) : 9;
  const wave: SonarWave = {
    sourceX: x,
    sourceY: y,
    isPlayer,
    isGloamfinLost,
    color: isPlayer ? COLORS.sonar : (isGloamfinLost ? COLORS.orange : COLORS.gloamfin),
    visited: new Set(),
    frontier: [],
    maxDist: maxTiles,
    timer: 0,
    maxTimer: 1.0,
    revealed: new Map(),
  };
  const sc = Math.floor((x - MAZE_X) / TILE);
  const sr = Math.floor((y - MAZE_Y) / TILE);
  wave.frontier.push({ col: sc, row: sr, dist: 0, fromDir: null });
  wave.visited.add(`${sc},${sr}`);
  sonarWaves.push(wave);
  if (isPlayer) sfxSonar();
}

function updateSonarWaves(dt: number): void {
  for (let i = sonarWaves.length - 1; i >= 0; i--) {
    const wave = sonarWaves[i];
    wave.timer += dt;
    const progress = wave.timer / wave.maxTimer;

    // Expand frontier
    const targetDist = progress * wave.maxDist;
    while (wave.frontier.length > 0) {
      const next = wave.frontier[0];
      if (next.dist > targetDist) break;
      wave.frontier.shift();

      const key = `${next.col},${next.row}`;
      wave.revealed.set(key, { dist: next.dist, fromDir: next.fromDir, time: wave.timer });

      // Reveal tile
      if (next.row >= 0 && next.row < ROWS && next.col >= 0 && next.col < COLS) {
        if (maze[next.row][next.col].visibility === 'unrevealed') {
          maze[next.row][next.col].visibility = 'remembered';
        }
        // Reveal neighbors (walls bounding corridors)
        for (const [dc, dr] of [[0, -1], [1, 0], [0, 1], [-1, 0]]) {
          const nc = next.col + dc;
          const nr = next.row + dr;
          if (nc >= 0 && nc < COLS && nr >= 0 && nr < ROWS && maze[nr][nc].type === 'wall') {
            if (maze[nr][nc].visibility === 'unrevealed') {
              maze[nr][nc].visibility = 'remembered';
            }
          }
        }
      }

      // Expand to neighbors
      if (next.dist < wave.maxDist) {
        for (const [dc, dr, dir] of [[0, -1, 'up'], [0, 1, 'down'], [-1, 0, 'left'], [1, 0, 'right']] as [number, number, Dir][]) {
          let nc = next.col + dc;
          let nr = next.row + dr;
          if (nc < 0) nc = COLS - 1;
          if (nc >= COLS) nc = 0;
          if (nr < 0 || nr >= ROWS) continue;
          const nk = `${nc},${nr}`;
          if (wave.visited.has(nk)) continue;
          const t = maze[nr][nc].type;
          if (t !== 'open' && t !== 'gate' && t !== 'den') continue;
          wave.visited.add(nk);
          wave.frontier.push({ col: nc, row: nr, dist: next.dist + 1, fromDir: dir });
        }
      }
    }

    // Check if wave reached Gloamfin (player sonar)
    if (wave.isPlayer) {
      for (const p of predators) {
        if (p.type === 'gloamfin' && p.state !== 'den') {
          const pc = Math.floor((p.x - MAZE_X) / TILE);
          const pr = Math.floor((p.y - MAZE_Y) / TILE);
          if (wave.revealed.has(`${pc},${pr}`)) {
            triggerPredatorDetection(p, p.x, p.y);
          }
        }
      }
    }

    if (wave.timer >= wave.maxTimer * 1.5 || (wave.frontier.length === 0 && wave.timer > wave.maxTimer)) {
      sonarWaves.splice(i, 1);
    }
  }
}

// --- Predator Detection ---
function triggerPredatorDetection(p: Predator, px: number, py: number): void {
  if (p.detected && p.alertTimer > 0) return;
  p.detected = true;
  p.alertTimer = 0.5;
  p.alertColor = p.type === 'lanternjaw' ? COLORS.lanternjaw :
    p.type === 'gloamfin' ? COLORS.gloamfin : COLORS.flarefish;
  sfxAlert();
}

// --- Update Functions ---
function updatePlayer(dt: number): void {
  // Brightness decay
  if (brightnessHoldTimer > 0) {
    brightnessHoldTimer -= dt;
  } else {
    if (brightness > 0) {
      brightness *= Math.pow(0.5, dt / 0.9);
      if (brightness < 0.001) brightness = 0;
    }
  }

  // Cooldowns
  if (sonarCd > 0) sonarCd = Math.max(0, sonarCd - dt);
  if (inkCd > 0) inkCd = Math.max(0, inkCd - dt);

  // Movement
  const cx = playerX;
  const cy = playerY;
  const tileCenterX = MAZE_X + (playerCol + 0.5) * TILE;
  const tileCenterY = MAZE_Y + (playerRow + 0.5) * TILE;
  const nearCenter = Math.abs(cx - tileCenterX) < 2 && Math.abs(cy - tileCenterY) < 2;

  playerMoving = false;

  if (desiredDir) {
    const opp: Record<string, Dir> = { up: 'down', down: 'up', left: 'right', right: 'left' };
    if (desiredDir === opp[playerDir as string] && playerDir) {
      // Reverse immediately
      playerDir = desiredDir;
    }
  }

  if (nearCenter) {
    playerX = tileCenterX;
    playerY = tileCenterY;

    if (desiredDir) {
      const [ddx, ddy] = dirToDelta(desiredDir);
      const nc = playerCol + ddx;
      const nr = playerRow + ddy;
      let ncc = nc;
      if (ncc < 0) ncc = COLS - 1;
      if (ncc >= COLS) ncc = 0;
      if (isTileOpen(ncc, nr) && !(nr >= 7 && nr <= 9 && ncc >= 15 && ncc <= 20)) {
        playerDir = desiredDir;
      }
    }

    const [dx, dy] = dirToDelta(playerDir);
    let nc = playerCol + dx;
    let nr = playerRow + dy;
    let ncc = nc;
    if (ncc < 0) ncc = COLS - 1;
    if (ncc >= COLS) ncc = 0;

    if (isTileOpen(ncc, nr) && !(nr >= 7 && nr <= 9 && ncc >= 15 && ncc <= 20)) {
      playerMoving = true;
    }
  } else {
    // Not at center — keep moving in current dir
    const [dx, dy] = dirToDelta(playerDir);
    playerMoving = true;
  }

  if (playerMoving && playerDir) {
    const [dx, dy] = dirToDelta(playerDir);
    playerX += dx * playerSpeed * dt;
    playerY += dy * playerSpeed * dt;

    // Wrap
    if (playerX < MAZE_X) playerX += MAZE_W;
    if (playerX >= MAZE_X + MAZE_W) playerX -= MAZE_W;

    // Update grid position
    const newCol = Math.floor((playerX - MAZE_X) / TILE);
    const newRow = Math.floor((playerY - MAZE_Y) / TILE);
    if (newCol !== playerCol || newRow !== playerRow) {
      playerCol = newCol;
      playerRow = newRow;
    }

    // Animation
    playerFrameTimer += dt;
    if (playerFrameTimer > 0.1) {
      playerFrameTimer = 0;
      playerFrame = (playerFrame + 1) % 2;
    }
  }

  // Eat plankton
  for (const p of plankton) {
    if (!p.eaten && p.col === playerCol && p.row === playerRow) {
      p.eaten = true;
      score += 10;
      brightness = Math.min(1, brightness + 0.34);
      brightnessHoldTimer = 1.0;
      sfxPlankton();
    }
  }

  // Eat drifters
  for (let i = drifters.length - 1; i >= 0; i--) {
    const d = drifters[i];
    const dc = Math.floor((d.x - MAZE_X) / TILE);
    const dr = Math.floor((d.y - MAZE_Y) / TILE);
    if (dc === playerCol && dr === playerRow) {
      drifters.splice(i, 1);
      score += 200;
      sfxDrifter();
    }
  }

  // Check trench cleared
  if (plankton.every(p => p.eaten)) {
    score += 500;
    clearedTimer = 2.5;
    state = 'cleared';
    sfxDescend();
  }

  // Light reveals tiles
  revealLight();
}

function dirToDelta(dir: Dir): [number, number] {
  switch (dir) {
    case 'up': return [0, -1];
    case 'down': return [0, 1];
    case 'left': return [-1, 0];
    case 'right': return [1, 0];
    default: return [0, 0];
  }
}

function revealLight(): void {
  const V = 96 + 64 * brightness; // light circle radius
  const px = playerX;
  const py = playerY;
  const range = Math.ceil(V / TILE) + 1;

  for (let dr = -range; dr <= range; dr++) {
    for (let dc = -range; dc <= range; dc++) {
      const c = playerCol + dc;
      const r = playerRow + dr;
      if (c < 0 || c >= COLS || r < 0 || r >= ROWS) continue;
      const tileX = MAZE_X + (c + 0.5) * TILE;
      const tileY = MAZE_Y + (r + 0.5) * TILE;
      const dist = Math.sqrt((tileX - px) ** 2 + (tileY - py) ** 2);
      if (dist > V) continue;
      if (!hasLineOfSight(playerCol, playerRow, c, r)) continue;
      if (maze[r][c].visibility === 'unrevealed') {
        maze[r][c].visibility = 'remembered';
      } else if (maze[r][c].visibility === 'remembered') {
        maze[r][c].visibility = 'lit';
      }
    }
  }

  // Dim previously lit tiles that are no longer in light
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      if (maze[r][c].visibility === 'lit') {
        const tileX = MAZE_X + (c + 0.5) * TILE;
        const tileY = MAZE_Y + (r + 0.5) * TILE;
        const dist = Math.sqrt((tileX - px) ** 2 + (tileY - py) ** 2);
        if (dist > V || !hasLineOfSight(playerCol, playerRow, c, r)) {
          maze[r][c].visibility = 'remembered';
        }
      }
    }
  }
}

function updateDrifters(dt: number): void {
  // Spawn
  drifterSpawnTimer += dt;
  if (drifterSpawnTimer >= 25 && drifters.length < 2) {
    drifterSpawnTimer = 0;
    // Spawn at gate
    const gateCol = 17;
    const gateRow = 7;
    drifters.push({
      x: MAZE_X + (gateCol + 0.5) * TILE,
      y: MAZE_Y + (gateRow + 0.5) * TILE,
      dir: 'down',
      frame: 0,
      frameTimer: 0,
    });
  }

  for (const d of drifters) {
    // Move
    const speed = 64;
    const [dx, dy] = dirToDelta(d.dir);
    d.x += dx * speed * dt;
    d.y += dy * speed * dt;

    // Wrap
    if (d.x < MAZE_X) d.x += MAZE_W;
    if (d.x >= MAZE_X + MAZE_W) d.x -= MAZE_W;

    // Check if reached tile center, possibly change direction
    const c = Math.floor((d.x - MAZE_X) / TILE);
    const r = Math.floor((d.y - MAZE_Y) / TILE);
    const cx = MAZE_X + (c + 0.5) * TILE;
    const cy = MAZE_Y + (r + 0.5) * TILE;
    if (Math.abs(d.x - cx) < 2 && Math.abs(d.y - cy) < 2) {
      d.x = cx;
      d.y = cy;
      // Choose new direction at junction
      const dirs: Dir[] = ['up', 'down', 'left', 'right'];
      const opp: Record<string, Dir> = { up: 'down', down: 'up', left: 'right', right: 'left' };
      const valid = dirs.filter(dd => {
        const [ddx, ddy] = dirToDelta(dd);
        let nc = c + ddx;
        let nr = r + ddy;
        if (nc < 0) nc = COLS - 1;
        if (nc >= COLS) nc = 0;
        return isTileOpen(nc, nr) && dd !== opp[d.dir as string];
      });
      if (valid.length > 0) {
        d.dir = valid[Math.floor(Math.random() * valid.length)];
      } else {
        // Dead end, reverse
        d.dir = opp[d.dir as string] || 'down';
      }
    }

    // Animation
    d.frameTimer += dt;
    if (d.frameTimer > 0.12) {
      d.frameTimer = 0;
      d.frame = (d.frame + 1) % 8;
    }
  }
}

function updatePredators(dt: number): void {
  const depthMult = 1 + 0.08 * (depth - 1);
  const px = playerX;
  const py = playerY;

  for (const p of predators) {
    // Den release
    if (p.state === 'den') {
      p.releaseTime -= dt;
      if (p.releaseTime <= 0) {
        p.released = true;
        p.state = 'wander';
        p.dir = 'down';
        p.x = MAZE_X + (17 + 0.5) * TILE;
        p.y = MAZE_Y + (7 + 0.5) * TILE;
        p.col = 17;
        p.row = 7;
        if (p.type === 'lanternjaw') {
          p.currentSpeed = 64;
          p.frame = 8; // disguise
        } else {
          p.currentSpeed = p.baseSpeed;
        }
      }
      continue;
    }

    // Update current speed for gloamfin corner slow
    if (p.type === 'gloamfin' && p.state === 'chase') {
      if (p.cornerSlowTimer > 0) {
        p.cornerSlowTimer -= dt;
        p.currentSpeed = 115 * depthMult;
      } else {
        p.currentSpeed = Math.min(p.currentSpeed + (p.chaseSpeed - p.currentSpeed) * dt * 0.5, p.chaseSpeed);
      }
    }

    // Update timers
    if (p.alertTimer > 0) p.alertTimer -= dt;
    if (p.lingerTimer > 0) {
      p.lingerTimer -= dt;
      if (p.lingerTimer <= 0) {
        p.state = 'wander';
        if (p.type === 'lanternjaw') {
          p.currentSpeed = 64;
          p.frame = 8;
        } else if (p.type === 'flarefish') {
          p.flareTimer = 7;
        }
      }
    }
    if (p.searchTimer > 0) {
      p.searchTimer -= dt;
      if (p.searchTimer <= 0 && p.type === 'gloamfin') {
        p.state = 'wander';
        p.currentSpeed = p.baseSpeed;
      }
    }

    // Flarefish flare timer
    if (p.type === 'flarefish' && p.state === 'wander') {
      p.flareTimer -= dt;
      if (p.flareTimer <= 0) {
        p.flareState = 'charge';
        p.flareFrame = 0;
        p.flareTimer2 = 0.5;
      }
    }

    // Flarefish flare state machine
    if (p.type === 'flarefish') {
      if (p.flareState === 'charge') {
        p.flareTimer2 -= dt;
        p.flareFrame = Math.floor((0.5 - p.flareTimer2) / 0.5 * 3);
        if (p.flareTimer2 <= 0) {
          p.flareState = 'bloom';
          p.flareFrame = 3;
          p.flareTimer2 = 1.0;
          sfxFlare();
        }
      } else if (p.flareState === 'bloom') {
        p.flareTimer2 -= dt;
        const prog = 1.0 - p.flareTimer2;
        if (prog < 0.33) p.flareFrame = 3;
        else if (prog < 0.66) p.flareFrame = 4;
        else p.flareFrame = 5;

        // Flare reveals area and can catch player
        const flareX = p.x;
        const flareY = p.y;
        const flareR = 192;
        const distToPlayer = Math.sqrt((px - flareX) ** 2 + (py - flareY) ** 2);

        // Check ink blindness
        let blinded = false;
        for (const ink of inkClouds) {
          const d = Math.sqrt((flareX - ink.x) ** 2 + (flareY - ink.y) ** 2);
          if (d < 80) { blinded = true; break; }
        }
        if (distToPlayer < flareR && !blinded) {
          if (p.state !== 'chase') {
            p.state = 'chase';
            p.fixCol = playerCol;
            p.fixRow = playerRow;
            p.lingerTimer = 2;
            triggerPredatorDetection(p, p.x, p.y);
          }
        }

        // Reveal tiles in flare radius
        const range = Math.ceil(flareR / TILE) + 1;
        for (let dr = -range; dr <= range; dr++) {
          for (let dc = -range; dc <= range; dc++) {
            const c = Math.floor((flareX - MAZE_X) / TILE) + dc;
            const r = Math.floor((flareY - MAZE_Y) / TILE) + dr;
            if (c < 0 || c >= COLS || r < 0 || r >= ROWS) continue;
            const tileX = MAZE_X + (c + 0.5) * TILE;
            const tileY = MAZE_Y + (r + 0.5) * TILE;
            const d = Math.sqrt((tileX - flareX) ** 2 + (tileY - flareY) ** 2);
            if (d <= flareR) {
              if (maze[r][c].visibility === 'unrevealed') {
                maze[r][c].visibility = 'remembered';
              } else {
                maze[r][c].visibility = 'lit';
              }
            }
          }
        }

        if (p.flareTimer2 <= 0) {
          p.flareState = 'fade';
          p.flareFrame = 6;
          p.flareTimer2 = 0.3;
        }
      } else if (p.flareState === 'fade') {
        p.flareTimer2 -= dt;
        p.flareFrame = 7;
        if (p.flareTimer2 <= 0) {
          p.flareState = 'idle';
          p.flareFrame = 0;
        }
      }

      if (p.state === 'chase') {
        p.flareState = 'idle';
        p.flareFrame = 0;
      }
    }

    // Lanternjaw light sensing
    if (p.type === 'lanternjaw' && p.state === 'wander') {
      const detectRange = 128 + 192 * brightness;
      const dist = Math.sqrt((px - p.x) ** 2 + (py - p.y) ** 2);
      // Check ink
      let blinded = false;
      for (const ink of inkClouds) {
        const d = Math.sqrt((p.x - ink.x) ** 2 + (p.y - ink.y) ** 2);
        if (d < 80) { blinded = true; break; }
      }
      if (dist < detectRange && hasLineOfSight(p.col, p.row, playerCol, playerRow) && !blinded) {
        p.state = 'chase';
        p.hunting = true;
        p.fixCol = playerCol;
        p.fixRow = playerRow;
        p.lingerTimer = 2;
        p.currentSpeed = p.baseSpeed;
        p.frame = 0; // true form
        triggerPredatorDetection(p, p.x, p.y);
      }
    }

    // Flarefish light sensing (when wandering)
    if (p.type === 'flarefish' && p.state === 'wander' && p.flareState === 'idle') {
      const detectRange = 128 + 192 * brightness;
      const dist = Math.sqrt((px - p.x) ** 2 + (py - p.y) ** 2);
      let blinded = false;
      for (const ink of inkClouds) {
        const d = Math.sqrt((p.x - ink.x) ** 2 + (p.y - ink.y) ** 2);
        if (d < 80) { blinded = true; break; }
      }
      if (dist < detectRange && hasLineOfSight(p.col, p.row, playerCol, playerRow) && !blinded) {
        p.state = 'chase';
        p.fixCol = playerCol;
        p.fixRow = playerRow;
        p.lingerTimer = 2;
        triggerPredatorDetection(p, p.x, p.y);
      }
    }

    // Gloamfin hearing
    if (p.type === 'gloamfin' && p.state !== 'den') {
      const hearDist = 2; // tiles
      const tileDist = Math.abs(p.col - playerCol) + Math.abs(p.row - playerRow);
      if (tileDist <= hearDist) {
        if (p.state !== 'chase') {
          p.state = 'chase';
          p.fixCol = playerCol;
          p.fixRow = playerRow;
          p.lingerTimer = 2;
          triggerPredatorDetection(p, p.x, p.y);
        }
      }
    }

    // Movement
    if (p.state === 'wander') {
      // Wander AI
      const tileCenterX = MAZE_X + (p.col + 0.5) * TILE;
      const tileCenterY = MAZE_Y + (p.row + 0.5) * TILE;
      const nearCenter = Math.abs(p.x - tileCenterX) < 2 && Math.abs(p.y - tileCenterY) < 2;

      if (nearCenter) {
        p.x = tileCenterX;
        p.y = tileCenterY;
        // Choose direction
        const dirs: Dir[] = ['up', 'down', 'left', 'right'];
        const opp: Record<string, Dir> = { up: 'down', down: 'up', left: 'right', right: 'left' };
        const valid = dirs.filter(dd => {
          const [ddx, ddy] = dirToDelta(dd);
          let nc = p.col + ddx;
          let nr = p.row + ddy;
          if (nc < 0) nc = COLS - 1;
          if (nc >= COLS) nc = 0;
          if (nr < 0 || nr >= ROWS) return false;
          if (nr >= 7 && nr <= 9 && nc >= 15 && nc <= 20) return false; // not into den
          return isTileOpen(nc, nr);
        });
        // Prefer not to reverse
        const nonReverse = valid.filter(dd => dd !== opp[p.dir as string]);
        if (nonReverse.length > 0) {
          p.dir = nonReverse[Math.floor(Math.random() * nonReverse.length)];
        } else if (valid.length > 0) {
          p.dir = valid[0];
        }
      }

      const [dx, dy] = dirToDelta(p.dir);
      const spd = p.currentSpeed || p.speed;
      p.x += dx * spd * dt;
      p.y += dy * spd * dt;

      // Wrap
      if (p.x < MAZE_X) p.x += MAZE_W;
      if (p.x >= MAZE_X + MAZE_W) p.x -= MAZE_W;

      const newCol = Math.floor((p.x - MAZE_X) / TILE);
      const newRow = Math.floor((p.y - MAZE_Y) / TILE);
      if (newCol !== p.col || newRow !== p.row) {
        // Check if hit wall
        if (!isTileOpen(newCol < 0 ? COLS - 1 : newCol, newRow) || (newRow >= 7 && newRow <= 9 && newCol >= 15 && newCol <= 20)) {
          // Reverse
          p.x = tileCenterX;
          p.y = tileCenterY;
          const opp: Record<string, Dir> = { up: 'down', down: 'up', left: 'right', right: 'left' };
          p.dir = opp[p.dir as string] || 'down';
        } else {
          p.col = newCol < 0 ? COLS - 1 : newCol;
          p.row = newRow;
        }
      }
    } else if (p.state === 'chase' || p.state === 'search') {
      // Path to fix
      const tileCenterX = MAZE_X + (p.col + 0.5) * TILE;
      const tileCenterY = MAZE_Y + (p.row + 0.5) * TILE;
      const nearCenter = Math.abs(p.x - tileCenterX) < 2 && Math.abs(p.y - tileCenterY) < 2;

      if (nearCenter || !p.dir) {
        p.x = tileCenterX;
        p.y = tileCenterY;
        const path = bfsPath(p.col, p.row, p.fixCol, p.fixRow);
        if (path.length > 0) {
          const [nc, nr] = path[0];
          let ncc = nc;
          if (ncc < 0) ncc = COLS - 1;
          if (ncc >= COLS) ncc = 0;
          if (ncc > p.col) p.dir = 'right';
          else if (ncc < p.col) p.dir = 'left';
          else if (nr > p.row) p.dir = 'down';
          else if (nr < p.row) p.dir = 'up';
        } else {
          // No path, wander
          p.state = 'wander';
          if (p.type === 'lanternjaw') { p.currentSpeed = 64; p.frame = 8; }
          continue;
        }
      }

      const [dx, dy] = dirToDelta(p.dir);
      const spd = p.currentSpeed || p.speed;
      const prevCol = p.col;
      p.x += dx * spd * dt;
      p.y += dy * spd * dt;

      // Wrap
      if (p.x < MAZE_X) p.x += MAZE_W;
      if (p.x >= MAZE_X + MAZE_W) p.x -= MAZE_W;

      const newCol = Math.floor((p.x - MAZE_X) / TILE);
      const newRow = Math.floor((p.y - MAZE_Y) / TILE);
      let ncc2 = newCol;
      if (ncc2 < 0) ncc2 = COLS - 1;
      if (ncc2 >= COLS) ncc2 = 0;

      if (!isTileOpen(ncc2, newRow) || (newRow >= 7 && newRow <= 9 && ncc2 >= 15 && ncc2 <= 20)) {
        p.x = tileCenterX;
        p.y = tileCenterY;
        // Reached fix or blocked
        if (p.col === p.fixCol && p.row === p.fixRow) {
          if (p.type === 'gloamfin') {
            // Check if player is here
            if (p.col === playerCol && p.row === playerRow) {
              // Still chasing
            } else {
              p.state = 'search';
              p.searchTimer = 5;
              // Guaranteed "lost you" ping after delay
              setTimeout(() => {
                if (p.state === 'search' && p.type === 'gloamfin') {
                  emitGloamfinPing(p, true);
                }
              }, 1200);
            }
          } else {
            p.lingerTimer = 2;
          }
        }
        const opp: Record<string, Dir> = { up: 'down', down: 'up', left: 'right', right: 'left' };
        p.dir = opp[p.dir as string] || 'down';
      } else {
        // Check for corner turn (gloamfin)
        if (p.type === 'gloamfin' && p.state === 'chase' && newCol !== prevCol && p.row === newRow) {
          // Actually check perpendicular
        }
        p.col = ncc2;
        p.row = newRow;

        // Gloamfin corner slow
        if (p.type === 'gloamfin' && p.state === 'chase') {
          // Detect if direction changed perpendicularly
          // Simplified: if we turned (not straight), slow down
          // This is checked at tile centers
          if (nearCenter) {
            // Check if the new direction is different from old
            // Already handled by speed ramp
          }
        }
      }

      // Lanternjaw/Gloamfin: check if lost player
      if (p.type === 'lanternjaw' && p.state === 'chase') {
        const detectRange = 128 + 192 * brightness;
        const dist = Math.sqrt((px - p.x) ** 2 + (py - p.y) ** 2);
        let blinded = false;
        for (const ink of inkClouds) {
          const d = Math.sqrt((p.x - ink.x) ** 2 + (p.y - ink.y) ** 2);
          if (d < 80) { blinded = true; break; }
        }
        if ((dist > detectRange || !hasLineOfSight(p.col, p.row, playerCol, playerRow) || blinded) && p.lingerTimer <= 0) {
          p.state = 'wander';
          p.hunting = false;
          p.currentSpeed = 64;
          p.frame = 8;
        } else {
          // Update fix to current player position if visible
          if (dist < detectRange && hasLineOfSight(p.col, p.row, playerCol, playerRow) && !blinded) {
            p.fixCol = playerCol;
            p.fixRow = playerRow;
            p.lingerTimer = 2;
          }
        }
      }

      if (p.type === 'flarefish' && p.state === 'chase') {
        const detectRange = 128 + 192 * brightness;
        const dist = Math.sqrt((px - p.x) ** 2 + (py - p.y) ** 2);
        let blinded = false;
        for (const ink of inkClouds) {
          const d = Math.sqrt((p.x - ink.x) ** 2 + (p.y - ink.y) ** 2);
          if (d < 80) { blinded = true; break; }
        }
        if ((dist > detectRange || !hasLineOfSight(p.col, p.row, playerCol, playerRow) || blinded) && p.lingerTimer <= 0) {
          p.state = 'wander';
          p.flareTimer = 7;
        } else {
          if (dist < detectRange && hasLineOfSight(p.col, p.row, playerCol, playerRow) && !blinded) {
            p.fixCol = playerCol;
            p.fixRow = playerRow;
            p.lingerTimer = 2;
          }
        }
      }
    }

    // Animation
    p.frameTimer += dt;
    const animSpeed = p.type === 'lanternjaw' && !p.hunting ? 0.15 : 0.12;
    if (p.frameTimer > animSpeed) {
      p.frameTimer = 0;
      if (p.type === 'lanternjaw') {
        if (p.hunting) {
          const base = p.dir === 'down' ? 0 : p.dir === 'up' ? 2 : p.dir === 'left' ? 4 : 6;
          p.frame = base + (p.frame % 2);
        } else {
          p.frame = 8 + ((p.frame - 8 + 1) % 8);
        }
      } else {
        const base = p.dir === 'down' ? 0 : p.dir === 'up' ? 2 : p.dir === 'left' ? 4 : 6;
        p.frame = base + (p.frame % 2);
      }
    }

    // Gloamfin ping
    if (p.type === 'gloamfin' && p.state !== 'den') {
      p.pingTimer += dt;
      // Check if within hearing range (silent)
      const tileDist = Math.abs(p.col - playerCol) + Math.abs(p.row - playerRow);
      const inHearing = tileDist <= 2;

      if (!inHearing && p.state !== 'den' && p.pingTimer >= p.pingCd) {
        p.pingTimer = 0;
        emitGloamfinPing(p, false);
      }
    }

    // Contact check
    const contactDist = TILE * 0.8;
    const cdist = Math.sqrt((px - p.x) ** 2 + (py - p.y) ** 2);
    if (cdist < contactDist) {
      handleDeath();
      return;
    }
  }
}

function emitGloamfinPing(p: Predator, isLost: boolean): void {
  if (simTime - p.lastPingTime < 3) return;
  p.lastPingTime = simTime;
  emitSonarWave(p.x, p.y, false, isLost);

  // Check if ping catches player
  const pc = Math.floor((p.x - MAZE_X) / TILE);
  const pr = Math.floor((p.y - MAZE_Y) / TILE);
  // The wave will expand and check; we'll do a quick check here
  // Actually the wave expansion handles this via the revealed map
  // But we need to detect when it reaches player
  // We'll add a callback mechanism
}

// Check sonar waves for Gloamfin ping catching player
function checkGloamfinPings(): void {
  for (const wave of sonarWaves) {
    if (wave.isPlayer) continue;
    // Find which gloamfin this belongs to
    const wc = Math.floor((wave.sourceX - MAZE_X) / TILE);
    const wr = Math.floor((wave.sourceY - MAZE_Y) / TILE);
    for (const p of predators) {
      if (p.type === 'gloamfin' && p.col === wc && p.row === wr) {
        // Check if player is in revealed set
        if (wave.revealed.has(`${playerCol},${playerRow}`)) {
          if (p.state !== 'chase') {
            p.state = 'chase';
            p.fixCol = playerCol;
            p.fixRow = playerRow;
            p.lingerTimer = 2;
            triggerPredatorDetection(p, p.x, p.y);
          }
        }
      }
    }
  }
}

function handleDeath(): void {
  lives--;
  sfxCaught();
  if (lives <= 0) {
    state = 'gameover';
  } else {
    resetAfterDeath();
  }
}

function updateInkClouds(dt: number): void {
  for (let i = inkClouds.length - 1; i >= 0; i--) {
    inkClouds[i].timer += dt;
    if (inkClouds[i].timer >= inkClouds[i].maxTime) {
      inkClouds.splice(i, 1);
    }
  }
}

// --- Rendering ---
function resize(): void {
  const scaleX = window.innerWidth / STAGE_W;
  const scaleY = window.innerHeight / STAGE_H;
  const scale = Math.min(scaleX, scaleY);
  canvas.width = STAGE_W;
  canvas.height = STAGE_H;
  canvas.style.width = `${Math.floor(STAGE_W * scale)}px`;
  canvas.style.height = `${Math.floor(STAGE_H * scale)}px`;
}

function drawRect(x: number, y: number, w: number, h: number, color: string): void {
  ctx.fillStyle = color;
  ctx.fillRect(x, y, w, h);
}

function drawCircle(x: number, y: number, r: number, color: string, alpha = 1): void {
  ctx.globalAlpha = alpha;
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.globalAlpha = 1;
}

function render(): void {
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
  ctx.imageSmoothingEnabled = false;
  ctx.fillStyle = COLORS.bg;
  ctx.fillRect(0, 0, STAGE_W, STAGE_H);

  if (state === 'title') {
    renderTitle();
    ctx.restore();
    return;
  }
  if (state === 'howto') {
    renderHowTo();
    ctx.restore();
    return;
  }
  if (state === 'gameover') {
    renderGameOver();
    ctx.restore();
    return;
  }

  // Render game
  renderMaze();
  renderInkClouds();
  renderPlankton();
  renderDrifters();
  renderPredators();
  renderSonarWaves();
  renderPlayer();
  renderFlareEffects();
  renderVisionCircle();
  renderHUD();

  if (state === 'countdown') {
    renderCountdown();
  }
  if (state === 'paused') {
    renderPause();
  }
  if (state === 'cleared') {
    renderCleared();
  }
  ctx.restore();
}

function renderMaze(): void {
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      const x = MAZE_X + c * TILE;
      const y = MAZE_Y + r * TILE;
      const tile = maze[r][c];
      const vis = tile.visibility;

      if (vis === 'unrevealed') {
        // Fog tile
        const fog = getSprite('trench-walls', 17);
        if (fog) {
          ctx.drawImage(fog, x, y, TILE, TILE);
        } else {
          drawRect(x, y, TILE, TILE, COLORS.bg);
        }
      } else if (tile.type === 'wall') {
        if (vis !== 'unrevealed') {
          // Wall autotile
          let mask = 0;
          if (r > 0 && maze[r - 1][c].type === 'wall') mask |= 1;
          if (c < COLS - 1 && maze[r][c + 1].type === 'wall') mask |= 2;
          if (r < ROWS - 1 && maze[r + 1][c].type === 'wall') mask |= 4;
          if (c > 0 && maze[r][c - 1].type === 'wall') mask |= 8;
          const wallSprite = getSprite('trench-walls', mask);
          if (wallSprite) {
            if (vis === 'remembered') {
              ctx.globalAlpha = 0.5;
            }
            ctx.drawImage(wallSprite, x, y, TILE, TILE);
            ctx.globalAlpha = 1;
          } else {
            drawRect(x, y, TILE, TILE, vis === 'remembered' ? '#0d1a28' : COLORS.wall);
          }
        }
      } else if (tile.type === 'gate') {
        const gateSprite = getSprite('trench-walls', 18);
        // Floor first
        const floorSprite = getSprite('trench-walls', 16);
        if (floorSprite) {
          if (vis === 'remembered') ctx.globalAlpha = 0.5;
          ctx.drawImage(floorSprite, x, y, TILE, TILE);
          ctx.globalAlpha = 1;
        }
        if (gateSprite) {
          if (vis === 'remembered') ctx.globalAlpha = 0.5;
          ctx.drawImage(gateSprite, x, y, TILE, TILE);
          ctx.globalAlpha = 1;
        }
      } else {
        // Open floor
        const floorSprite = getSprite('trench-walls', 16);
        if (floorSprite) {
          if (vis === 'remembered') ctx.globalAlpha = 0.5;
          ctx.drawImage(floorSprite, x, y, TILE, TILE);
          ctx.globalAlpha = 1;
        } else {
          drawRect(x, y, TILE, TILE, vis === 'remembered' ? '#061018' : COLORS.floor);
        }
      }
    }
  }
}

function renderPlayer(): void {
  const frameIdx = playerDir === 'down' ? (playerMoving ? (playerFrame === 0 ? 0 : 1) : 0) :
    playerDir === 'up' ? (playerMoving ? (playerFrame === 0 ? 2 : 3) : 2) :
    playerDir === 'left' ? (playerMoving ? (playerFrame === 0 ? 4 : 5) : 4) :
    (playerMoving ? (playerFrame === 0 ? 6 : 7) : 6);

  const sprite = getSprite('glimmerfin', frameIdx);
  if (sprite) {
    ctx.drawImage(sprite, playerX - TILE / 2, playerY - TILE / 2, TILE, TILE);
  }

  // Glow
  const glowR = 20 + brightness * 15;
  const grad = ctx.createRadialGradient(playerX, playerY, 0, playerX, playerY, glowR);
  grad.addColorStop(0, `rgba(70, 240, 224, ${0.15 + brightness * 0.1})`);
  grad.addColorStop(1, 'rgba(70, 240, 224, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(playerX - glowR, playerY - glowR, glowR * 2, glowR * 2);
}

function renderPlankton(): void {
  for (const p of plankton) {
    if (p.eaten) continue;
    if (maze[p.row][p.col].visibility === 'unrevealed') continue;
    const alpha = maze[p.row][p.col].visibility === 'lit' ? 1 : 0.4;
    const x = MAZE_X + (p.col + 0.5) * TILE;
    const y = MAZE_Y + (p.row + 0.5) * TILE;
    const pulse = Math.sin(simTime * 3 + p.col * 0.5 + p.row * 0.7) * 0.3 + 0.7;
    ctx.globalAlpha = alpha * pulse;
    ctx.fillStyle = COLORS.plankton;
    ctx.beginPath();
    ctx.arc(x, y, 3, 0, Math.PI * 2);
    ctx.fill();
    // Glow
    const grad = ctx.createRadialGradient(x, y, 0, x, y, 8);
    grad.addColorStop(0, `rgba(184, 245, 200, ${0.3 * alpha * pulse})`);
    grad.addColorStop(1, 'rgba(184, 245, 200, 0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(x, y, 8, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;
  }
}

function renderDrifters(): void {
  const R = 192 + 128 * brightness; // vision circle radius

  for (const d of drifters) {
    const dx = d.x;
    const dy = d.y;
    const dist = Math.sqrt((dx - playerX) ** 2 + (dy - playerY) ** 2);

    // Only show within vision circle (Kindle rule)
    if (dist > R) continue;

    // Draw amber bulb (always visible within circle)
    const bulbGrad = ctx.createRadialGradient(dx, dy - 4, 0, dx, dy - 4, 10);
    bulbGrad.addColorStop(0, 'rgba(255, 209, 102, 0.9)');
    bulbGrad.addColorStop(0.5, 'rgba(255, 209, 102, 0.4)');
    bulbGrad.addColorStop(1, 'rgba(255, 209, 102, 0)');
    ctx.fillStyle = bulbGrad;
    ctx.beginPath();
    ctx.arc(dx, dy - 4, 10, 0, Math.PI * 2);
    ctx.fill();

    // Draw body if lit (in light circle)
    const V = 96 + 64 * brightness;
    if (dist < V && hasLineOfSight(playerCol, playerRow, Math.floor((dx - MAZE_X) / TILE), Math.floor((dy - MAZE_Y) / TILE))) {
      const sprite = getSprite('drifter', d.frame);
      if (sprite) {
        ctx.drawImage(sprite, dx - TILE / 2, dy - TILE / 2, TILE, TILE);
      }
    }
  }
}

function renderPredators(): void {
  for (const p of predators) {
    if (p.state === 'den') continue;

    // Detection alert
    if (p.alertTimer > 0) {
      const alpha = p.alertTimer / 0.5;
      const alertR = (1 - alpha) * 60 + 20;
      ctx.globalAlpha = alpha * 0.6;
      ctx.fillStyle = p.alertColor;
      ctx.beginPath();
      ctx.arc(p.x, p.y, alertR, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;
    }

    // Check if predator is lit
    const V = 96 + 64 * brightness;
    const dist = Math.sqrt((p.x - playerX) ** 2 + (p.y - playerY) ** 2);
    const isInLight = dist < V && hasLineOfSight(playerCol, playerRow, p.col, p.row);
    const isLit = isInLight || p.alertTimer > 0;

    // Check sonar marks
    let isSonarMarked = false;
    for (const wave of sonarWaves) {
      if (wave.isPlayer && wave.revealed.has(`${p.col},${p.row}`)) {
        // Only non-amber-light entities
        if (p.type !== 'lanternjaw') {
          isSonarMarked = true;
        }
      }
    }

    if (!isLit && !isSonarMarked) continue; // Not visible

    const spriteDir = p.type === 'lanternjaw' ? 'lanternjaw' :
      p.type === 'gloamfin' ? 'gloamfin' : 'flarefish';

    const sprite = getSprite(spriteDir, p.frame);
    if (sprite) {
      if (!isLit && isSonarMarked) {
        ctx.globalAlpha = 0.5;
      }
      ctx.drawImage(sprite, p.x - TILE / 2, p.y - TILE / 2, TILE, TILE);
      ctx.globalAlpha = 1;
    }

    // Lanternjaw bulb (always visible)
    if (p.type === 'lanternjaw') {
      const distToPlayer = Math.sqrt((p.x - playerX) ** 2 + (p.y - playerY) ** 2);
      const R = 192 + 128 * brightness;
      if (distToPlayer <= R) {
        const bulbGrad = ctx.createRadialGradient(p.x, p.y - 4, 0, p.x, p.y - 4, 10);
        bulbGrad.addColorStop(0, 'rgba(255, 209, 102, 0.9)');
        bulbGrad.addColorStop(0.5, 'rgba(255, 209, 102, 0.4)');
        bulbGrad.addColorStop(1, 'rgba(255, 209, 102, 0)');
        ctx.fillStyle = bulbGrad;
        ctx.beginPath();
        ctx.arc(p.x, p.y - 4, 10, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }
}

function renderFlareEffects(): void {
  for (const p of predators) {
    if (p.type !== 'flarefish') continue;
    if (p.flareState === 'idle') continue;

    const frame = p.flareFrame;
    const sprite = getSprite('flare-bloom', frame);
    if (!sprite) continue;

    // Scale so frame 5 = 192px radius (sprite is 128x128, so scale to make radius 192)
    // Frame 5 should be ~384px diameter (192 radius * 2)
    // Sprite is 128px, so scale = 384/128 = 3
    let scale = 1;
    if (frame <= 2) scale = 1.5 + (frame / 2) * 1.5;
    else if (frame <= 5) scale = 2 + ((frame - 2) / 3) * 1;
    else scale = 3 - (frame - 6) * 0.5;

    const size = 128 * scale;
    ctx.globalCompositeOperation = 'screen';
    ctx.globalAlpha = p.flareState === 'fade' ? 0.4 : 0.8;
    ctx.drawImage(sprite, p.x - size / 2, p.y - size / 2, size, size);
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
  }
}

function renderSonarWaves(): void {
  for (const wave of sonarWaves) {
    const progress = Math.min(wave.timer / wave.maxTimer, 1);

    for (const [key, info] of wave.revealed) {
      const [cStr, rStr] = key.split(',');
      const c = parseInt(cStr);
      const r = parseInt(rStr);
      if (c < 0 || c >= COLS || r < 0 || r >= ROWS) continue;

      const tileX = MAZE_X + (c + 0.5) * TILE;
      const tileY = MAZE_Y + (r + 0.5) * TILE;

      // Calculate wave position within tile based on fromDir
      let cx = tileX;
      let cy = tileY;
      const waveOffset = ((wave.timer - info.time) / 0.3) * (TILE / 2);

      if (info.fromDir === 'up') { cy -= waveOffset; }
      else if (info.fromDir === 'down') { cy += waveOffset; }
      else if (info.fromDir === 'left') { cx -= waveOffset; }
      else if (info.fromDir === 'right') { cx += waveOffset; }

      const age = wave.timer - info.time;
      const alpha = Math.max(0, 0.8 - age * 0.6);

      ctx.globalAlpha = alpha;
      ctx.strokeStyle = wave.color;
      ctx.lineWidth = 2;

      // Draw arc facing direction of travel
      ctx.beginPath();
      const arcR = 8;
      if (info.fromDir === 'up') {
        ctx.arc(cx, cy + 4, arcR, Math.PI * 0.2, Math.PI * 0.8);
      } else if (info.fromDir === 'down') {
        ctx.arc(cx, cy - 4, arcR, -Math.PI * 0.8, -Math.PI * 0.2);
      } else if (info.fromDir === 'left') {
        ctx.arc(cx + 4, cy, arcR, -Math.PI * 0.3, Math.PI * 0.3);
      } else if (info.fromDir === 'right') {
        ctx.arc(cx - 4, cy, arcR, Math.PI * 0.7, Math.PI * 1.3);
      } else {
        ctx.arc(cx, cy, arcR, 0, Math.PI * 2);
      }
      ctx.stroke();

      // Glow
      const grad = ctx.createRadialGradient(cx, cy, 0, cx, cy, 12);
      const waveColor = wave.color;
      const rgbaColor = waveColor.startsWith('#')
        ? hexToRgba(waveColor, 0.3)
        : waveColor.replace(')', ', 0.3)').replace('rgb', 'rgba');
      grad.addColorStop(0, rgbaColor);
      grad.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(cx, cy, 12, 0, Math.PI * 2);
      ctx.fill();

      ctx.globalAlpha = 1;
    }
  }
}

function renderInkClouds(): void {
  for (const ink of inkClouds) {
    const alpha = 1 - ink.timer / ink.maxTime;
    const grad = ctx.createRadialGradient(ink.x, ink.y, 0, ink.x, ink.y, 80);
    grad.addColorStop(0, `rgba(11, 10, 31, ${0.8 * alpha})`);
    grad.addColorStop(0.7, `rgba(11, 10, 31, ${0.4 * alpha})`);
    grad.addColorStop(1, 'rgba(11, 10, 31, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(ink.x - 80, ink.y - 80, 160, 160);
  }
}

function renderVisionCircle(): void {
  const R = 192 + 128 * brightness;

  // Draw glow inside circle
  const grad = ctx.createRadialGradient(playerX, playerY, 0, playerX, playerY, R);
  grad.addColorStop(0, 'rgba(70, 240, 224, 0.03)');
  grad.addColorStop(0.8, 'rgba(70, 240, 224, 0.01)');
  grad.addColorStop(1, 'rgba(70, 240, 224, 0)');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(playerX, playerY, R, 0, Math.PI * 2);
  ctx.fill();

  // Clip everything beyond R to fog
  // We do this by drawing a mask
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, STAGE_W, STAGE_H);
  ctx.arc(playerX, playerY, R, 0, Math.PI * 2, true);
  ctx.fillStyle = COLORS.bg;
  ctx.fill();
  ctx.restore();
}

function renderHUD(): void {
  // Top strip background
  drawRect(0, 0, STAGE_W, 80, 'rgba(3, 6, 12, 0.85)');
  // Bottom strip
  drawRect(0, 656, STAGE_W, 64, 'rgba(3, 6, 12, 0.85)');

  // Score
  ctx.font = '48px monospace';
  ctx.fillStyle = COLORS.text;
  ctx.textAlign = 'left';
  ctx.fillText(`${score}`, 20, 55);

  // Mode label
  ctx.font = '16px monospace';
  ctx.fillStyle = COLORS.textDim;
  ctx.textAlign = 'right';
  ctx.fillText('KINDLE', STAGE_W - 20, 25);

  // Depth
  ctx.font = '16px monospace';
  ctx.fillStyle = COLORS.text;
  ctx.fillText(`DEPTH ${depth}`, STAGE_W - 20, 695);

  // Lives
  for (let i = 0; i < lives; i++) {
    const sprite = getSprite('glimmerfin', 4);
    if (sprite) {
      ctx.drawImage(sprite, 20 + i * 36, 668, 28, 28);
    } else {
      ctx.fillStyle = COLORS.player;
      ctx.beginPath();
      ctx.arc(34 + i * 36, 682, 8, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Sonar gauge
  const sonarReady = sonarCd <= 0;
  const sonarFill = sonarReady ? 1 : 1 - sonarCd / sonarCdMax;
  drawRect(STAGE_W / 2 - 80, 670, 60, 12, '#1a1a2e');
  drawRect(STAGE_W / 2 - 80, 670, 60 * sonarFill, 12, sonarReady ? COLORS.sonar : '#334');
  ctx.font = '10px monospace';
  ctx.fillStyle = COLORS.textDim;
  ctx.textAlign = 'center';
  ctx.fillText('SONAR', STAGE_W / 2 - 50, 666);

  // Ink gauge
  const inkReady = inkCd <= 0;
  const inkFill = inkReady ? 1 : 1 - inkCd / inkCdMax;
  drawRect(STAGE_W / 2 + 20, 670, 60, 12, '#1a1a2e');
  drawRect(STAGE_W / 2 + 20, 670, 60 * inkFill, 12, inkReady ? COLORS.ink : '#334');
  ctx.fillText('INK', STAGE_W / 2 + 50, 666);
}

function renderTitle(): void {
  drawRect(0, 0, STAGE_W, STAGE_H, COLORS.bg);

  // Dim trench background
  ctx.globalAlpha = 0.15;
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      if (maze[r][c].type === 'open') {
        drawRect(MAZE_X + c * TILE, MAZE_Y + r * TILE, TILE, TILE, COLORS.floor);
      }
    }
  }
  ctx.globalAlpha = 1;

  // Title
  ctx.font = '72px monospace';
  ctx.fillStyle = COLORS.player;
  ctx.textAlign = 'center';
  ctx.fillText('FATHOM', STAGE_W / 2, 220);

  // Tagline
  ctx.font = '24px monospace';
  ctx.fillStyle = COLORS.textDim;
  ctx.fillText('HUNT IN THE DARK', STAGE_W / 2, 270);

  // Menu
  const items = ['DIVE', 'HOW TO PLAY'];
  for (let i = 0; i < items.length; i++) {
    const y = 360 + i * 60;
    const selected = menuSelection === i;
    ctx.font = `${selected ? 'bold ' : ''}32px monospace`;
    ctx.fillStyle = selected ? COLORS.text : COLORS.textDim;
    ctx.fillText(items[i], STAGE_W / 2, y);
    if (selected) {
      ctx.fillStyle = COLORS.player;
      ctx.fillText('▶', STAGE_W / 2 - 120, y);
      ctx.fillText('◀', STAGE_W / 2 + 120, y);
    }
  }

  // Controls hint
  ctx.font = '14px monospace';
  ctx.fillStyle = COLORS.textDim;
  ctx.fillText('↑↓ SELECT  •  ENTER CONFIRM  •  M TOGGLE MUTE', STAGE_W / 2, STAGE_H - 30);
}

function renderHowTo(): void {
  drawRect(0, 0, STAGE_W, STAGE_H, COLORS.bg);

  ctx.font = '36px monospace';
  ctx.fillStyle = COLORS.text;
  ctx.textAlign = 'center';
  ctx.fillText('HOW TO PLAY', STAGE_W / 2, 60);

  const pages: string[][] = [
    [
      'CONTROLS',
      '',
      'ARROWS / WASD  —  MOVE',
      'SPACE  —  SONAR PULSE',
      'SHIFT  —  INK CLOUD',
      'ESC / P  —  PAUSE',
    ],
    [
      'THE PREDATORS',
      '',
      'LANTERNJAW (amber) — hunts your LIGHT',
      '  Counter: go dim, drop ink',
      '',
      'GLOAMFIN (violet) — hunts your SOUND',
      '  Counter: cut corners, break fix',
      '',
      'FLAREFISH (orange) — hunts in its FLARE',
      '  Counter: stay out of flare radius',
    ],
    [
      'SENSING',
      '',
      'Your light reveals straight lines only.',
      'Walls cast shadows.',
      '',
      'Sonar bends around corners.',
      'It reveals the maze but alerts',
      'the Gloamfin if it hears you.',
      '',
      'Eat to brighten — but brightness',
      'also draws the Lanternjaw.',
    ],
  ];

  const page = pages[Math.min(howtoPage, pages.length - 1)];
  ctx.font = '20px monospace';
  ctx.fillStyle = COLORS.text;
  ctx.textAlign = 'center';
  for (let i = 0; i < page.length; i++) {
    ctx.fillStyle = page[i] === '' ? COLORS.bg :
      page[i].startsWith('LANTERNJAW') || page[i].startsWith('GLOAMFIN') || page[i].startsWith('FLAREFISH') ?
        (page[i].includes('amber') ? COLORS.lanternjaw : page[i].includes('violet') ? COLORS.gloamfin : COLORS.flarefish) :
        COLORS.text;
    ctx.fillText(page[i], STAGE_W / 2, 130 + i * 35);
  }

  ctx.font = '16px monospace';
  ctx.fillStyle = COLORS.textDim;
  ctx.fillText(`${howtoPage + 1} / ${pages.length}`, STAGE_W / 2, STAGE_H - 60);
  ctx.fillText('← → NAVIGATE  •  ESC BACK', STAGE_W / 2, STAGE_H - 35);
}

function renderGameOver(): void {
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
  // Solid background
  ctx.fillStyle = '#03060c';
  ctx.fillRect(0, 0, STAGE_W, STAGE_H);

  ctx.font = '56px monospace';
  ctx.fillStyle = COLORS.flarefish;
  ctx.textAlign = 'center';
  ctx.fillText('GAME OVER', STAGE_W / 2, 250);

  ctx.font = '28px monospace';
  ctx.fillStyle = COLORS.text;
  ctx.fillText(`SCORE: ${score}`, STAGE_W / 2, 330);
  ctx.fillText(`DEPTH: ${depth}`, STAGE_W / 2, 370);

  const items = ['PLAY AGAIN', 'MENU'];
  for (let i = 0; i < items.length; i++) {
    const y = 450 + i * 60;
    const selected = menuSelection === i;
    ctx.font = `${selected ? 'bold ' : ''}28px monospace`;
    ctx.fillStyle = selected ? COLORS.text : COLORS.textDim;
    ctx.fillText(items[i], STAGE_W / 2, y);
    if (selected) {
      ctx.fillStyle = COLORS.player;
      ctx.fillText('▶', STAGE_W / 2 - 100, y);
      ctx.fillText('◀', STAGE_W / 2 + 100, y);
    }
  }
  ctx.restore();
}

function renderCountdown(): void {
  ctx.font = '64px monospace';
  ctx.fillStyle = COLORS.text;
  ctx.textAlign = 'center';
  const num = Math.ceil(countdownTimer);
  ctx.fillText(`DIVE IN ${num}`, STAGE_W / 2, STAGE_H / 2);
}

function renderPause(): void {
  drawRect(0, 0, STAGE_W, STAGE_H, 'rgba(3, 6, 12, 0.7)');

  ctx.font = '48px monospace';
  ctx.fillStyle = COLORS.text;
  ctx.textAlign = 'center';
  ctx.fillText('PAUSED', STAGE_W / 2, 250);

  const items = ['RESUME', 'RESTART', 'QUIT TO MENU'];
  for (let i = 0; i < items.length; i++) {
    const y = 330 + i * 50;
    const selected = menuSelection === i;
    ctx.font = `${selected ? 'bold ' : ''}28px monospace`;
    ctx.fillStyle = selected ? COLORS.text : COLORS.textDim;
    ctx.fillText(items[i], STAGE_W / 2, y);
    if (selected) {
      ctx.fillStyle = COLORS.player;
      ctx.fillText('▶', STAGE_W / 2 - 100, y);
      ctx.fillText('◀', STAGE_W / 2 + 100, y);
    }
  }
}

function renderCleared(): void {
  ctx.font = '48px monospace';
  ctx.fillStyle = COLORS.plankton;
  ctx.textAlign = 'center';
  ctx.fillText(`DEPTH ${depth} CLEARED`, STAGE_W / 2, STAGE_H / 2);
}

// --- Input ---
const keys: Record<string, boolean> = {};

window.addEventListener('keydown', (e) => {
  if (keys[e.key]) return;
  keys[e.key] = true;
  ensureAudio();
  handleKeyDown(e.key);
  e.preventDefault();
});

window.addEventListener('keyup', (e) => {
  keys[e.key] = false;
  e.preventDefault();
});

function handleKeyDown(key: string): void {
  if (state === 'title') {
    if (key === 'ArrowUp' || key === 'w' || key === 'W') {
      menuSelection = (menuSelection - 1 + 2) % 2;
    } else if (key === 'ArrowDown' || key === 's' || key === 'S') {
      menuSelection = (menuSelection + 1) % 2;
    } else if (key === 'Enter' || key === ' ') {
      if (menuSelection === 0) {
        initGame();
        countdownTimer = 3;
        state = 'countdown';
        sfxCountdown();
      } else {
        howtoPage = 0;
        state = 'howto';
      }
    }
  } else if (state === 'howto') {
    if (key === 'ArrowRight' || key === 'd' || key === 'D') {
      howtoPage = Math.min(howtoPage + 1, 2);
    } else if (key === 'ArrowLeft' || key === 'a' || key === 'A') {
      howtoPage = Math.max(howtoPage - 1, 0);
    } else if (key === 'Escape') {
      state = 'title';
    }
  } else if (state === 'gameover') {
    if (key === 'ArrowUp' || key === 'w' || key === 'W') {
      menuSelection = (menuSelection - 1 + 2) % 2;
    } else if (key === 'ArrowDown' || key === 's' || key === 'S') {
      menuSelection = (menuSelection + 1) % 2;
    } else if (key === 'Enter' || key === ' ') {
      if (menuSelection === 0) {
        initGame();
        countdownTimer = 3;
        state = 'countdown';
        sfxCountdown();
      } else {
        state = 'title';
        menuSelection = 0;
      }
    }
  } else if (state === 'playing') {
    if (key === 'ArrowUp' || key === 'w' || key === 'W') desiredDir = 'up';
    else if (key === 'ArrowDown' || key === 's' || key === 'S') desiredDir = 'down';
    else if (key === 'ArrowLeft' || key === 'a' || key === 'A') desiredDir = 'left';
    else if (key === 'ArrowRight' || key === 'd' || key === 'D') desiredDir = 'right';
    else if (key === ' ' && sonarCd <= 0) {
      sonarCd = sonarCdMax;
      emitSonarWave(playerX, playerY, true);
    } else if (key === 'Shift' && inkCd <= 0) {
      inkCd = inkCdMax;
      inkClouds.push({ x: playerX, y: playerY, timer: 0, maxTime: 3 });
      sfxInk();
    } else if (key === 'Escape' || key === 'p' || key === 'P') {
      prevGameState = 'playing';
      state = 'paused';
      menuSelection = 0;
    }
  } else if (state === 'paused') {
    if (key === 'ArrowUp' || key === 'w' || key === 'W') menuSelection = (menuSelection - 1 + 3) % 3;
    else if (key === 'ArrowDown' || key === 's' || key === 'S') menuSelection = (menuSelection + 1) % 3;
    else if (key === 'Enter' || key === ' ') {
      if (menuSelection === 0) { state = prevGameState || 'playing'; }
      else if (menuSelection === 1) { initGame(false); countdownTimer = 3; state = 'countdown'; }
      else { state = 'title'; menuSelection = 0; }
    } else if (key === 'Escape') {
      state = prevGameState || 'playing';
    }
  } else if (state === 'countdown') {
    // Skip countdown
  }
}

// --- Main Loop ---
function gameLoop(timestamp: number): void {
  if (lastFrameTime === 0) lastFrameTime = timestamp;
  const frameDt = Math.min((timestamp - lastFrameTime) / 1000, 0.05);
  lastFrameTime = timestamp;

  dtAccum += frameDt;

  while (dtAccum >= SIM_STEP) {
    simTime += SIM_STEP;
    update(SIM_STEP);
    dtAccum -= SIM_STEP;
  }

  render();
  requestAnimationFrame(gameLoop);
}

function update(dt: number): void {
  if (state === 'countdown') {
    countdownTimer -= dt;
    if (countdownTimer <= 0) {
      state = 'playing';
    }
    if (Math.ceil(countdownTimer) !== Math.ceil(countdownTimer + dt)) {
      sfxCountdown();
    }
    return;
  }

  if (state === 'cleared') {
    clearedTimer -= dt;
    if (clearedTimer <= 0) {
      depth++;
      initGame(true);
      countdownTimer = 3;
      state = 'countdown';
      sfxDescend();
    }
    return;
  }

  if (state !== 'playing') return;

  updatePlayer(dt);
  updateDrifters(dt);
  updatePredators(dt);
  updateInkClouds(dt);
  updateSonarWaves(dt);
  checkGloamfinPings();
}

// --- Init ---
function init(): void {
  canvas = document.getElementById('gameCanvas') as HTMLCanvasElement;
  ctx = canvas.getContext('2d')!;

  resize();
  window.addEventListener('resize', resize);

  // Generate initial maze for title background
  generateMaze();

  loadAssets().then(() => {
    requestAnimationFrame(gameLoop);
  });
}

init();
