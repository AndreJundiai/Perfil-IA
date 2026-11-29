// Corrida das Dicas — mini game de plataforma do Perfil IA (original, desenhado no canvas).
// O herói é uma carta "?". Cada bloco "?" acertado por baixo abre uma dica da carta misteriosa;
// fichas dão pontos; borrões tiram vida (pise neles para derrotá-los). Na bandeira, chute a resposta.

const T = 24; // tamanho do bloco em pixels lógicos
const VIEW_W = 480;
const VIEW_H = 270;
const GRAVITY = 0.42;
const COLORS = {
  sky1: '#7ec8ff', sky2: '#d8f0ff', hill: '#7fd38a', hill2: '#5cbf6c', ground: '#c97a3d', grass: '#3fae4f',
  brick: '#b5532f', block: '#f2a23a', blockDone: '#a88b6a', hero: '#6a3fe0', heroDark: '#4b2bb5', coin: '#ffd34a',
  enemy: '#e2522c', flag: '#ffffff', pole: '#e8e8e8', cloud: '#ffffff',
};

// Gerador simples com semente, para cada fase ter um formato próprio.
function rng(seed) {
  let s = seed >>> 0 || 1;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32);
}

function buildLevel(seed, clueCount) {
  const rand = rng(seed);
  const width = 150;
  const height = 11; // em blocos; linha 10 = chão
  const tiles = Array.from({ length: height }, () => new Array(width).fill(0)); // 0 vazio, 1 chão, 2 tijolo, 3 bloco ?
  const coins = [];
  const enemies = [];
  const blocks = [];
  const groundTop = 9;
  let x = 0;
  while (x < width) {
    const segment = 6 + Math.floor(rand() * 10);
    for (let i = 0; i < segment && x < width; i++, x++) {
      tiles[groundTop][x] = 1;
      tiles[groundTop + 1][x] = 1;
    }
    // Buracos depois do começo e antes do fim.
    if (x > 12 && x < width - 14) x += 2 + Math.floor(rand() * 2);
  }
  for (let i = 0; i < 12; i++) tiles[groundTop][i] = tiles[groundTop + 1][i] = 1;
  for (let i = width - 14; i < width; i++) tiles[groundTop][i] = tiles[groundTop + 1][i] = 1;

  // Blocos "?" espalhados ao longo da fase, só onde há chão firme dos dois lados
  // (bloco na beira de um buraco cortaria o pulo do herói).
  const firm = (x0) => [-5, -4, -3, -2, -1, 0, 1, 2, 3, 4, 5].every((d) => tiles[groundTop][x0 + d] === 1);
  const spots = [];
  for (let bx = 14; bx < width - 16; bx++) if (firm(bx)) spots.push(bx);
  const by = groundTop - 4;
  let lastBx = -10;
  for (let k = 0; k < clueCount && spots.length; k++) {
    const want = spots[Math.min(spots.length - 1, Math.floor(((k + 0.5) * spots.length) / clueCount))];
    const bx = want - lastBx < 3 ? spots.find((x) => x - lastBx >= 3) ?? want : want;
    lastBx = bx;
    tiles[by][bx] = 3;
    blocks.push({ x: bx, y: by, used: false });
    if (rand() < 0.6) { tiles[by][bx - 1] = 2; tiles[by][bx + 1] = 2; }
    // Fichas em arco acima dos tijolos.
    for (let c = -1; c <= 1; c++) coins.push({ x: (bx + c) * T + T / 2, y: (by - 2) * T + T / 2, got: false });
  }
  // Plataformas altas extras com fichas.
  for (let p = 0; p < 7; p++) {
    const px = 20 + Math.floor(rand() * (width - 40));
    const py = groundTop - 6 - Math.floor(rand() * 2);
    if (![-2, -1, 0, 1, 2, 3, 4, 5].every((d) => tiles[groundTop][px + d] === 1)) continue;
    for (let i = 0; i < 4; i++) if (!tiles[py][px + i]) tiles[py][px + i] = 2;
    for (let i = 0; i < 4; i++) coins.push({ x: (px + i) * T + T / 2, y: (py - 1) * T + T / 2, got: false });
  }
  // Inimigos sobre o chão.
  for (let e = 0; e < 9; e++) {
    let ex = 18 + Math.floor(rand() * (width - 36));
    if (tiles[groundTop][ex] !== 1) continue;
    enemies.push({ x: ex * T, y: (groundTop - 1) * T + 6, w: 20, h: 18, vx: rand() < 0.5 ? -0.7 : 0.7, vy: 0, alive: true, squash: 0 });
  }
  return { tiles, width, height, coins, enemies, blocks, flagX: (width - 6) * T, groundTop };
}

