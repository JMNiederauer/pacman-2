const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');

canvas.width = 640;
canvas.height = 640;

const TILE_SIZE = 32;
const ROWS = 20;
const COLS = 20;

let score = 0;
let lives = 3;

// Sons
const eatSound = new Audio('assets/audio/eat-food.wav');
const fruitSound = new Audio('assets/audio/fruit.wav');
const deathSound = new Audio('assets/audio/death.wav');

// Mapa
const LEVEL_MAP = [
  "00000000000000000000",
  "01111111111111111110",
  "01000100010001000110",
  "01111111111111111110",
  "01000100010001000110",
  "01111111111111111110",
  "01000100010001000110",
  "01111111111111111110",
  "01111100111001111010",
  "01111100111001111010",
  "01111111111111111110",
  "01000100010001000110",
  "01111111111111111110",
  "01000100010001000110",
  "01111111111111111110",
  "01000100010001000110",
  "01111111111111111110",
  "01111111111111111110",
  "01111111111111111110",
  "00000000000000000000"
];

let mapGrid = [];

for (let r = 0; r < ROWS; r++) {
  mapGrid[r] = LEVEL_MAP[r].split('').map(x => parseInt(x));
}

class Entity {
  constructor(x, y, speed = 2) {
    this.x = x;
    this.y = y;
    this.speed = speed;
    this.dir = { x: 0, y: 0 };
    this.nextDir = { x: 0, y: 0 };
  }

  collidesWithWall(x, y) {
    const col = Math.floor(x / TILE_SIZE);
    const row = Math.floor(y / TILE_SIZE);
    return (
      row < 0 || row >= ROWS || col < 0 || col >= COLS || mapGrid[row][col] === 0
    );
  }

  update() {
    const nextX = this.x + this.nextDir.x * this.speed;
    const nextY = this.y + this.nextDir.y * this.speed;

    if (!this.collidesWithWall(nextX, nextY)) {
      this.dir = { ...this.nextDir };
    }

    const futureX = this.x + this.dir.x * this.speed;
    const futureY = this.y + this.dir.y * this.speed;

    if (!this.collidesWithWall(futureX, futureY)) {
      this.x = futureX;
      this.y = futureY;
    }
  }
}

class Pacman extends Entity {
  draw() {
    ctx.fillStyle = 'yellow';
    ctx.beginPath();
    ctx.arc(this.x + TILE_SIZE / 2, this.y + TILE_SIZE / 2, TILE_SIZE / 2 - 2, 0.25 * Math.PI, 1.75 * Math.PI);
    ctx.lineTo(this.x + TILE_SIZE / 2, this.y + TILE_SIZE / 2);
    ctx.fill();
  }
}

class Ghost extends Entity {
  constructor(x, y, color) {
    super(x, y, 1.5);
    this.color = color;
    this.changeDirection();
  }

  changeDirection() {
    const directions = [
      { x: 0, y: -1 },
      { x: 0, y: 1 },
      { x: -1, y: 0 },
      { x: 1, y: 0 }
    ];
    this.dir = directions[Math.floor(Math.random() * directions.length)];
  }

  update() {
    const nextX = this.x + this.dir.x * this.speed;
    const nextY = this.y + this.dir.y * this.speed;

    if (this.collidesWithWall(nextX, nextY)) {
      this.changeDirection();
    } else {
      this.x = nextX;
      this.y = nextY;
    }
  }

  draw() {
    ctx.fillStyle = this.color;
    ctx.beginPath();
    ctx.arc(this.x + TILE_SIZE / 2, this.y + TILE_SIZE / 2, TILE_SIZE / 2 - 2, Math.PI, 0);
    ctx.lineTo(this.x + TILE_SIZE - 2, this.y + TILE_SIZE - 2);
    ctx.lineTo(this.x + 2, this.y + TILE_SIZE - 2);
    ctx.fill();
  }
}

// Pacman e fantasmas
const pacman = new Pacman(TILE_SIZE, TILE_SIZE);
const ghosts = [
  new Ghost(10 * TILE_SIZE, 10 * TILE_SIZE, 'red'),
  new Ghost(9 * TILE_SIZE, 10 * TILE_SIZE, 'pink'),
  new Ghost(10 * TILE_SIZE, 9 * TILE_SIZE, 'cyan'),
  new Ghost(9 * TILE_SIZE, 9 * TILE_SIZE, 'orange')
];

// Mapa visível corrigido 🎯
function drawMap() {
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      if (mapGrid[r][c] === 0) {
        ctx.fillStyle = '#0000FF';
      } else {
        ctx.fillStyle = '#000000';
      }

      ctx.fillRect(c * TILE_SIZE, r * TILE_SIZE, TILE_SIZE, TILE_SIZE);

      if (mapGrid[r][c] === 1) {
        ctx.fillStyle = '#FFF';
        ctx.beginPath();
        ctx.arc(
          c * TILE_SIZE + TILE_SIZE / 2,
          r * TILE_SIZE + TILE_SIZE / 2,
          4,
          0,
          Math.PI * 2
        );
        ctx.fill();
      }
    }
  }
}

document.addEventListener('keydown', e => {
  switch (e.key) {
    case 'ArrowUp': pacman.nextDir = { x: 0, y: -1 }; break;
    case 'ArrowDown': pacman.nextDir = { x: 0, y: 1 }; break;
    case 'ArrowLeft': pacman.nextDir = { x: -1, y: 0 }; break;
    case 'ArrowRight': pacman.nextDir = { x: 1, y: 0 }; break;
  }
});

function eatFood() {
  const col = Math.floor(pacman.x / TILE_SIZE);
  const row = Math.floor(pacman.y / TILE_SIZE);
  if (mapGrid[row][col] === 1) {
    mapGrid[row][col] = 2;
    score += 10;
    eatSound.play();
    document.getElementById('score').textContent = `Pontuação: ${score}`;
  }
}

function checkCollisions() {
  ghosts.forEach(g => {
    const dx = pacman.x - g.x;
    const dy = pacman.y - g.y;
    if (Math.hypot(dx, dy) < TILE_SIZE / 2) {
      lives--;
      deathSound.play();
      document.getElementById('lives').textContent = `Vidas: ${lives}`;
      pacman.x = TILE_SIZE;
      pacman.y = TILE_SIZE;
      if (lives <= 0) {
        alert(`Fim de jogo! Pontuação: ${score}`);
        document.location.reload();
      }
    }
  });
}

function gameLoop() {
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  drawMap();
  pacman.update();
  eatFood();
  pacman.draw();
  ghosts.forEach(g => {
    g.update();
    g.draw();
  });
  checkCollisions();
  requestAnimationFrame(gameLoop);
}

gameLoop();
