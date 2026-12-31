(() => {
  "use strict";

  const GRID_SIZE = 20;
  const LOGICAL_SIZE = 600;
  const CELL = LOGICAL_SIZE / GRID_SIZE;
  const COMBO_WINDOW_MS = 3800;
  const MAX_COMBO = 6;
  const BONUS_DURATION_MS = 8500;

  const THEMES = {
    cyber: {
      accent1: "#00f5d4",
      accent2: "#3a86ff",
      food: "#ff006e",
      bonus: "#ffbe0b",
      gridDot: "rgba(0, 245, 212, 0.14)",
      gridLine: "rgba(255, 255, 255, 0.03)",
    },
    solar: {
      accent1: "#ffbe0b",
      accent2: "#fb5607",
      food: "#8338ec",
      bonus: "#00f5d4",
      gridDot: "rgba(255, 190, 11, 0.14)",
      gridLine: "rgba(255, 255, 255, 0.03)",
    },
    matrix: {
      accent1: "#70e000",
      accent2: "#00b4d8",
      food: "#ff2a54",
      bonus: "#ffd166",
      gridDot: "rgba(112, 224, 0, 0.14)",
      gridLine: "rgba(255, 255, 255, 0.03)",
    },
  };

  const SPEED_PRESETS = {
    chill: { base: 145, min: 82, step: 1.5 },
    normal: { base: 112, min: 62, step: 2.0 },
    hyper: { base: 84, min: 48, step: 2.4 },
  };

  const DIRS = {
    UP: { x: 0, y: -1 },
    DOWN: { x: 0, y: 1 },
    LEFT: { x: -1, y: 0 },
    RIGHT: { x: 1, y: 0 },
  };

  // DOM Elements
  const canvas = document.getElementById("gameCanvas");
  const ctx = canvas.getContext("2d");
  const stageFrame = document.getElementById("stageFrame");

  const scoreVal = document.getElementById("scoreVal");
  const bestVal = document.getElementById("bestVal");
  const comboVal = document.getElementById("comboVal");
  const comboFill = document.getElementById("comboFill");
  const comboCard = document.getElementById("comboCard");

  const startOverlay = document.getElementById("startOverlay");
  const pauseOverlay = document.getElementById("pauseOverlay");
  const gameOverOverlay = document.getElementById("gameOverOverlay");

  const finalScoreEl = document.getElementById("finalScore");
  const finalBestEl = document.getElementById("finalBest");
  const finalLengthEl = document.getElementById("finalLength");
  const finalComboEl = document.getElementById("finalCombo");
  const gameOverBadge = document.getElementById("gameOverBadge");
  const gameOverTitle = document.getElementById("gameOverTitle");

  const soundBtn = document.getElementById("soundBtn");
  const soundOnIcon = document.getElementById("soundOnIcon");
  const soundOffIcon = document.getElementById("soundOffIcon");
  const pauseBtn = document.getElementById("pauseBtn");
  const pauseIcon = document.getElementById("pauseIcon");
  const playIcon = document.getElementById("playIcon");

  // Audio Synthesizer (Web Audio API, zero external assets)
  class SoundEngine {
    constructor() {
      this.ctx = null;
      this.muted = localStorage.getItem("serpent_muted") === "1";
    }

    ensureContext() {
      if (this.muted) return null;
      if (!this.ctx) {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (AudioCtx) this.ctx = new AudioCtx();
      }
      if (this.ctx && this.ctx.state === "suspended") {
        this.ctx.resume().catch(() => {});
      }
      return this.ctx;
    }

    playTone(freq, duration, type = "sine", volume = 0.08, slideTo = null) {
      const ac = this.ensureContext();
      if (!ac) return;
      const now = ac.currentTime;
      const osc = ac.createOscillator();
      const gain = ac.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, now);
      if (slideTo) {
        osc.frequency.exponentialRampToValueAtTime(slideTo, now + duration);
      }
      gain.gain.setValueAtTime(volume, now);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
      osc.connect(gain);
      gain.connect(ac.destination);
      osc.start(now);
      osc.stop(now + duration);
    }

    eat(combo) {
      const base = 420 + Math.min(combo, 6) * 55;
      this.playTone(base, 0.11, "triangle", 0.09, base * 1.35);
      setTimeout(() => this.playTone(base * 1.5, 0.12, "sine", 0.06), 35);
    }

    bonus() {
      const notes = [523.25, 659.25, 783.99, 1046.5];
      notes.forEach((n, idx) => {
        setTimeout(() => this.playTone(n, 0.16, "triangle", 0.08), idx * 45);
      });
    }

    turn() {
      this.playTone(190, 0.035, "sine", 0.02);
    }

    crash() {
      this.playTone(220, 0.32, "sawtooth", 0.09, 55);
      setTimeout(() => this.playTone(130, 0.36, "triangle", 0.08, 38), 60);
    }
  }

  const sound = new SoundEngine();

  // State
  let currentTheme = localStorage.getItem("serpent_theme") || "cyber";
  let gameMode = "classic"; // classic | portal | blitz
  let speedPreset = "normal"; // chill | normal | hyper
  let gameState = "menu"; // menu | playing | paused | gameover

  let snake = [];
  let prevSnake = [];
  let dir = DIRS.RIGHT;
  let inputQueue = [];

  let food = { x: 14, y: 10 };
  let bonusFood = null; // { x, y, expiresAt }
  let foodsEaten = 0;

  let score = 0;
  let combo = 1;
  let maxCombo = 1;
  let lastEatTime = 0;

  let lastTickTime = 0;
  let tickInterval = 112;
  let animFrameId = null;

  let particles = [];
  let shockwaves = [];
  let popups = [];
  let ambientSparks = [];

  // HiDPI Canvas Setup
  function setupCanvas() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = LOGICAL_SIZE * dpr;
    canvas.height = LOGICAL_SIZE * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function getBestKey() {
    return `serpent_best_${gameMode}_${speedPreset}`;
  }

  function loadBestScore() {
    return parseInt(localStorage.getItem(getBestKey()) || "0", 10);
  }

  function saveBestScore(val) {
    localStorage.setItem(getBestKey(), String(val));
  }

  function applyTheme(name) {
    currentTheme = THEMES[name] ? name : "cyber";
    document.body.setAttribute("data-theme", currentTheme);
    localStorage.setItem("serpent_theme", currentTheme);
    document.querySelectorAll("[data-theme-pick]").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.themePick === currentTheme);
    });
  }

  function updateSoundUI() {
    soundOnIcon.classList.toggle("hidden", sound.muted);
    soundOffIcon.classList.toggle("hidden", !sound.muted);
  }

  function updatePauseUI() {
    const paused = gameState === "paused";
    pauseIcon.classList.toggle("hidden", paused);
    playIcon.classList.toggle("hidden", !paused);
  }

  function initAmbientSparks() {
    ambientSparks = Array.from({ length: 24 }, () => ({
      x: Math.random() * LOGICAL_SIZE,
      y: Math.random() * LOGICAL_SIZE,
      r: 1 + Math.random() * 1.8,
      vx: (Math.random() - 0.5) * 0.28,
      vy: (Math.random() - 0.5) * 0.28,
      alpha: 0.15 + Math.random() * 0.35,
    }));
  }

  function spawnFood(avoidBonus = true) {
    const occupied = new Set(snake.map((s) => `${s.x},${s.y}`));
    if (avoidBonus && bonusFood) {
      occupied.add(`${bonusFood.x},${bonusFood.y}`);
    }
    const free = [];
    for (let x = 0; x < GRID_SIZE; x++) {
      for (let y = 0; y < GRID_SIZE; y++) {
        if (!occupied.has(`${x},${y}`)) free.push({ x, y });
      }
    }
    if (free.length === 0) return { x: 0, y: 0 };
    return free[Math.floor(Math.random() * free.length)];
  }

  function spawnParticles(cx, cy, color, count = 24, speedScale = 1) {
    for (let i = 0; i < count; i++) {
      const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.4;
      const speed = (1.6 + Math.random() * 3.8) * speedScale;
      particles.push({
        x: cx,
        y: cy,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        radius: 1.8 + Math.random() * 2.8,
        color,
        alpha: 1,
        decay: 0.022 + Math.random() * 0.02,
      });
    }
  }

  function spawnShockwave(cx, cy, color) {
    shockwaves.push({
      x: cx,
      y: cy,
      radius: CELL * 0.3,
      maxRadius: CELL * 2.6,
      color,
      alpha: 0.85,
    });
  }

  function spawnPopup(cx, cy, text, color) {
    popups.push({
      x: cx,
      y: cy,
      text,
      color,
      alpha: 1,
      vy: -0.9,
    });
  }

  function computeTickInterval() {
    const preset = SPEED_PRESETS[speedPreset];
    const modeBoost = gameMode === "blitz" ? 0.82 : 1;
    const raw = (preset.base - foodsEaten * preset.step) * modeBoost;
    return Math.max(preset.min * modeBoost, raw);
  }

  function resetGame() {
    const startX = 7;
    const startY = 10;
    snake = [
      { x: startX, y: startY },
      { x: startX - 1, y: startY },
      { x: startX - 2, y: startY },
    ];
    prevSnake = snake.map((s) => ({ ...s }));
    dir = DIRS.RIGHT;
    inputQueue = [];
    foodsEaten = 0;
    score = 0;
    combo = 1;
    maxCombo = 1;
    lastEatTime = 0;
    bonusFood = null;
    particles = [];
    shockwaves = [];
    popups = [];
    tickInterval = computeTickInterval();

    food = spawnFood(false);

    scoreVal.textContent = "0";
    bestVal.textContent = String(loadBestScore());
    comboVal.textContent = "x1";
    comboFill.style.width = "0%";
    comboCard.classList.remove("hot");
  }

  function startGame() {
    resetGame();
    gameState = "playing";
    lastTickTime = performance.now();
    startOverlay.classList.add("hidden");
    pauseOverlay.classList.add("hidden");
    gameOverOverlay.classList.add("hidden");
    updatePauseUI();
  }

  function togglePause() {
    if (gameState === "playing") {
      gameState = "paused";
      pauseOverlay.classList.remove("hidden");
      updatePauseUI();
    } else if (gameState === "paused") {
      gameState = "playing";
      lastTickTime = performance.now();
      pauseOverlay.classList.add("hidden");
      updatePauseUI();
    }
  }

  function showMenu() {
    gameState = "menu";
    startOverlay.classList.remove("hidden");
    pauseOverlay.classList.add("hidden");
    gameOverOverlay.classList.add("hidden");
    bestVal.textContent = String(loadBestScore());
    updatePauseUI();
  }

  function triggerGameOver() {
    gameState = "gameover";
    sound.crash();

    const theme = THEMES[currentTheme];
    const head = snake[0];
    spawnParticles(
      (head.x + 0.5) * CELL,
      (head.y + 0.5) * CELL,
      "#ff3864",
      38,
      1.35
    );
    spawnShockwave((head.x + 0.5) * CELL, (head.y + 0.5) * CELL, theme.food);

    stageFrame.classList.remove("shake");
    void stageFrame.offsetWidth; // trigger reflow
    stageFrame.classList.add("shake");

    const prevBest = loadBestScore();
    const isNewBest = score > prevBest;
    if (isNewBest) {
      saveBestScore(score);
      bestVal.textContent = String(score);
    }

    gameOverBadge.textContent = isNewBest ? "NEW RECORD" : "SIGNAL LOST";
    gameOverBadge.classList.toggle("danger", !isNewBest);
    gameOverTitle.textContent = isNewBest ? "LEGENDARY RUN" : "GAME OVER";

    finalScoreEl.textContent = String(score);
    finalBestEl.textContent = String(Math.max(score, prevBest));
    finalLengthEl.textContent = String(snake.length);
    finalComboEl.textContent = `x${maxCombo}`;

    setTimeout(() => {
      if (gameState === "gameover") {
        gameOverOverlay.classList.remove("hidden");
      }
    }, 380);
  }

  function queueDirection(nextDir) {
    if (gameState !== "playing") return;
    const lastPlanned = inputQueue.length > 0 ? inputQueue[inputQueue.length - 1] : dir;
    // Prevent 180-degree reversal or duplicate direction
    if (
      (nextDir.x === -lastPlanned.x && nextDir.y === -lastPlanned.y) ||
      (nextDir.x === lastPlanned.x && nextDir.y === lastPlanned.y)
    ) {
      return;
    }
    if (inputQueue.length < 3) {
      inputQueue.push(nextDir);
      sound.turn();
    }
  }

  function stepLogic(now) {
    prevSnake = snake.map((s) => ({ ...s }));

    if (inputQueue.length > 0) {
      dir = inputQueue.shift();
    }

    let nextX = snake[0].x + dir.x;
    let nextY = snake[0].y + dir.y;

    if (gameMode === "portal") {
      nextX = (nextX + GRID_SIZE) % GRID_SIZE;
      nextY = (nextY + GRID_SIZE) % GRID_SIZE;
    } else {
      if (nextX < 0 || nextX >= GRID_SIZE || nextY < 0 || nextY >= GRID_SIZE) {
        triggerGameOver();
        return;
      }
    }

    const willEatFood = nextX === food.x && nextY === food.y;
    const willEatBonus = bonusFood && nextX === bonusFood.x && nextY === bonusFood.y;

    // Check self-collision (tail tip vacates unless growing)
    const checkLimit = willEatFood || willEatBonus ? snake.length : snake.length - 1;
    for (let i = 0; i < checkLimit; i++) {
      if (snake[i].x === nextX && snake[i].y === nextY) {
        triggerGameOver();
        return;
      }
    }

    const newHead = { x: nextX, y: nextY };
    snake.unshift(newHead);

    if (!willEatFood && !willEatBonus) {
      snake.pop();
    } else {
      // Duplicate tail in prevSnake so interpolation of new segment is seamless
      prevSnake.push({ ...prevSnake[prevSnake.length - 1] });
    }

    const theme = THEMES[currentTheme];

    if (willEatFood) {
      foodsEaten++;
      if (lastEatTime > 0 && now - lastEatTime <= COMBO_WINDOW_MS) {
        combo = Math.min(MAX_COMBO, combo + 1);
      } else {
        combo = 1;
      }
      lastEatTime = now;
      maxCombo = Math.max(maxCombo, combo);

      const pts = 10 * combo;
      score += pts;
      scoreVal.textContent = String(score);
      if (score > loadBestScore()) {
        bestVal.textContent = String(score);
      }

      const cx = (food.x + 0.5) * CELL;
      const cy = (food.y + 0.5) * CELL;
      spawnParticles(cx, cy, theme.food, 24, 1);
      spawnShockwave(cx, cy, theme.food);
      spawnPopup(cx, cy - 6, combo > 1 ? `+${pts} x${combo}` : `+${pts}`, theme.food);
      sound.eat(combo);

      food = spawnFood(true);
      tickInterval = computeTickInterval();

      // Spawn bonus orb every 5 foods
      if (foodsEaten % 5 === 0 && !bonusFood) {
        const bPos = spawnFood(false);
        if (bPos.x !== food.x || bPos.y !== food.y) {
          bonusFood = {
            x: bPos.x,
            y: bPos.y,
            expiresAt: now + BONUS_DURATION_MS,
          };
        }
      }
    }

    if (willEatBonus) {
      const pts = 30 * combo;
      score += pts;
      lastEatTime = now;
      scoreVal.textContent = String(score);
      if (score > loadBestScore()) {
        bestVal.textContent = String(score);
      }

      const cx = (bonusFood.x + 0.5) * CELL;
      const cy = (bonusFood.y + 0.5) * CELL;
      spawnParticles(cx, cy, theme.bonus, 34, 1.25);
      spawnShockwave(cx, cy, theme.bonus);
      spawnPopup(cx, cy - 8, `HYPER +${pts}`, theme.bonus);
      sound.bonus();
      bonusFood = null;
    }

    if (bonusFood && now >= bonusFood.expiresAt) {
      bonusFood = null;
    }
  }

  function updateComboHUD(now) {
    if (gameState !== "playing") return;
    if (lastEatTime > 0) {
      const elapsed = now - lastEatTime;
      const remaining = Math.max(0, 1 - elapsed / COMBO_WINDOW_MS);
      comboFill.style.width = `${remaining * 100}%`;
      if (remaining === 0 && combo > 1) {
        combo = 1;
      }
    } else {
      comboFill.style.width = "0%";
    }
    comboVal.textContent = `x${combo}`;
    comboCard.classList.toggle("hot", combo >= 2);
  }

  function drawGrid(theme, now) {
    ctx.fillStyle = "#070b14";
    ctx.fillRect(0, 0, LOGICAL_SIZE, LOGICAL_SIZE);

    // Subtle radial vignette
    const grad = ctx.createRadialGradient(
      LOGICAL_SIZE / 2,
      LOGICAL_SIZE / 2,
      40,
      LOGICAL_SIZE / 2,
      LOGICAL_SIZE / 2,
      LOGICAL_SIZE * 0.72
    );
    grad.addColorStop(0, "rgba(18, 28, 54, 0.28)");
    grad.addColorStop(1, "rgba(4, 6, 12, 0.75)");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, LOGICAL_SIZE, LOGICAL_SIZE);

    // Grid lines
    ctx.strokeStyle = theme.gridLine;
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let i = 1; i < GRID_SIZE; i++) {
      const p = i * CELL;
      ctx.moveTo(p, 0);
      ctx.lineTo(p, LOGICAL_SIZE);
      ctx.moveTo(0, p);
      ctx.lineTo(LOGICAL_SIZE, p);
    }
    ctx.stroke();

    // Intersection dots
    ctx.fillStyle = theme.gridDot;
    for (let x = 1; x < GRID_SIZE; x++) {
      for (let y = 1; y < GRID_SIZE; y++) {
        ctx.fillRect(x * CELL - 0.8, y * CELL - 0.8, 1.6, 1.6);
      }
    }

    // Portal border indicator
    if (gameMode === "portal") {
      ctx.save();
      ctx.strokeStyle = theme.accent1;
      ctx.globalAlpha = 0.32 + Math.sin(now * 0.004) * 0.12;
      ctx.lineWidth = 3;
      ctx.setLineDash([10, 10]);
      ctx.lineDashOffset = -now * 0.02;
      ctx.strokeRect(2, 2, LOGICAL_SIZE - 4, LOGICAL_SIZE - 4);
      ctx.restore();
    }

    // Ambient floating sparks
    for (const s of ambientSparks) {
      s.x = (s.x + s.vx + LOGICAL_SIZE) % LOGICAL_SIZE;
      s.y = (s.y + s.vy + LOGICAL_SIZE) % LOGICAL_SIZE;
      ctx.fillStyle = theme.accent2;
      ctx.globalAlpha = s.alpha;
      ctx.beginPath();
      ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  function drawFood(theme, now) {
    const pulse = Math.sin(now * 0.006);
    const fx = (food.x + 0.5) * CELL;
    const fy = (food.y + 0.5) * CELL;
    const baseR = CELL * 0.28 + pulse * 1.6;

    // Outer glow
    ctx.save();
    ctx.shadowColor = theme.food;
    ctx.shadowBlur = 22;

    // Rotating outer ring
    ctx.strokeStyle = theme.food;
    ctx.globalAlpha = 0.55;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(fx, fy, baseR + 5, now * 0.003, now * 0.003 + Math.PI * 1.35);
    ctx.stroke();

    // Core orb
    ctx.globalAlpha = 1;
    const orbGrad = ctx.createRadialGradient(fx - 2, fy - 2, 1, fx, fy, baseR);
    orbGrad.addColorStop(0, "#ffffff");
    orbGrad.addColorStop(0.45, theme.food);
    orbGrad.addColorStop(1, "rgba(255, 0, 110, 0.2)");
    ctx.fillStyle = orbGrad;
    ctx.beginPath();
    ctx.arc(fx, fy, baseR, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // Bonus Hyper Orb
    if (bonusFood) {
      const bx = (bonusFood.x + 0.5) * CELL;
      const by = (bonusFood.y + 0.5) * CELL;
      const remain = Math.max(0, (bonusFood.expiresAt - now) / BONUS_DURATION_MS);
      const bRadius = CELL * 0.32 + Math.sin(now * 0.01) * 2;

      ctx.save();
      ctx.shadowColor = theme.bonus;
      ctx.shadowBlur = 26;

      // Countdown ring
      ctx.strokeStyle = theme.bonus;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(bx, by, bRadius + 6, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * remain);
      ctx.stroke();

      // Diamond / Star core
      ctx.translate(bx, by);
      ctx.rotate(now * 0.0025);
      ctx.fillStyle = theme.bonus;
      ctx.beginPath();
      for (let i = 0; i < 4; i++) {
        const angle = (i * Math.PI) / 2;
        const rOut = bRadius * 1.15;
        const rIn = bRadius * 0.45;
        ctx.lineTo(Math.cos(angle) * rOut, Math.sin(angle) * rOut);
        ctx.lineTo(Math.cos(angle + Math.PI / 4) * rIn, Math.sin(angle + Math.PI / 4) * rIn);
      }
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = "#ffffff";
      ctx.beginPath();
      ctx.arc(0, 0, bRadius * 0.28, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  function lerpSegment(prev, curr, alpha) {
    if (!prev) return { x: (curr.x + 0.5) * CELL, y: (curr.y + 0.5) * CELL };
    const dx = curr.x - prev.x;
    const dy = curr.y - prev.y;
    // If wrapped across portal, snap instead of streaking across the board
    if (Math.abs(dx) > 1 || Math.abs(dy) > 1) {
      return { x: (curr.x + 0.5) * CELL, y: (curr.y + 0.5) * CELL };
    }
    return {
      x: (prev.x + dx * alpha + 0.5) * CELL,
      y: (prev.y + dy * alpha + 0.5) * CELL,
    };
  }

  function drawSnake(theme, alpha, now) {
    if (snake.length === 0) return;

    const points = snake.map((seg, i) => lerpSegment(prevSnake[i], seg, alpha));

    // Draw glow & tapered body segments from tail to head
    ctx.save();
    for (let i = points.length - 1; i >= 0; i--) {
      const p = points[i];
      const t = i / Math.max(1, points.length - 1); // 0 at head, 1 at tail
      const wave = Math.sin(now * 0.008 - i * 0.55) * 0.8;
      const radius = CELL * (0.43 - t * 0.18) + wave;

      // Connect to previous segment if adjacent (no portal jump)
      if (i > 0) {
        const nextP = points[i - 1];
        const dist = Math.hypot(nextP.x - p.x, nextP.y - p.y);
        if (dist < CELL * 2.2) {
          ctx.strokeStyle = i < points.length * 0.45 ? theme.accent1 : theme.accent2;
          ctx.lineWidth = radius * 1.9;
          ctx.lineCap = "round";
          ctx.shadowColor = theme.accent1;
          ctx.shadowBlur = i < 4 ? 18 : 10;
          ctx.beginPath();
          ctx.moveTo(p.x, p.y);
          ctx.lineTo(nextP.x, nextP.y);
          ctx.stroke();
        }
      }

      // Segment node
      ctx.fillStyle = i === 0 ? "#ffffff" : i < points.length * 0.45 ? theme.accent1 : theme.accent2;
      ctx.shadowColor = theme.accent1;
      ctx.shadowBlur = i === 0 ? 22 : 12;
      ctx.beginPath();
      ctx.arc(p.x, p.y, radius, 0, Math.PI * 2);
      ctx.fill();

      // Inner spine highlight
      if (i > 0 && i % 2 === 0) {
        ctx.fillStyle = "rgba(255, 255, 255, 0.25)";
        ctx.shadowBlur = 0;
        ctx.beginPath();
        ctx.arc(p.x, p.y, radius * 0.35, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Draw expressive eyes on the head
    const head = points[0];
    const eyeOffsetForward = CELL * 0.14;
    const eyeOffsetSide = CELL * 0.16;
    const perpX = -dir.y;
    const perpY = dir.x;

    const e1x = head.x + dir.x * eyeOffsetForward + perpX * eyeOffsetSide;
    const e1y = head.y + dir.y * eyeOffsetForward + perpY * eyeOffsetSide;
    const e2x = head.x + dir.x * eyeOffsetForward - perpX * eyeOffsetSide;
    const e2y = head.y + dir.y * eyeOffsetForward - perpY * eyeOffsetSide;

    ctx.shadowBlur = 0;
    ctx.fillStyle = "#05070e";
    ctx.beginPath();
    ctx.arc(e1x, e1y, 3.1, 0, Math.PI * 2);
    ctx.arc(e2x, e2y, 3.1, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = theme.accent1;
    ctx.beginPath();
    ctx.arc(e1x + dir.x * 0.8, e1y + dir.y * 0.8, 1.3, 0, Math.PI * 2);
    ctx.arc(e2x + dir.x * 0.8, e2y + dir.y * 0.8, 1.3, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  }

  function drawEffects() {
    // Shockwaves
    for (let i = shockwaves.length - 1; i >= 0; i--) {
      const sw = shockwaves[i];
      sw.radius += (sw.maxRadius - sw.radius) * 0.16;
      sw.alpha -= 0.035;
      if (sw.alpha <= 0) {
        shockwaves.splice(i, 1);
        continue;
      }
      ctx.save();
      ctx.strokeStyle = sw.color;
      ctx.globalAlpha = sw.alpha;
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.arc(sw.x, sw.y, sw.radius, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // Particles
    for (let i = particles.length - 1; i >= 0; i--) {
      const pt = particles[i];
      pt.x += pt.vx;
      pt.y += pt.vy;
      pt.vx *= 0.94;
      pt.vy *= 0.94;
      pt.alpha -= pt.decay;
      if (pt.alpha <= 0) {
        particles.splice(i, 1);
        continue;
      }
      ctx.save();
      ctx.fillStyle = pt.color;
      ctx.globalAlpha = pt.alpha;
      ctx.shadowColor = pt.color;
      ctx.shadowBlur = 10;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, pt.radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Score Popups
    for (let i = popups.length - 1; i >= 0; i--) {
      const pop = popups[i];
      pop.y += pop.vy;
      pop.alpha -= 0.022;
      if (pop.alpha <= 0) {
        popups.splice(i, 1);
        continue;
      }
      ctx.save();
      ctx.font = '700 14px "JetBrains Mono", monospace';
      ctx.textAlign = "center";
      ctx.fillStyle = pop.color;
      ctx.globalAlpha = pop.alpha;
      ctx.shadowColor = pop.color;
      ctx.shadowBlur = 8;
      ctx.fillText(pop.text, pop.x, pop.y);
      ctx.restore();
    }
  }

  function renderLoop(now) {
    if (gameState === "playing") {
      while (now - lastTickTime >= tickInterval) {
        lastTickTime += tickInterval;
        stepLogic(now);
        if (gameState !== "playing") break;
      }
      updateComboHUD(now);
    }

    const theme = THEMES[currentTheme];
    drawGrid(theme, now);

    if (gameState !== "menu") {
      const alpha =
        gameState === "playing"
          ? Math.min(1, Math.max(0, (now - lastTickTime) / tickInterval))
          : 1;
      drawFood(theme, now);
      drawSnake(theme, alpha, now);
    }

    drawEffects();
    animFrameId = requestAnimationFrame(renderLoop);
  }

  // Event Listeners
  window.addEventListener("keydown", (e) => {
    const key = e.key.toLowerCase();
    if (["arrowup", "arrowdown", "arrowleft", "arrowright", " "].includes(key)) {
      e.preventDefault();
    }

    if (key === "arrowup" || key === "w") queueDirection(DIRS.UP);
    else if (key === "arrowdown" || key === "s") queueDirection(DIRS.DOWN);
    else if (key === "arrowleft" || key === "a") queueDirection(DIRS.LEFT);
    else if (key === "arrowright" || key === "d") queueDirection(DIRS.RIGHT);
    else if (key === " ") {
      if (gameState === "playing" || gameState === "paused") togglePause();
    } else if (key === "r") {
      if (gameState === "playing" || gameState === "paused" || gameState === "gameover") {
        startGame();
      }
    } else if (key === "m") {
      sound.muted = !sound.muted;
      localStorage.setItem("serpent_muted", sound.muted ? "1" : "0");
      updateSoundUI();
    }
  });

  // Touch Swipe Support on Canvas
  let touchStartX = 0;
  let touchStartY = 0;
  canvas.addEventListener(
    "touchstart",
    (e) => {
      const t = e.touches[0];
      touchStartX = t.clientX;
      touchStartY = t.clientY;
    },
    { passive: true }
  );

  canvas.addEventListener(
    "touchmove",
    (e) => {
      if (gameState !== "playing") return;
      const t = e.touches[0];
      const dx = t.clientX - touchStartX;
      const dy = t.clientY - touchStartY;
      if (Math.hypot(dx, dy) < 24) return;

      if (Math.abs(dx) > Math.abs(dy)) {
        queueDirection(dx > 0 ? DIRS.RIGHT : DIRS.LEFT);
      } else {
        queueDirection(dy > 0 ? DIRS.DOWN : DIRS.UP);
      }
      touchStartX = t.clientX;
      touchStartY = t.clientY;
    },
    { passive: true }
  );

  // On-screen D-Pad
  document.querySelectorAll(".pad-btn[data-dir]").forEach((btn) => {
    btn.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      queueDirection(DIRS[btn.dataset.dir]);
    });
  });

  // UI Buttons
  document.getElementById("startBtn").addEventListener("click", startGame);
  document.getElementById("restartBtn").addEventListener("click", startGame);
  document.getElementById("resumeBtn").addEventListener("click", togglePause);
  document.getElementById("quitToMenuBtn").addEventListener("click", showMenu);
  document.getElementById("menuBtn").addEventListener("click", showMenu);
  pauseBtn.addEventListener("click", togglePause);

  soundBtn.addEventListener("click", () => {
    sound.muted = !sound.muted;
    localStorage.setItem("serpent_muted", sound.muted ? "1" : "0");
    updateSoundUI();
  });

  document.querySelectorAll("[data-theme-pick]").forEach((btn) => {
    btn.addEventListener("click", () => applyTheme(btn.dataset.themePick));
  });

  document.querySelectorAll("#modeSelect .seg-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll("#modeSelect .seg-btn").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      gameMode = btn.dataset.mode;
      bestVal.textContent = String(loadBestScore());
    });
  });

  document.querySelectorAll("#speedSelect .seg-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll("#speedSelect .seg-btn").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      speedPreset = btn.dataset.speed;
      bestVal.textContent = String(loadBestScore());
    });
  });

  // Initialize
  setupCanvas();
  window.addEventListener("resize", setupCanvas);
  applyTheme(currentTheme);
  updateSoundUI();
  initAmbientSparks();
  bestVal.textContent = String(loadBestScore());
  animFrameId = requestAnimationFrame(renderLoop);
})();
