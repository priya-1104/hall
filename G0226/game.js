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

  // Whisper Hall single-screen training corridor (960x540)
  const walls = [
    // Outer bounds
    { x: 0, y: 0, w: W, h: 24 },
    { x: 0, y: H - 24, w: W, h: 24 },
    { x: 0, y: 0, w: 24, h: H },
    { x: W - 24, y: 0, w: 24, h: H },
    // Training alcoves & corridor dividers
    { x: 210, y: 24, w: 26, h: 250 },
    { x: 210, y: 365, w: 26, h: 151 },
    { x: 430, y: 155, w: 26, h: 361 },
    { x: 650, y: 24, w: 26, h: 280 },
    { x: 650, y: 395, w: 26, h: 121 },
  ];

  const keys = new Set();
  const pointer = { x: W / 2, y: H / 2, active: false };
  let audioCtx = null;
  let running = false;
  let lastTime = 0;
  let signalTimer = 0;
  let ripples = [];
  let firstInteractionDone = false;

  const player = {
    x: 95,
    y: 270,
    r: 11,
    speed: 145,
    listening: false,
  };

  // Usable training chime (high-contrast interactive object)
  const trainingChime = {
    x: 320,
    y: 100,
    r: 13,
    activated: false,
  };

  // Exit door/beacon at end of Whisper Hall
  const exitBeacon = {
    x: 865,
    y: 270,
    r: 18,
  };

  // Later hazard kept inactive in training layout
  const dormantHazard = {
    x: 545,
    y: 425,
    r: 13,
    active: false,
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
    player.x = 95;
    player.y = 270;
    player.listening = false;
    trainingChime.activated = false;
    firstInteractionDone = false;

    ripples = [];
    signalTimer = 0.35;
    statusText.textContent = "TRAINING: FOLLOW ECHOES";
    sanityText.textContent = "HAZARDS: INACTIVE";
  }

  function startGame() {
    initAudio();
    resetGame();
    running = true;
    retryBtn.disabled = false;
    overlay.classList.add("hidden");
  }

  function endGame() {
    running = false;
    overlay.classList.remove("hidden");
    overlayTitle.textContent = "WHISPER HALL CLEARED";
    overlayDesc.textContent =
      "You followed the faintest echoes to the exit without rushing.";
    statusText.textContent = "SIGNAL: CLEAR";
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

  function completeFirstInteraction() {
    if (!firstInteractionDone) {
      firstInteractionDone = true;
      trainingChime.activated = true;
    }
  }

  function update(dt) {
    if (!running) return;

    player.listening = keys.has("Space");
    if (player.listening) {
      completeFirstInteraction();
    }

    const moveSpeed = player.listening ? player.speed * 0.5 : player.speed;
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

    // Touching the training chime also completes the first interaction
    const distChime = Math.hypot(trainingChime.x - player.x, trainingChime.y - player.y);
    if (distChime < player.r + trainingChime.r + 12) {
      completeFirstInteraction();
    }

    // Faint sound beacon from exit (no time pressure)
    signalTimer -= dt;
    if (signalTimer <= 0) {
      signalTimer = player.listening ? 0.8 : 1.35;
      const distExit = Math.hypot(exitBeacon.x - player.x, exitBeacon.y - player.y);
      const pan = (exitBeacon.x - player.x) / (W * 0.6);
      const proximity = Math.max(0.1, 1 - distExit / W);
      const volume = proximity * (player.listening ? 0.14 : 0.06);
      playFaintTone(520, pan, volume, 0.35);

      ripples.push({
        x: exitBeacon.x,
        y: exitBeacon.y,
        r: 6,
        maxR: player.listening ? 140 : 75,
        alpha: player.listening ? 0.6 : 0.28,
        color: "124, 232, 255",
      });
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
      endGame();
    }
  }

  function drawBackground() {
    // Low-contrast dark architectural floor
    ctx.fillStyle = "#04060a";
    ctx.fillRect(0, 0, W, H);

    // Subtle floor flagstones
    ctx.strokeStyle = "#0b0f17";
    ctx.lineWidth = 1;
    for (let x = 24; x < W - 24; x += 48) {
      ctx.beginPath();
      ctx.moveTo(x, 24);
      ctx.lineTo(x, H - 24);
      ctx.stroke();
    }
    for (let y = 24; y < H - 24; y += 48) {
      ctx.beginPath();
      ctx.moveTo(24, y);
      ctx.lineTo(W - 24, y);
      ctx.stroke();
    }

    // Muted corridor walls
    ctx.fillStyle = "#0e131c";
    for (const w of walls) {
      ctx.fillRect(w.x, w.y, w.w, w.h);
    }
  }

  function render() {
    drawBackground();

    // Acoustic ripples
    for (const rp of ripples) {
      ctx.beginPath();
      ctx.arc(rp.x, rp.y, rp.r, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(${rp.color}, ${rp.alpha.toFixed(3)})`;
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }

    // Inactive later hazard (muted, non-threatening)
    ctx.beginPath();
    ctx.arc(dormantHazard.x, dormantHazard.y, dormantHazard.r, 0, Math.PI * 2);
    ctx.strokeStyle = "rgba(110, 120, 135, 0.25)";
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // Usable object 1: Training Chime (high-contrast cyan/gold)
    ctx.beginPath();
    ctx.arc(trainingChime.x, trainingChime.y, trainingChime.r, 0, Math.PI * 2);
    ctx.fillStyle = trainingChime.activated ? "#5ad2f4" : "#ffd166";
    ctx.fill();
    ctx.strokeStyle = "#fff3cc";
    ctx.lineWidth = 2;
    ctx.stroke();

    // Usable object 2: Exit Beacon (high-contrast cyan)
    ctx.beginPath();
    ctx.arc(exitBeacon.x, exitBeacon.y, exitBeacon.r, 0, Math.PI * 2);
    ctx.fillStyle = "rgba(124, 232, 255, 0.35)";
    ctx.fill();
    ctx.strokeStyle = "#7ce8ff";
    ctx.lineWidth = 2;
    ctx.stroke();

    // Soft darkness mask around player
    const visionRadius = player.listening ? 150 : 185;
    const grad = ctx.createRadialGradient(
      player.x,
      player.y,
      20,
      player.x,
      player.y,
      visionRadius
    );
    grad.addColorStop(0, "rgba(0, 0, 0, 0)");
    grad.addColorStop(1, "rgba(3, 5, 8, 0.88)");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, H);

    // High-contrast Player
    ctx.beginPath();
    ctx.arc(player.x, player.y, player.r, 0, Math.PI * 2);
    ctx.fillStyle = player.listening ? "#7ce8ff" : "#f1f7fa";
    ctx.fill();

    // First-interaction hint (removed after success)
    if (running && !firstInteractionDone) {
      ctx.fillStyle = "#ffd166";
      ctx.font = "12px 'Courier New', monospace";
      ctx.textAlign = "center";
      ctx.fillText("HOLD [SPACE] OR CLICK TO SENSE ECHOES", player.x + 70, player.y - 26);
    }

    if (pointer.active && running) {
      ctx.beginPath();
      ctx.arc(pointer.x, pointer.y, 4, 0, Math.PI * 2);
      ctx.strokeStyle = "rgba(124, 232, 255, 0.55)";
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
    completeFirstInteraction();
    const pos = mapPointerToCanvas(e.clientX, e.clientY);
    pointer.x = pos.x;
    pointer.y = pos.y;
    pointer.active = true;
    ripples.push({
      x: pos.x,
      y: pos.y,
      r: 4,
      maxR: 60,
      alpha: 0.5,
      color: "124, 232, 255",
    });
    const pan = (pos.x - player.x) / (W * 0.6);
    playFaintTone(340, pan, 0.05, 0.2);
  });

  startBtn.addEventListener("click", startGame);
  retryBtn.addEventListener("click", startGame);

  window.requestAnimationFrame(loop);
})();
