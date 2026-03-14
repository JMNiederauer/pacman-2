const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');

canvas.width = 640;
canvas.height = 640;

// ─── Constants ────────────────────────────────────────────────────────────────

const TILE_SIZE = 32;
const HALF_TILE = TILE_SIZE / 2;
const ROWS = 20;
const COLS = 20;

const PELLET_SCORE      = 10;
const POWER_SCORE       = 50;
const GHOST_SCORE       = 200;
const FRIGHTENED_FRAMES = 300; // ~5 s at 60 fps
const FLASH_START       = 90;  // ghost starts flashing when timer drops below this

// ─── Game state ───────────────────────────────────────────────────────────────

const STATE = Object.freeze({ MENU: 'menu', PLAYING: 'playing', PAUSED: 'paused', GAME_OVER: 'gameover', WIN: 'win' });

let gameState   = STATE.MENU;
let score       = 0;
let lives       = 3;
let highScore   = parseInt(localStorage.getItem('pacmanHS') || '0');
let totalPellets  = 0;
let pelletsEaten  = 0;
let frightenedTimer = 0;
let animFrame   = 0;

// Cached DOM refs
const scoreEl     = document.getElementById('score');
const livesEl     = document.getElementById('lives');
const highScoreEl = document.getElementById('highscore');

// ─── Audio ────────────────────────────────────────────────────────────────────

const eatSound   = new Audio('eat-food.wav');
const fruitSound = new Audio('fruit.wav');
const deathSound = new Audio('death.wav');
const introMusic = new Audio('intro.mp3');

introMusic.loop    = true;
eatSound.volume    = 0.4;
deathSound.volume  = 0.6;
fruitSound.volume  = 0.7;

// ─── Level map ────────────────────────────────────────────────────────────────
// 0 = wall | 1 = pellet | 2 = empty (eaten) | 3 = power pellet

const LEVEL_MAP = [
  '00000000000000000000',
  '03111111111111111130',
  '01000100010001000110',
  '01111111111111111110',
  '01000100010001000110',
  '01111111111111111110',
  '01000100010001000110',
  '01111111111111111110',
  '01111100111001111010',
  '01111100111001111010',
  '01111111111111111110',
  '01000100010001000110',
  '01111111111111111110',
  '01000100010001000110',
  '01111111111111111110',
  '01000100010001000110',
  '01111111111111111110',
  '01111111111111111110',
  '03111111111111111130',
  '00000000000000000000',
];

let mapGrid = [];

function initMap() {
  totalPellets = 0;
  pelletsEaten = 0;
  mapGrid = LEVEL_MAP.map(row =>
    row.split('').map(ch => {
      const v = parseInt(ch);
      if (v === 1 || v === 3) totalPellets++;
      return v;
    })
  );
}

// ─── Directions ───────────────────────────────────────────────────────────────

const DIRS = {
  UP:    { x:  0, y: -1 },
  DOWN:  { x:  0, y:  1 },
  LEFT:  { x: -1, y:  0 },
  RIGHT: { x:  1, y:  0 },
  NONE:  { x:  0, y:  0 },
};
const DIR_LIST = [DIRS.UP, DIRS.DOWN, DIRS.LEFT, DIRS.RIGHT];

// ─── Entity (base class) ──────────────────────────────────────────────────────

class Entity {
  constructor(x, y, speed) {
    this.x       = x;
    this.y       = y;
    this.speed   = speed;
    this.dir     = { ...DIRS.NONE };
    this.nextDir = { ...DIRS.NONE };
  }

  // Check 4 corners of bounding box (with small inset margin)
  collidesWithWall(x, y) {
    const m = 2;
    return [
      [x + m,             y + m            ],
      [x + TILE_SIZE - m, y + m            ],
      [x + m,             y + TILE_SIZE - m],
      [x + TILE_SIZE - m, y + TILE_SIZE - m],
    ].some(([cx, cy]) => {
      const col = Math.floor(cx / TILE_SIZE);
      const row = Math.floor(cy / TILE_SIZE);
      return row < 0 || row >= ROWS || col < 0 || col >= COLS || mapGrid[row][col] === 0;
    });
  }

