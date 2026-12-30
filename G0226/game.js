(() => {
  const canvas = document.getElementById("game-canvas");
  const ctx = canvas.getContext("2d");
  const overlay = document.getElementById("overlay");
  const overlayTitle = document.getElementById("overlay-title");
  const overlayDesc = document.getElementById("overlay-desc");
  const startBtn = document.getElementById("start-btn");
  const statusText = document.getElementById("status-text");
  const sanityText = document.getElementById("sanity-text");

  const W = canvas.width;
  const H = canvas.height;

  // Corridor walls (x, y, w, h)
  const walls = [
    // Outer bounds
    { x: 0, y: 0, w: W, h: 20 },
    { x: 0, y: H - 20, w: W, h: 20 },
    { x: 0, y: 0, w: 20, h: H },
    { x: W - 20, y: 0, w: 20, h: H },
    // Inner corridor partitions
    { x: 140, y: 20, w: 22, h: 310 },
    { x: 140, y: 400, w: 22, h: 80 },
    { x: 290, y: 150, w: 22, h: 330 },
    { x: 440, y: 20, w: 22, h: 290 },
    { x: 440, y: 380, w: 22, h: 100 },
    { x: 590, y: 130, w: 22, h: 350 },
    { x: 590, y: 20, w: 22, h: 45 },
  ];

  const keys = new Set();
  let audioCtx = null;
  let running = false;
  let lastTime = 0;
  let signalTimer = 0;
  let stalkerTimer = 0;
  let ripples = [];

  const player = {
    x: 75,
    y: 250,
    r: 10,
    speed: 135,
    calm: 100,
    listening: false,
  };

  const exitBeacon = {
    x: 735,
    y: 250,
    r: 16,
  };

  const stalker = {
    x: 370,
    y: 90,
    r: 12,
    speed: 62,
    vx: 0,
    vy: 1,
  };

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
    player.x = 75;
    player.y = 250;
    player.calm = 100;
    player.listening = false;

    stalker.x = 370;
    stalker.y = 90;
    stalker.vx = 0;
    stalker.vy = 1;

    ripples = [];
    signalTimer = 0.4;
    stalkerTimer = 1.1;
    statusText.textContent = "SIGNAL: FAINT";
    sanityText.textContent = "CALM: 100%";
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

    // Stalker patrols vertically and drifts toward player when close
    const distToPlayer = Math.hypot(player.x - stalker.x, player.y - stalker.y);
    if (distToPlayer < 190) {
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

    // Calm / sanity drain when stalker is near
    if (distToPlayer < 140) {
      player.calm = Math.max(0, player.calm - 24 * dt);
    } else {
      player.calm = Math.min(100, player.calm + 6 * dt);
    }
    sanityText.textContent = `CALM: ${Math.round(player.calm)}%`;

    // Faint sound beacon from exit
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
        maxR: player.listening ? 120 : 65,
        alpha: player.listening ? 0.55 : 0.25,
        color: "120, 195, 220",
      });
    }

    // Stalker low-frequency pulse
    stalkerTimer -= dt;
    if (stalkerTimer <= 0) {
      stalkerTimer = 1.6;
      if (distToPlayer < 280) {
        const pan = (stalker.x - player.x) / (W * 0.6);
        const volume = Math.max(0.02, (1 - distToPlayer / 280) * 0.12);
        playFaintTone(95, pan, volume, 0.45);
        ripples.push({
          x: stalker.x,
          y: stalker.y,
          r: 6,
          maxR: 80,
          alpha: 0.4,
          color: "210, 70, 70",
        });
      }
    }

    // Update acoustic ripples
    for (let i = ripples.length - 1; i >= 0; i--) {
      const rp = ripples[i];
      rp.r += 75 * dt;
      rp.alpha -= 0.32 * dt;
      if (rp.alpha <= 0 || rp.r >= rp.maxR) {
        ripples.splice(i, 1);
      }
    }

    // Win / Lose checks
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

    // Subtle corridor walls
    ctx.fillStyle = "#10151e";
    for (const w of walls) {
      ctx.fillRect(w.x, w.y, w.w, w.h);
    }

    // Acoustic ripples
    for (const rp of ripples) {
      ctx.beginPath();
      ctx.arc(rp.x, rp.y, rp.r, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(${rp.color}, ${rp.alpha.toFixed(3)})`;
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }

    // Exit beacon (very faint unless close)
    const distExit = Math.hypot(exitBeacon.x - player.x, exitBeacon.y - player.y);
    const exitAlpha = Math.max(0.1, 1 - distExit / 260);
    ctx.beginPath();
    ctx.arc(exitBeacon.x, exitBeacon.y, exitBeacon.r, 0, Math.PI * 2);
    ctx.fillStyle = `rgba(110, 200, 225, ${exitAlpha * 0.45})`;
    ctx.fill();

    // Stalker (only visible when close)
    const distStalker = Math.hypot(stalker.x - player.x, stalker.y - player.y);
    if (distStalker < 160) {
      const stalkerAlpha = 1 - distStalker / 160;
      ctx.beginPath();
      ctx.arc(stalker.x, stalker.y, stalker.r, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(210, 60, 60, ${stalkerAlpha * 0.85})`;
      ctx.fill();
    }

    // Darkness mask around player
    const visionRadius = player.listening ? 105 : 135;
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

    // Player dot
    ctx.beginPath();
    ctx.arc(player.x, player.y, player.r, 0, Math.PI * 2);
    ctx.fillStyle = player.listening ? "#8ecae6" : "#d8e2eb";
    ctx.fill();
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

  startBtn.addEventListener("click", () => {
    initAudio();
    resetGame();
    running = true;
    overlay.classList.add("hidden");
  });

  // Start single requestAnimationFrame loop
  window.requestAnimationFrame(loop);
})();
