(() => {
  const canvas = document.getElementById("game-canvas");
  const ctx = canvas.getContext("2d");
  const overlay = document.getElementById("overlay");
  const overlayTitle = document.getElementById("overlay-title");
  const overlayDesc = document.getElementById("overlay-desc");
  const startBtn = document.getElementById("start-btn");
  const retryBtn = document.getElementById("retry-btn");
  const statusText = document.getElementById("status-text");
  const sanityText = document.getElementById("sanity-text");

  const W = canvas.width;  // 960
  const H = canvas.height; // 540

  // Corridor walls (x, y, w, h) laid out for 960x540
  const walls = [
    // Outer bounds
    { x: 0, y: 0, w: W, h: 20 },
    { x: 0, y: H - 20, w: W, h: 20 },
    { x: 0, y: 0, w: 20, h: H },
    { x: W - 20, y: 0, w: 20, h: H },
    // Inner corridor partitions
    { x: 165, y: 20, w: 24, h: 330 },
    { x: 165, y: 425, w: 24, h: 95 },
    { x: 345, y: 150, w: 24, h: 370 },
    { x: 525, y: 20, w: 24, h: 315 },
    { x: 525, y: 410, w: 24, h: 110 },
    { x: 705, y: 135, w: 24, h: 385 },
    { x: 705, y: 20, w: 24, h: 45 },
  ];

  const keys = new Set();
  const pointer = { x: W / 2, y: H / 2, active: false };
  let audioCtx = null;
  let running = false;
  let lastTime = 0;
  let signalTimer = 0;
  let stalkerTimer = 0;
  let ripples = [];

  const player = {
    x: 85,
    y: 270,
    r: 10,
    speed: 145,
    calm: 100,
    listening: false,
  };

  const exitBeacon = {
    x: 885,
    y: 270,
    r: 16,
  };

  const stalker = {
    x: 445,
    y: 95,
    r: 12,
    speed: 66,
    vy: 1,
  };

  function mapPointerToCanvas(clientX, clientY) {
    const rect = canvas.getBoundingClientRect();
    const scaleX = rect.width > 0 ? W / rect.width : 1;
    const scaleY = rect.height > 0 ? H / rect.height : 1;
    return {
      x: Math.max(0, Math.min(W, (clientX - rect.left) * scaleX)),
      y: Math.max(0, Math.min(H, (clientY - rect.top) * scaleY)),
    };
  }

  function initAudio() {
    if (!audioCtx) {
      const AudioContext = window.AudioContext || window.webkitAudioContext;
      if (AudioContext) {
        audioCtx = new AudioContext();
      }
    }
    if (audioCtx && audioCtx.state === "suspended") {
      audioCtx.resume();
    }
  }

  function playFaintTone(freq, pan, gainVal, duration) {
    if (!audioCtx) return;
    const now = audioCtx.currentTime;
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    const panner = audioCtx.createStereoPanner();

    osc.type = "sine";
    osc.frequency.setValueAtTime(freq, now);
    panner.pan.setValueAtTime(Math.max(-1, Math.min(1, pan)), now);

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(Math.max(0.001, gainVal), now + 0.04);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    osc.connect(panner);
    panner.connect(gain);
    gain.connect(audioCtx.destination);

    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  function resetGame() {
    player.x = 85;
    player.y = 270;
    player.calm = 100;
    player.listening = false;

    stalker.x = 445;
    stalker.y = 95;
    stalker.vy = 1;

    ripples = [];
    signalTimer = 0.4;
    stalkerTimer = 1.1;
    statusText.textContent = "SIGNAL: FAINT";
    sanityText.textContent = "CALM: 100%";
  }

  function startGame() {
    initAudio();
    resetGame();
    running = true;
    retryBtn.disabled = false;
    overlay.classList.add("hidden");
  }

  function endGame(won) {
    running = false;
    overlay.classList.remove("hidden");
    if (won) {
      overlayTitle.textContent = "YOU FOUND THE EXIT";
      overlayDesc.textContent =
        "The faint signal led you out of the dark corridor.";
      statusText.textContent = "SIGNAL: CLEAR";
    } else {
      overlayTitle.textContent = "LOST IN THE DARK";
      overlayDesc.textContent =
        "Something in the corridor answered before you could escape.";
      statusText.textContent = "SIGNAL: LOST";
    }
    startBtn.textContent = "PLAY AGAIN";
  }

  function circleRectCollide(cx, cy, cr, rect) {
    const closestX = Math.max(rect.x, Math.min(cx, rect.x + rect.w));
    const closestY = Math.max(rect.y, Math.min(cy, rect.y + rect.h));
    const dx = cx - closestX;
    const dy = cy - closestY;
    return dx * dx + dy * dy < cr * cr;
  }

  function moveWithWalls(entity, dx, dy) {
    entity.x += dx;
    for (const w of walls) {
      if (circleRectCollide(entity.x, entity.y, entity.r, w)) {
        entity.x -= dx;
        break;
      }
    }
    entity.y += dy;
    for (const w of walls) {
      if (circleRectCollide(entity.x, entity.y, entity.r, w)) {
        entity.y -= dy;
        break;
      }
    }
  }

  function update(dt) {
    if (!running) return;

    player.listening = keys.has("Space");
    const moveSpeed = player.listening ? player.speed * 0.45 : player.speed;

    let mx = 0;
    let my = 0;
    if (keys.has("KeyW") || keys.has("ArrowUp")) my -= 1;
    if (keys.has("KeyS") || keys.has("ArrowDown")) my += 1;
    if (keys.has("KeyA") || keys.has("ArrowLeft")) mx -= 1;
    if (keys.has("KeyD") || keys.has("ArrowRight")) mx += 1;

    if (mx !== 0 || my !== 0) {
      const len = Math.hypot(mx, my);
      moveWithWalls(player, (mx / len) * moveSpeed * dt, (my / len) * moveSpeed * dt);
    }

    const distToPlayer = Math.hypot(player.x - stalker.x, player.y - stalker.y);
    if (distToPlayer < 200) {
      const angle = Math.atan2(player.y - stalker.y, player.x - stalker.x);
      moveWithWalls(
        stalker,
        Math.cos(angle) * stalker.speed * dt,
        Math.sin(angle) * stalker.speed * dt
      );
    } else {
      const prevY = stalker.y;
      moveWithWalls(stalker, 0, stalker.vy * stalker.speed * dt);
      if (Math.abs(stalker.y - prevY) < 0.01) {
        stalker.vy *= -1;
      }
    }

    if (distToPlayer < 145) {
      player.calm = Math.max(0, player.calm - 24 * dt);
    } else {
      player.calm = Math.min(100, player.calm + 6 * dt);
    }
    sanityText.textContent = `CALM: ${Math.round(player.calm)}%`;

    signalTimer -= dt;
    if (signalTimer <= 0) {
      signalTimer = player.listening ? 0.75 : 1.25;
      const distExit = Math.hypot(exitBeacon.x - player.x, exitBeacon.y - player.y);
      const pan = (exitBeacon.x - player.x) / (W * 0.6);
      const proximity = Math.max(0.08, 1 - distExit / W);
      const volume = proximity * (player.listening ? 0.14 : 0.06);
      playFaintTone(520, pan, volume, 0.35);

      ripples.push({
        x: exitBeacon.x,
        y: exitBeacon.y,
        r: 6,
        maxR: player.listening ? 130 : 70,
        alpha: player.listening ? 0.55 : 0.25,
        color: "120, 195, 220",
      });
    }

    stalkerTimer -= dt;
    if (stalkerTimer <= 0) {
      stalkerTimer = 1.6;
      if (distToPlayer < 300) {
        const pan = (stalker.x - player.x) / (W * 0.6);
        const volume = Math.max(0.02, (1 - distToPlayer / 300) * 0.12);
        playFaintTone(95, pan, volume, 0.45);
        ripples.push({
          x: stalker.x,
          y: stalker.y,
          r: 6,
          maxR: 85,
          alpha: 0.4,
          color: "210, 70, 70",
        });
      }
    }

    for (let i = ripples.length - 1; i >= 0; i--) {
      const rp = ripples[i];
      rp.r += 75 * dt;
      rp.alpha -= 0.32 * dt;
      if (rp.alpha <= 0 || rp.r >= rp.maxR) {
        ripples.splice(i, 1);
      }
    }

    const distExit = Math.hypot(exitBeacon.x - player.x, exitBeacon.y - player.y);
    if (distExit < player.r + exitBeacon.r) {
      endGame(true);
      return;
    }
    if (distToPlayer < player.r + stalker.r || player.calm <= 0) {
      endGame(false);
    }
  }

  function render() {
    ctx.fillStyle = "#030406";
    ctx.fillRect(0, 0, W, H);

    ctx.fillStyle = "#10151e";
    for (const w of walls) {
      ctx.fillRect(w.x, w.y, w.w, w.h);
    }

    for (const rp of ripples) {
      ctx.beginPath();
      ctx.arc(rp.x, rp.y, rp.r, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(${rp.color}, ${rp.alpha.toFixed(3)})`;
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }

    const distExit = Math.hypot(exitBeacon.x - player.x, exitBeacon.y - player.y);
    const exitAlpha = Math.max(0.1, 1 - distExit / 280);
    ctx.beginPath();
    ctx.arc(exitBeacon.x, exitBeacon.y, exitBeacon.r, 0, Math.PI * 2);
    ctx.fillStyle = `rgba(110, 200, 225, ${exitAlpha * 0.45})`;
    ctx.fill();

    const distStalker = Math.hypot(stalker.x - player.x, stalker.y - player.y);
    if (distStalker < 170) {
      const stalkerAlpha = 1 - distStalker / 170;
      ctx.beginPath();
      ctx.arc(stalker.x, stalker.y, stalker.r, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(210, 60, 60, ${stalkerAlpha * 0.85})`;
      ctx.fill();
    }

    const visionRadius = player.listening ? 115 : 145;
    const grad = ctx.createRadialGradient(
      player.x,
      player.y,
      14,
      player.x,
      player.y,
      visionRadius
    );
    grad.addColorStop(0, "rgba(0, 0, 0, 0)");
    grad.addColorStop(1, "rgba(2, 3, 5, 0.96)");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, H);

    ctx.beginPath();
    ctx.arc(player.x, player.y, player.r, 0, Math.PI * 2);
    ctx.fillStyle = player.listening ? "#8ecae6" : "#d8e2eb";
    ctx.fill();

    if (pointer.active && running) {
      ctx.beginPath();
      ctx.arc(pointer.x, pointer.y, 4, 0, Math.PI * 2);
      ctx.strokeStyle = "rgba(142, 202, 230, 0.45)";
      ctx.lineWidth = 1;
      ctx.stroke();
    }
  }

  function loop(timestamp) {
    const dt = Math.min(0.05, (timestamp - lastTime) / 1000 || 0);
    lastTime = timestamp;

    update(dt);
    render();

    window.requestAnimationFrame(loop);
  }

  window.addEventListener("keydown", (e) => {
    if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Space"].includes(e.code)) {
      e.preventDefault();
    }
    keys.add(e.code);
  });

  window.addEventListener("keyup", (e) => {
    keys.delete(e.code);
  });

  canvas.addEventListener("pointermove", (e) => {
    const pos = mapPointerToCanvas(e.clientX, e.clientY);
    pointer.x = pos.x;
    pointer.y = pos.y;
    pointer.active = true;
  });

  canvas.addEventListener("pointerdown", (e) => {
    if (!running) return;
    const pos = mapPointerToCanvas(e.clientX, e.clientY);
    pointer.x = pos.x;
    pointer.y = pos.y;
    pointer.active = true;
    ripples.push({
      x: pos.x,
      y: pos.y,
      r: 4,
      maxR: 55,
      alpha: 0.45,
      color: "160, 210, 230",
    });
    const pan = (pos.x - player.x) / (W * 0.6);
    playFaintTone(340, pan, 0.05, 0.2);
  });

  startBtn.addEventListener("click", startGame);
  retryBtn.addEventListener("click", startGame);

  window.requestAnimationFrame(loop);
})();