  update() {
    // Apply queued direction when it's safe
    const qx = this.x + this.nextDir.x * this.speed;
    const qy = this.y + this.nextDir.y * this.speed;
    if (!this.collidesWithWall(qx, qy)) {
      this.dir = { ...this.nextDir };
    }
    // Move in current direction
    const nx = this.x + this.dir.x * this.speed;
    const ny = this.y + this.dir.y * this.speed;
    if (!this.collidesWithWall(nx, ny)) {
      this.x = nx;
      this.y = ny;
    }
  }
}

// ─── Pacman ───────────────────────────────────────────────────────────────────

class Pacman extends Entity {
  constructor(x, y) {
    super(x, y, 2);
    this.mouthAngle = 0.25;
    this.mouthDir   = -1; // -1 = closing, 1 = opening
  }

  update() {
    super.update();
    // Animate mouth
    this.mouthAngle += 0.04 * this.mouthDir;
    if (this.mouthAngle >= 0.25) this.mouthDir = -1;
    if (this.mouthAngle <= 0.01) this.mouthDir =  1;
  }

  draw() {
    const cx = this.x + HALF_TILE;
    const cy = this.y + HALF_TILE;
    const r  = HALF_TILE - 2;

    // Rotate to face movement direction
    let rot = 0;
    if      (this.dir.x === -1) rot =  Math.PI;
    else if (this.dir.y === -1) rot = -Math.PI / 2;
    else if (this.dir.y ===  1) rot =  Math.PI / 2;

    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(rot);
    ctx.fillStyle = '#FFD700';
    ctx.beginPath();
    ctx.arc(0, 0, r, this.mouthAngle * Math.PI, (2 - this.mouthAngle) * Math.PI);
    ctx.lineTo(0, 0);
    ctx.fill();
    ctx.restore();
  }
}

// ─── Ghost ────────────────────────────────────────────────────────────────────

class Ghost extends Entity {
  /**
   * aiType:
   *   0 = direct chase (Blinky / Red)
   *   1 = predictive – targets 4 tiles ahead of Pacman (Pinky / Pink)
   *   2 = semi-random – 40 % chance of random turn (Inky / Cyan)
   *   3 = fully random (Clyde / Orange)
   */
  constructor(x, y, color, aiType) {
    super(x, y, 1.5);
    this.color   = color;
    this.aiType  = aiType;
    this.frightened = false;
    this.spawnX  = x;
    this.spawnY  = y;
    // Start with a random direction; AI takes over on first wall hit
    this.dir = DIR_LIST[Math.floor(Math.random() * 4)];
  }

  // Valid directions (prefers not to reverse, falls back if necessary)
  validDirs() {
    const rev = { x: -this.dir.x, y: -this.dir.y };
    const fwd = DIR_LIST.filter(d => {
      if (d.x === rev.x && d.y === rev.y) return false;
      return !this.collidesWithWall(this.x + d.x * TILE_SIZE, this.y + d.y * TILE_SIZE);
    });
    if (fwd.length) return fwd;
    return DIR_LIST.filter(d =>
      !this.collidesWithWall(this.x + d.x * TILE_SIZE, this.y + d.y * TILE_SIZE)
    );
  }

  chooseDirection() {
    const options = this.validDirs();
    if (!options.length) return;

    if (this.frightened) {
      // Flee: pick the direction farthest from Pacman
      let best = options[0], maxDist = -Infinity;
      for (const d of options) {
        const dist = Math.hypot(
          this.x + d.x * TILE_SIZE - pacman.x,
          this.y + d.y * TILE_SIZE - pacman.y
        );
        if (dist > maxDist) { maxDist = dist; best = d; }
      }
      this.dir = best;
      return;
    }

    // Chase logic
    let targetX = pacman.x;
    let targetY = pacman.y;

    if (this.aiType === 1) {
      // Predictive: target 4 tiles ahead of Pacman
      targetX = pacman.x + pacman.dir.x * TILE_SIZE * 4;
      targetY = pacman.y + pacman.dir.y * TILE_SIZE * 4;
    } else if (this.aiType === 2 && Math.random() < 0.4) {
      this.dir = options[Math.floor(Math.random() * options.length)];
      return;
    } else if (this.aiType === 3) {
      this.dir = options[Math.floor(Math.random() * options.length)];
      return;
    }

    // Move toward target
    let best = options[0], minDist = Infinity;
    for (const d of options) {
      const dist = Math.hypot(
        this.x + d.x * TILE_SIZE - targetX,
        this.y + d.y * TILE_SIZE - targetY
      );
      if (dist < minDist) { minDist = dist; best = d; }
    }
    this.dir = best;
  }