export function createMiniGame({ canvas, onClue, onFinish, onStatus }) {
  const ctx = canvas.getContext('2d');
  let level;
  let hero;
  let keys = { left: false, right: false, jump: false };
  let jumpHeld = false;
  let cam = 0;
  let running = false;
  let raf = 0;
  let last = 0;
  let acc = 0;
  let stats;
  let particles = [];
  let frame = 0;

  function resize() {
    const dpr = window.devicePixelRatio || 1;
    const w = canvas.clientWidth || VIEW_W;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round((w * VIEW_H) / VIEW_W * dpr);
    ctx.setTransform(canvas.width / VIEW_W, 0, 0, canvas.height / VIEW_H, 0, 0);
    ctx.imageSmoothingEnabled = false;
  }

  function reset(seed, clueCount) {
    level = buildLevel(seed, clueCount);
    stats = { lives: 3, coins: 0, clues: 0, score: 0, enemies: 0 };
    spawn(2 * T);
    particles = [];
    emit();
  }

  function spawn(x) {
    hero = { x, y: (level.groundTop - 2) * T, w: 18, h: 22, vx: 0, vy: 0, onGround: false, facing: 1, hurt: 0, checkpoint: x };
    // A câmera volta junto, senão ela empurra o herói de volta para cima do buraco.
    cam = Math.max(0, x - VIEW_W * 0.4);
  }

  const emit = () => onStatus?.({ ...stats });

  const solid = (tx, ty) => {
    if (tx < 0 || tx >= level.width) return true;
    if (ty < 0) return false;
    if (!(ty < level.height)) return false; // também cobre NaN
    return level.tiles[ty][tx] > 0;
  };

  function hitBlock(tx, ty) {
    if (level.tiles[ty]?.[tx] !== 3) return;
    const b = level.blocks.find((k) => k.x === tx && k.y === ty);
    if (!b || b.used) return;
    b.used = true;
    b.bump = 8;
    stats.clues++;
    stats.score += 50;
    burst(tx * T + T / 2, ty * T, COLORS.coin, 10);
    onClue?.(stats.clues);
    emit();
  }

  function moveX(e) {
    e.x += e.vx;
    const top = Math.floor(e.y / T);
    const bottom = Math.floor((e.y + e.h - 1) / T);
    if (e.vx > 0) {
      const tx = Math.floor((e.x + e.w) / T);
      for (let ty = top; ty <= bottom; ty++) if (solid(tx, ty)) { e.x = tx * T - e.w; e.vx = e === hero ? 0 : -e.vx; break; }
    } else if (e.vx < 0) {
      const tx = Math.floor(e.x / T);
      for (let ty = top; ty <= bottom; ty++) if (solid(tx, ty)) { e.x = (tx + 1) * T; e.vx = e === hero ? 0 : -e.vx; break; }
    }
  }

  function moveY(e) {
    e.vy = Math.min(e.vy + GRAVITY, 9);
    e.y += e.vy;
    e.onGround = false;
    const left = Math.floor(e.x / T);
    const right = Math.floor((e.x + e.w - 1) / T);
    if (e.vy > 0) {
      const ty = Math.floor((e.y + e.h) / T);
      for (let tx = left; tx <= right; tx++) if (solid(tx, ty) && ty < level.height) { e.y = ty * T - e.h; e.vy = 0; e.onGround = true; break; }
    } else if (e.vy < 0) {
      const ty = Math.floor(e.y / T);
      for (let tx = left; tx <= right; tx++) {
        if (solid(tx, ty)) {
          e.y = (ty + 1) * T;
          e.vy = 0;
          if (e === hero) hitBlock(tx, ty);
          break;
        }
      }
    }
  }

  function burst(x, y, color, n) {
    for (let i = 0; i < n; i++) particles.push({ x, y, vx: (Math.random() - 0.5) * 4, vy: -Math.random() * 4 - 1, life: 30, color });
  }

  function loseLife() {
    stats.lives--;
    emit();
    if (stats.lives <= 0) return finish(false);
    const checkpoint = hero.checkpoint;
    spawn(checkpoint);
    hero.hurt = 90;
  }

  function finish(reachedFlag) {
    running = false;
    cancelAnimationFrame(raf);
    onFinish?.({ ...stats, reachedFlag });
  }

  function step() {
    frame++;
    // Herói
    const accel = hero.onGround ? 0.55 : 0.35;
    if (keys.left) { hero.vx = Math.max(hero.vx - accel, -3.2); hero.facing = -1; }
    else if (keys.right) { hero.vx = Math.min(hero.vx + accel, 3.2); hero.facing = 1; }
    else hero.vx *= hero.onGround ? 0.75 : 0.95;
    if (Math.abs(hero.vx) < 0.05) hero.vx = 0;
    if (keys.jump && !jumpHeld && hero.onGround) { hero.vy = -8.6; jumpHeld = true; }
    if (!keys.jump) { jumpHeld = false; if (hero.vy < -3) hero.vy = -3; } // pulo mais curto se soltar cedo
    moveX(hero);
    moveY(hero);
    if (hero.hurt > 0) hero.hurt--;
    if (hero.x < cam) hero.x = cam;
    if (hero.y > level.height * T + 40) loseLife();
    // Ponto de controle no meio da fase.
    if (hero.onGround && hero.x > level.width * T * 0.5 && hero.checkpoint < level.width * T * 0.5) hero.checkpoint = Math.round(hero.x);

    // Fichas
    for (const c of level.coins) {
      if (c.got) continue;
      if (Math.abs(hero.x + hero.w / 2 - c.x) < 14 && Math.abs(hero.y + hero.h / 2 - c.y) < 16) {
        c.got = true;
        stats.coins++;
        stats.score += 10;
        burst(c.x, c.y, COLORS.coin, 4);
        emit();
      }
    }
    // Inimigos
    for (const e of level.enemies) {
      if (!e.alive) { if (e.squash > 0) e.squash--; continue; }
      if (Math.abs(e.x - hero.x) > VIEW_W) continue; // só se movem perto da câmera
      moveX(e);
      moveY(e);
      // Vira na beirada para não cair.
      const ahead = Math.floor((e.vx > 0 ? e.x + e.w + 1 : e.x - 1) / T);
      if (!solid(ahead, Math.floor((e.y + e.h + 2) / T))) e.vx = -e.vx;
      const overlap = hero.x < e.x + e.w && hero.x + hero.w > e.x && hero.y < e.y + e.h && hero.y + hero.h > e.y;
      if (!overlap) continue;
      if (hero.vy > 0 && hero.y + hero.h - e.y < 12) {
        e.alive = false;
        e.squash = 30;
        hero.vy = -6;
        stats.enemies++;
        stats.score += 100;
        burst(e.x + e.w / 2, e.y, COLORS.enemy, 8);
        emit();
      } else if (hero.hurt === 0) {
        loseLife();
      }
    }
    for (const b of level.blocks) if (b.bump) b.bump--;
    particles = particles.filter((p) => (p.vy += 0.2, p.x += p.vx, p.y += p.vy, --p.life > 0));
    // Câmera
    cam = Math.max(0, Math.min(hero.x - VIEW_W * 0.4, level.width * T - VIEW_W));
    if (hero.x >= level.flagX) finish(true);
  }

  function draw() {
    const g = ctx.createLinearGradient(0, 0, 0, VIEW_H);
    g.addColorStop(0, COLORS.sky1);
    g.addColorStop(1, COLORS.sky2);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, VIEW_W, VIEW_H);
    // Nuvens e morros em paralaxe
    ctx.fillStyle = COLORS.cloud;
    for (let i = 0; i < 8; i++) {
      const cx = ((i * 170 - cam * 0.2) % (VIEW_W + 200) + VIEW_W + 200) % (VIEW_W + 200) - 100;
      const cy = 30 + (i % 3) * 22;
      ctx.beginPath(); ctx.arc(cx, cy, 14, 0, 7); ctx.arc(cx + 16, cy - 6, 18, 0, 7); ctx.arc(cx + 34, cy, 13, 0, 7); ctx.fill();
    }
    for (let i = 0; i < 6; i++) {
      const hx = ((i * 230 - cam * 0.45) % (VIEW_W + 300) + VIEW_W + 300) % (VIEW_W + 300) - 150;
      ctx.fillStyle = i % 2 ? COLORS.hill : COLORS.hill2;
      ctx.beginPath(); ctx.ellipse(hx, VIEW_H - 40, 110, 70, 0, Math.PI, 0); ctx.fill();
    }
    ctx.save();
    ctx.translate(-Math.round(cam), 0);
    // Blocos
    const first = Math.floor(cam / T);
    for (let ty = 0; ty < level.height; ty++) {
      for (let tx = first; tx < first + VIEW_W / T + 2; tx++) {
        const t = level.tiles[ty]?.[tx];
        if (!t) continue;
        const x = tx * T;
        let y = ty * T;
        if (t === 1) {
          ctx.fillStyle = COLORS.ground; ctx.fillRect(x, y, T, T);
          if (!level.tiles[ty - 1]?.[tx]) { ctx.fillStyle = COLORS.grass; ctx.fillRect(x, y, T, 6); }
          ctx.fillStyle = 'rgba(0,0,0,.08)'; ctx.fillRect(x + 4, y + 10, 4, 4); ctx.fillRect(x + 15, y + 16, 3, 3);
        } else if (t === 2) {
          ctx.fillStyle = COLORS.brick; ctx.fillRect(x, y, T, T);
          ctx.fillStyle = 'rgba(0,0,0,.18)'; ctx.fillRect(x, y + 11, T, 2); ctx.fillRect(x + 11, y, 2, 11); ctx.fillRect(x + 5, y + 13, 2, 11); ctx.fillRect(x + 17, y + 13, 2, 11);
        } else if (t === 3) {
          const b = level.blocks.find((k) => k.x === tx && k.y === ty);
          if (b?.bump) y -= Math.sin((b.bump / 8) * Math.PI) * 6;
          ctx.fillStyle = b?.used ? COLORS.blockDone : COLORS.block;
          ctx.fillRect(x, y, T, T);
          ctx.strokeStyle = 'rgba(0,0,0,.25)'; ctx.lineWidth = 2; ctx.strokeRect(x + 1, y + 1, T - 2, T - 2);
          if (!b?.used) {
            ctx.fillStyle = '#fff'; ctx.font = 'bold 18px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
            ctx.fillText('?', x + T / 2, y + T / 2 + 1 + Math.sin(frame / 10) * 1);
          }
        }
      }
    }
    // Fichas
    for (const c of level.coins) {
      if (c.got) continue;
      const w = Math.abs(Math.sin(frame / 12 + c.x)) * 7 + 2;
      ctx.fillStyle = COLORS.coin; ctx.beginPath(); ctx.ellipse(c.x, c.y, w, 9, 0, 0, 7); ctx.fill();
      ctx.fillStyle = 'rgba(0,0,0,.15)'; ctx.fillRect(c.x - 1, c.y - 5, 2, 10);
    }
    // Inimigos (borrões)
    for (const e of level.enemies) {
      if (!e.alive && e.squash <= 0) continue;
      ctx.fillStyle = COLORS.enemy;
      const h = e.alive ? e.h + Math.sin(frame / 6 + e.x) * 1.5 : 5;
      ctx.beginPath(); ctx.ellipse(e.x + e.w / 2, e.y + e.h - h / 2, e.w / 2 + 2, h / 2, 0, 0, 7); ctx.fill();
      if (e.alive) {
        ctx.fillStyle = '#fff'; ctx.fillRect(e.x + 4, e.y + 5, 5, 5); ctx.fillRect(e.x + 12, e.y + 5, 5, 5);
        ctx.fillStyle = '#1d1a24'; ctx.fillRect(e.x + (e.vx > 0 ? 7 : 4), e.y + 7, 2, 3); ctx.fillRect(e.x + (e.vx > 0 ? 15 : 12), e.y + 7, 2, 3);
      }
    }
    // Bandeira de chegada
    const fx = level.flagX;
    const fy = level.groundTop * T;
    ctx.fillStyle = COLORS.pole; ctx.fillRect(fx, fy - 7 * T, 4, 7 * T);
    ctx.fillStyle = COLORS.hero; ctx.beginPath(); ctx.moveTo(fx + 4, fy - 7 * T); ctx.lineTo(fx + 40, fy - 6.4 * T); ctx.lineTo(fx + 4, fy - 5.8 * T); ctx.fill();
    ctx.fillStyle = '#fff'; ctx.font = 'bold 14px system-ui'; ctx.fillText('?', fx + 18, fy - 6.35 * T);
    // Herói: uma carta com "?"
    if (!(hero.hurt && Math.floor(frame / 4) % 2)) {
      const hx = Math.round(hero.x);
      const hy = Math.round(hero.y);
      const walk = hero.onGround && Math.abs(hero.vx) > 0.3 ? Math.sin(frame / 3) * 3 : 0;
      ctx.fillStyle = COLORS.heroDark;
      ctx.fillRect(hx + 3, hy + hero.h - 4, 4, 4 + walk); ctx.fillRect(hx + hero.w - 7, hy + hero.h - 4, 4, 4 - walk);
      ctx.fillStyle = COLORS.hero;
      ctx.beginPath(); if (ctx.roundRect) ctx.roundRect(hx, hy, hero.w, hero.h - 3, 4); else ctx.rect(hx, hy, hero.w, hero.h - 3); ctx.fill();
      ctx.fillStyle = '#fff';
      ctx.font = 'bold 13px system-ui'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText('?', hx + hero.w / 2 + hero.facing, hy + 12);
      ctx.fillRect(hx + (hero.facing > 0 ? 10 : 3), hy + 3, 5, 3);
    }
    for (const p of particles) { ctx.fillStyle = p.color; ctx.fillRect(p.x, p.y, 3, 3); }
    ctx.restore();
  }

  function loop(t) {
    if (!running) return;
    acc += Math.min(100, t - last);
    last = t;
    while (acc >= 1000 / 60) { step(); acc -= 1000 / 60; if (!running) break; }
    draw();
    if (running) raf = requestAnimationFrame(loop);
  }

  const keyMap = { ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right', ArrowUp: 'jump', KeyW: 'jump', Space: 'jump' };
  const onKey = (down) => (e) => {
    const k = keyMap[e.code];
    if (!k || !running) return;
    keys[k] = down;
    e.preventDefault();
  };
  const kd = onKey(true);
  const ku = onKey(false);
  window.addEventListener('keydown', kd);
  window.addEventListener('keyup', ku);
  window.addEventListener('resize', resize);

  resize();

  return {
    start({ seed = Date.now(), clues = 10 } = {}) {
      resize();
      reset(seed, clues);
      running = true;
      last = performance.now();
      acc = 0;
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(loop);
    },
    pause() { running = false; cancelAnimationFrame(raf); keys = { left: false, right: false, jump: false }; },
    resume() { if (!level || running || stats.lives <= 0) return; running = true; last = performance.now(); raf = requestAnimationFrame(loop); },
    press(k, down) { keys[k] = down; },
    get running() { return running; },
    get stats() { return stats ? { ...stats } : null; },
    penalize() { if (stats) { stats.lives = Math.max(0, stats.lives - 1); emit(); if (stats.lives <= 0) finish(false); } },
    drawIdle() { if (!level) { reset(1, 10); } draw(); },
    // Para testes: avança a simulação sem desenhar.
    _step(n = 1) { for (let i = 0; i < n && running; i++) step(); },
    _level: () => level,
    _hero: () => hero,
  };
}