  update() {
    const nx = this.x + this.dir.x * this.speed;
    const ny = this.y + this.dir.y * this.speed;
    if (this.collidesWithWall(nx, ny)) {
      this.chooseDirection();
    } else {
      this.x = nx;
      this.y = ny;
    }
  }

  draw() {
    const cx     = this.x + HALF_TILE;
    const cy     = this.y + HALF_TILE - 2; // slightly higher center
    const r      = HALF_TILE - 2;
    const bottom = cy + r;

    // Frightened flash: alternate white/blue when timer is low
    let bodyColor = this.color;
    if (this.frightened) {
      bodyColor = (frightenedTimer < FLASH_START && Math.floor(animFrame / 8) % 2 === 0)
        ? 'white'
        : '#1a1aff';
    }

    // ── Body ──
    ctx.fillStyle = bodyColor;
    ctx.beginPath();
    ctx.arc(cx, cy, r, Math.PI, 0); // upper half-circle
    ctx.lineTo(cx + r, bottom);     // right side
    // Wavy hem (3 bumps)
    const waveW = (r * 2) / 3;
    for (let i = 0; i < 3; i++) {
      const x1  = cx + r - (i + 1) * waveW;
      const cpX = cx + r - i * waveW - waveW / 2;
      const cpY = i % 2 === 0 ? bottom - 6 : bottom + 1;
      ctx.quadraticCurveTo(cpX, cpY, x1, bottom);
    }
    ctx.closePath();
    ctx.fill();

    // ── Eyes ──
    if (!this.frightened) {
      // White sclera
      ctx.fillStyle = 'white';
      ctx.beginPath();
      ctx.ellipse(cx - r * 0.35, cy - r * 0.1, r * 0.22, r * 0.30, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.ellipse(cx + r * 0.35, cy - r * 0.1, r * 0.22, r * 0.30, 0, 0, Math.PI * 2);
      ctx.fill();
      // Pupils following movement direction
      ctx.fillStyle = '#0044ff';
      const pd = { x: this.dir.x * 3, y: this.dir.y * 3 };
      ctx.beginPath();
      ctx.arc(cx - r * 0.35 + pd.x, cy - r * 0.1 + pd.y, r * 0.13, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.arc(cx + r * 0.35 + pd.x, cy - r * 0.1 + pd.y, r * 0.13, 0, Math.PI * 2);
      ctx.fill();
    } else {
      // Frightened: X-eyes
      ctx.strokeStyle = 'white';
      ctx.lineWidth = 2;
      const ey = cy - r * 0.1;
      const er = r * 0.20;
      [cx - r * 0.35, cx + r * 0.35].forEach(ex => {
        ctx.beginPath();
        ctx.moveTo(ex - er, ey - er); ctx.lineTo(ex + er, ey + er);
        ctx.moveTo(ex + er, ey - er); ctx.lineTo(ex - er, ey + er);
        ctx.stroke();
      });
    }
  }
}

// ─── Entity instances ─────────────────────────────────────────────────────────

let pacman;
let ghosts;

function createEntities() {
  pacman = new Pacman(TILE_SIZE, TILE_SIZE);
  ghosts = [
    new Ghost(10 * TILE_SIZE, 10 * TILE_SIZE, '#FF0000', 0), // Red    – direct chase
    new Ghost( 9 * TILE_SIZE, 10 * TILE_SIZE, '#FFB8FF', 1), // Pink   – predictive
    new Ghost(10 * TILE_SIZE,  9 * TILE_SIZE, '#00FFFF', 2), // Cyan   – semi-random
    new Ghost( 9 * TILE_SIZE,  9 * TILE_SIZE, '#FFB852', 3), // Orange – random
  ];
}

// ─── Map rendering ────────────────────────────────────────────────────────────

function drawMap() {
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      const cell = mapGrid[r][c];
      const px = c * TILE_SIZE;
      const py = r * TILE_SIZE;

      if (cell === 0) {
        // Wall
        ctx.fillStyle = '#00008B';
        ctx.fillRect(px, py, TILE_SIZE, TILE_SIZE);
        ctx.strokeStyle = '#0000ee';
        ctx.lineWidth = 1;
        ctx.strokeRect(px + 0.5, py + 0.5, TILE_SIZE - 1, TILE_SIZE - 1);
      } else {
        // Corridor
        ctx.fillStyle = '#000';
        ctx.fillRect(px, py, TILE_SIZE, TILE_SIZE);
      }

      if (cell === 1) {
        // Regular pellet
        ctx.fillStyle = '#ffb8ae';
        ctx.beginPath();
        ctx.arc(px + HALF_TILE, py + HALF_TILE, 3, 0, Math.PI * 2);
        ctx.fill();
      } else if (cell === 3) {
        // Power pellet – pulsing
        const pulse = 5 + Math.sin(animFrame * 0.12) * 2;
        ctx.fillStyle = '#ffb8ae';
        ctx.beginPath();
        ctx.arc(px + HALF_TILE, py + HALF_TILE, pulse, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }
}

// ─── Input ────────────────────────────────────────────────────────────────────

document.addEventListener('keydown', e => {
  if (gameState === STATE.MENU || gameState === STATE.GAME_OVER || gameState === STATE.WIN) {
    if (e.code === 'Enter' || e.code === 'Space') { e.preventDefault(); startGame(); }
    return;
  }
  if (e.code === 'KeyP' || e.code === 'Escape') { e.preventDefault(); togglePause(); return; }
  if (gameState !== STATE.PLAYING) return;

  switch (e.code) {
    case 'ArrowUp':    case 'KeyW': pacman.nextDir = { ...DIRS.UP    }; e.preventDefault(); break;
    case 'ArrowDown':  case 'KeyS': pacman.nextDir = { ...DIRS.DOWN  }; e.preventDefault(); break;
    case 'ArrowLeft':  case 'KeyA': pacman.nextDir = { ...DIRS.LEFT  }; e.preventDefault(); break;
    case 'ArrowRight': case 'KeyD': pacman.nextDir = { ...DIRS.RIGHT }; e.preventDefault(); break;
  }
});

// ─── Gameplay ─────────────────────────────────────────────────────────────────

function eatFood() {
  const col  = Math.floor((pacman.x + HALF_TILE) / TILE_SIZE);
  const row  = Math.floor((pacman.y + HALF_TILE) / TILE_SIZE);
  const cell = mapGrid[row]?.[col];

  if (cell === 1) {
    mapGrid[row][col] = 2;
    score += PELLET_SCORE;
    pelletsEaten++;
    eatSound.currentTime = 0;
    eatSound.play().catch(() => {});
    updateHUD();
  } else if (cell === 3) {
    mapGrid[row][col] = 2;
    score += POWER_SCORE;
    pelletsEaten++;
    frightenedTimer = FRIGHTENED_FRAMES;
    ghosts.forEach(g => {
      g.frightened = true;
      // Reverse direction on power-up (classic Pac-Man behaviour)
      g.dir = { x: -g.dir.x, y: -g.dir.y };
    });
    fruitSound.play().catch(() => {});
    updateHUD();
  }

  if (pelletsEaten >= totalPellets) {
    setGameState(STATE.WIN);
  }
}

function checkCollisions() {
  ghosts.forEach(g => {
    const dx = (pacman.x + HALF_TILE) - (g.x + HALF_TILE);
    const dy = (pacman.y + HALF_TILE) - (g.y + HALF_TILE);
    if (Math.hypot(dx, dy) < TILE_SIZE * 0.8) {
      if (g.frightened) {
        score += GHOST_SCORE;
        g.frightened = false;
        g.x = g.spawnX;
        g.y = g.spawnY;
        updateHUD();
      } else {
        loseLife();
      }
    }
  });
}

function loseLife() {
  lives--;
  deathSound.play().catch(() => {});
  updateHUD();
  if (lives <= 0) {
    setGameState(STATE.GAME_OVER);
  } else {
    resetPositions();
  }
}

function resetPositions() {
  pacman.x       = TILE_SIZE;
  pacman.y       = TILE_SIZE;
  pacman.dir     = { ...DIRS.NONE };
  pacman.nextDir = { ...DIRS.NONE };
  ghosts.forEach(g => {
    g.x = g.spawnX;
    g.y = g.spawnY;
    g.frightened = false;
  });
  frightenedTimer = 0;
}

// ─── HUD ──────────────────────────────────────────────────────────────────────

function updateHUD() {
  scoreEl.textContent    = `Pontuação: ${score}`;
  livesEl.textContent    = `Vidas: ${lives}`;
  if (highScoreEl) highScoreEl.textContent = `Recorde: ${highScore}`;
}

// ─── Overlay screens ──────────────────────────────────────────────────────────

function drawOverlay(title, subtitle, hint = 'Pressione ENTER ou ESPAÇO para jogar') {
  ctx.fillStyle = 'rgba(0,0,0,0.75)';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.textAlign = 'center';

  ctx.fillStyle = '#FFD700';
  ctx.font = 'bold 52px Arial';
  ctx.fillText(title, canvas.width / 2, canvas.height / 2 - 50);

  ctx.fillStyle = '#fff';
  ctx.font = '26px Arial';
  ctx.fillText(subtitle, canvas.width / 2, canvas.height / 2 + 10);

  ctx.fillStyle = '#aaa';
  ctx.font = '18px Arial';
  ctx.fillText(hint, canvas.width / 2, canvas.height / 2 + 60);
}

function drawPauseScreen() {
  ctx.fillStyle = 'rgba(0,0,0,0.6)';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.textAlign = 'center';
  ctx.fillStyle = '#fff';
  ctx.font = 'bold 52px Arial';
  ctx.fillText('PAUSADO', canvas.width / 2, canvas.height / 2);
  ctx.fillStyle = '#aaa';
  ctx.font = '22px Arial';
  ctx.fillText('P ou ESC para continuar', canvas.width / 2, canvas.height / 2 + 50);
}

// ─── Game state management ────────────────────────────────────────────────────

function setGameState(state) {
  gameState = state;
  if (state === STATE.GAME_OVER || state === STATE.WIN) {
    if (score > highScore) {
      highScore = score;
      localStorage.setItem('pacmanHS', highScore);
      updateHUD();
    }
    introMusic.pause();
  }
}

function togglePause() {
  if (gameState === STATE.PLAYING) setGameState(STATE.PAUSED);
  else if (gameState === STATE.PAUSED) setGameState(STATE.PLAYING);
}

function startGame() {
  score = 0;
  lives = 3;
  frightenedTimer = 0;
  animFrame = 0;
  initMap();
  createEntities();
  updateHUD();
  setGameState(STATE.PLAYING);
  introMusic.currentTime = 0;
  introMusic.play().catch(() => {});
}

// ─── Main game loop ───────────────────────────────────────────────────────────

function gameLoop() {
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  animFrame++;

  switch (gameState) {
    case STATE.MENU:
      drawMap();
      pacman.draw();
      ghosts.forEach(g => g.draw());
      drawOverlay('PAC-MAN', `Recorde: ${highScore}`);
      break;

    case STATE.PLAYING:
      if (frightenedTimer > 0) {
        frightenedTimer--;
        if (frightenedTimer === 0) ghosts.forEach(g => (g.frightened = false));
      }
      pacman.update();
      ghosts.forEach(g => g.update());
      eatFood();
      checkCollisions();
      drawMap();
      pacman.draw();
      ghosts.forEach(g => g.draw());
      break;

    case STATE.PAUSED:
      drawMap();
      pacman.draw();
      ghosts.forEach(g => g.draw());
      drawPauseScreen();
      break;

    case STATE.GAME_OVER:
      drawMap();
      drawOverlay('FIM DE JOGO', `Pontuação: ${score}  |  Recorde: ${highScore}`);
      break;

    case STATE.WIN:
      drawMap();
      drawOverlay('VOCÊ VENCEU!', `Pontuação: ${score}`, 'Pressione ENTER para jogar novamente');
      break;
  }

  requestAnimationFrame(gameLoop);
}

// ─── Bootstrap ────────────────────────────────────────────────────────────────

initMap();
createEntities();
updateHUD();
gameLoop();
