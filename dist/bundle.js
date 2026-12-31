(() => {
  // src/audio.ts
  var SFX_URLS = {
    blip_yousef: "assets/audio/blip_yousef.wav",
    blip_interviewer: "assets/audio/blip_interviewer.wav",
    blip_thought: "assets/audio/blip_thought.wav",
    sfx_glitch: "assets/audio/sfx_glitch.wav",
    sfx_whoosh: "assets/audio/sfx_whoosh.wav",
    sfx_pock: "assets/audio/sfx_pock.wav",
    sfx_thud: "assets/audio/sfx_thud.wav",
    sfx_refuse: "assets/audio/sfx_refuse.wav",
    sfx_select: "assets/audio/sfx_select.wav",
    sfx_pause: "assets/audio/sfx_pause.wav"
  };
  var AudioEngine = class {
    ctx = null;
    masterGain = null;
    bgmGain = null;
    sfxGain = null;
    sfxBuffers = /* @__PURE__ */ new Map();
    bgmBuffers = /* @__PURE__ */ new Map();
    currentBgmSource = null;
    currentBgmFile = null;
    currentMode = "none";
    unlocked = false;
    loadingStarted = false;
    muted = false;
    blipCooldown = 0;
    glitchAudioTimer = 0;
    unlock() {
      if (this.unlocked && this.ctx) {
        if (this.ctx.state === "suspended") {
          void this.ctx.resume();
        }
        return;
      }
      try {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return;
        this.ctx = new AC();
        this.masterGain = this.ctx.createGain();
        this.masterGain.gain.value = this.muted ? 0 : 1;
        this.masterGain.connect(this.ctx.destination);
        this.bgmGain = this.ctx.createGain();
        this.bgmGain.gain.value = 0.34;
        this.bgmGain.connect(this.masterGain);
        this.sfxGain = this.ctx.createGain();
        this.sfxGain.gain.value = 0.65;
        this.sfxGain.connect(this.masterGain);
        this.unlocked = true;
        if (this.ctx.state === "suspended") {
          void this.ctx.resume();
        }
        if (!this.loadingStarted) {
          this.loadingStarted = true;
          void this.preloadAll();
        }
      } catch {
      }
    }
    async preloadAll() {
      if (!this.ctx) return;
      const loadBuf = async (url) => {
        try {
          const res = await fetch(url);
          if (!res.ok) return null;
          const ab = await res.arrayBuffer();
          return await this.ctx.decodeAudioData(ab);
        } catch {
          return null;
        }
      };
      const sfxEntries = Object.entries(SFX_URLS);
      await Promise.all([
        ...sfxEntries.map(async ([name, url]) => {
          const buf = await loadBuf(url);
          if (buf) this.sfxBuffers.set(name, buf);
        }),
        loadBuf("assets/audio/bgm_room.mp3").then((b) => {
          if (b) {
            this.bgmBuffers.set("room", b);
            if (this.currentMode === "room" || this.currentMode === "room_glitch" || this.currentMode === "room_warm" || this.currentMode === "near_silence") {
              this.applyBgmMode(this.currentMode, true);
            }
          }
        }),
        loadBuf("assets/audio/bgm_moon.mp3").then((b) => {
          if (b) {
            this.bgmBuffers.set("moon", b);
            if (this.currentMode === "moon" || this.currentMode === "moon_stage3") {
              this.applyBgmMode(this.currentMode, true);
            }
          }
        })
      ]);
    }
    toggleMute() {
      this.muted = !this.muted;
      if (this.masterGain && this.ctx) {
        this.masterGain.gain.setTargetAtTime(this.muted ? 0 : 1, this.ctx.currentTime, 0.03);
      }
      return this.muted;
    }
    setBgmMode(mode) {
      if (this.currentMode === mode) return;
      this.currentMode = mode;
      this.applyBgmMode(mode, false);
    }
    applyBgmMode(mode, forceRestart) {
      if (!this.ctx || !this.bgmGain) return;
      const now = this.ctx.currentTime;
      if (mode === "none") {
        this.bgmGain.gain.setTargetAtTime(0, now, 0.08);
        if (this.currentBgmSource) {
          try {
            this.currentBgmSource.stop(now + 0.15);
          } catch {
          }
          this.currentBgmSource = null;
          this.currentBgmFile = null;
        }
        return;
      }
      const wantedFile = mode === "moon" || mode === "moon_stage3" ? "moon" : "room";
      const buf = this.bgmBuffers.get(wantedFile);
      if (!buf) return;
      if (forceRestart || this.currentBgmFile !== wantedFile || !this.currentBgmSource) {
        if (this.currentBgmSource) {
          try {
            this.currentBgmSource.stop(now + 0.05);
          } catch {
          }
        }
        const src = this.ctx.createBufferSource();
        src.buffer = buf;
        src.loop = true;
        src.connect(this.bgmGain);
        src.start(now);
        this.currentBgmSource = src;
        this.currentBgmFile = wantedFile;
      }
      let targetGain = 0.34;
      let targetRate = 1;
      if (mode === "room") {
        targetGain = 0.34;
        targetRate = 1;
      } else if (mode === "room_glitch") {
        targetGain = 0.3;
        targetRate = 0.965;
      } else if (mode === "moon") {
        targetGain = 0.36;
        targetRate = 1;
      } else if (mode === "moon_stage3") {
        targetGain = 0.32;
        targetRate = 0.86;
      } else if (mode === "room_warm") {
        targetGain = 0.24;
        targetRate = 1;
      } else if (mode === "near_silence") {
        targetGain = 0.03;
        targetRate = 0.99;
      }
      this.bgmGain.gain.setTargetAtTime(targetGain, now, 0.35);
      if (this.currentBgmSource) {
        this.currentBgmSource.playbackRate.setTargetAtTime(targetRate, now, 0.25);
      }
    }
    update(dt, glitchStage) {
      if (this.blipCooldown > 0) this.blipCooldown -= dt;
      if (!this.ctx || !this.currentBgmSource || this.muted) return;
      if (this.currentMode === "room_glitch" && glitchStage >= 1) {
        this.glitchAudioTimer += dt;
        const wobble = Math.sin(this.glitchAudioTimer * 2.4) * (glitchStage === 2 ? 0.025 : 0.012);
        this.currentBgmSource.playbackRate.setValueAtTime(0.965 + wobble, this.ctx.currentTime);
      } else if (this.currentMode === "moon_stage3") {
        this.glitchAudioTimer += dt;
        const dip = Math.sin(this.glitchAudioTimer * 7.5) > 0.75 ? -0.14 : 0;
        this.currentBgmSource.playbackRate.setValueAtTime(0.86 + dip, this.ctx.currentTime);
      }
    }
    playBlip(speaker, isThought = false) {
      if (this.blipCooldown > 0) return;
      this.blipCooldown = 0.055;
      const name = isThought ? "blip_thought" : speaker === "Yousef" ? "blip_yousef" : "blip_interviewer";
      const jitter = 0.96 + Math.random() * 0.08;
      this.playSfx(name, isThought ? 0.35 : 0.45, jitter);
    }
    playSfx(name, volume = 0.75, rate = 1) {
      if (!this.ctx || !this.sfxGain || this.muted) return;
      const buf = this.sfxBuffers.get(name);
      if (!buf) return;
      try {
        const src = this.ctx.createBufferSource();
        src.buffer = buf;
        src.playbackRate.value = rate;
        const g = this.ctx.createGain();
        g.gain.value = volume;
        src.connect(g);
        g.connect(this.sfxGain);
        src.start();
      } catch {
      }
    }
  };

  // src/font.ts
  var GLYPHS = {
    A: [".XX.", "X..X", "XXXX", "X..X", "X..X", "...."],
    B: ["XXX.", "X..X", "XXX.", "X..X", "XXX.", "...."],
    C: [".XXX", "X...", "X...", "X...", ".XXX", "...."],
    D: ["XXX.", "X..X", "X..X", "X..X", "XXX.", "...."],
    E: ["XXXX", "X...", "XXX.", "X...", "XXXX", "...."],
    F: ["XXXX", "X...", "XXX.", "X...", "X...", "...."],
    G: [".XXX", "X...", "X.XX", "X..X", ".XXX", "...."],
    H: ["X..X", "X..X", "XXXX", "X..X", "X..X", "...."],
    I: ["XXX.", ".X..", ".X..", ".X..", "XXX.", "...."],
    J: ["..XX", "...X", "...X", "X..X", ".XX.", "...."],
    K: ["X..X", "X.X.", "XX..", "X.X.", "X..X", "...."],
    L: ["X...", "X...", "X...", "X...", "XXXX", "...."],
    M: ["X..X", "XXXX", "XXXX", "X..X", "X..X", "...."],
    N: ["X..X", "XX.X", "X.XX", "X..X", "X..X", "...."],
    O: [".XX.", "X..X", "X..X", "X..X", ".XX.", "...."],
    P: ["XXX.", "X..X", "XXX.", "X...", "X...", "...."],
    Q: [".XX.", "X..X", "X..X", "X.XX", ".XXX", "...."],
    R: ["XXX.", "X..X", "XXX.", "X.X.", "X..X", "...."],
    S: [".XXX", "X...", ".XX.", "...X", "XXX.", "...."],
    T: ["XXX.", ".X..", ".X..", ".X..", ".X..", "...."],
    U: ["X..X", "X..X", "X..X", "X..X", ".XX.", "...."],
    V: ["X..X", "X..X", "X..X", ".XX.", ".XX.", "...."],
    W: ["X..X", "X..X", "XXXX", "XXXX", "X..X", "...."],
    X: ["X..X", ".XX.", ".XX.", ".XX.", "X..X", "...."],
    Y: ["X..X", "X..X", ".XX.", ".X..", ".X..", "...."],
    Z: ["XXXX", "..X.", ".X..", "X...", "XXXX", "...."],
    a: ["....", ".XX.", "..XX", "X..X", ".XXX", "...."],
    b: ["X...", "XXX.", "X..X", "X..X", "XXX.", "...."],
    c: ["....", ".XXX", "X...", "X...", ".XXX", "...."],
    d: ["...X", ".XXX", "X..X", "X..X", ".XXX", "...."],
    e: ["....", ".XX.", "XXXX", "X...", ".XXX", "...."],
    f: ["..XX", ".X..", "XXX.", ".X..", ".X..", "...."],
    g: ["....", ".XXX", "X..X", ".XXX", "...X", ".XX."],
    h: ["X...", "XXX.", "X..X", "X..X", "X..X", "...."],
    i: [".X..", "....", ".X..", ".X..", ".X..", "...."],
    j: ["..X.", "....", "..X.", "..X.", "X.X.", ".X.."],
    k: ["X...", "X.X.", "XX..", "X.X.", "X..X", "...."],
    l: [".X..", ".X..", ".X..", ".X..", "..X.", "...."],
    m: ["....", "XXXX", "X.XX", "X..X", "X..X", "...."],
    n: ["....", "XXX.", "X..X", "X..X", "X..X", "...."],
    o: ["....", ".XX.", "X..X", "X..X", ".XX.", "...."],
    p: ["....", "XXX.", "X..X", "XXX.", "X...", "X..."],
    q: ["....", ".XXX", "X..X", ".XXX", "...X", "...X"],
    r: ["....", "X.XX", "XX..", "X...", "X...", "...."],
    s: ["....", ".XXX", "XX..", "..XX", "XXX.", "...."],
    t: [".X..", "XXX.", ".X..", ".X..", "..X.", "...."],
    u: ["....", "X..X", "X..X", "X..X", ".XXX", "...."],
    v: ["....", "X..X", "X..X", ".XX.", ".XX.", "...."],
    w: ["....", "X..X", "X..X", "XXXX", "X.XX", "...."],
    x: ["....", "X..X", ".XX.", ".XX.", "X..X", "...."],
    y: ["....", "X..X", "X..X", ".XXX", "...X", ".XX."],
    z: ["....", "XXXX", "..X.", ".X..", "XXXX", "...."],
    "0": [".XX.", "X.XX", "XX.X", "X..X", ".XX.", "...."],
    "1": [".X..", "XX..", ".X..", ".X..", "XXX.", "...."],
    "2": ["XXX.", "...X", ".XX.", "X...", "XXXX", "...."],
    "3": ["XXX.", "...X", ".XX.", "...X", "XXX.", "...."],
    "4": ["X..X", "X..X", "XXXX", "...X", "...X", "...."],
    "5": ["XXXX", "X...", "XXX.", "...X", "XXX.", "...."],
    "6": [".XXX", "X...", "XXX.", "X..X", ".XX.", "...."],
    "7": ["XXXX", "...X", "..X.", ".X..", ".X..", "...."],
    "8": [".XX.", "X..X", ".XX.", "X..X", ".XX.", "...."],
    "9": [".XX.", "X..X", ".XXX", "...X", "XXX.", "...."],
    ".": ["....", "....", "....", "....", ".X..", "...."],
    ",": ["....", "....", "....", "..X.", "..X.", ".X.."],
    "!": [".X..", ".X..", ".X..", "....", ".X..", "...."],
    "?": [".XX.", "X..X", "..X.", "....", "..X.", "...."],
    "'": [".X..", ".X..", "....", "....", "....", "...."],
    '"': ["X.X.", "X.X.", "....", "....", "....", "...."],
    "-": ["....", "....", "XXX.", "....", "....", "...."],
    ":": ["....", ".X..", "....", ".X..", "....", "...."],
    ";": ["....", ".X..", "....", ".X..", "X...", "...."],
    "/": ["...X", "..X.", ".X..", "X...", "....", "...."],
    "(": ["..X.", ".X..", ".X..", ".X..", "..X.", "...."],
    ")": [".X..", "..X.", "..X.", "..X.", ".X..", "...."],
    "[": [".XX.", ".X..", ".X..", ".X..", ".XX.", "...."],
    "]": [".XX.", "..X.", "..X.", "..X.", ".XX.", "...."],
    " ": ["....", "....", "....", "....", "....", "...."]
  };
  function charAdvance(ch, bold) {
    const extra = bold ? 1 : 0;
    if (ch === " ") return 3;
    if (ch === "i" || ch === "l" || ch === "!" || ch === "." || ch === "," || ch === "'" || ch === ":") return 3 + extra;
    if (ch === "I" || ch === "t" || ch === "T" || ch === "-" || ch === "(" || ch === ")") return 4 + extra;
    return 5 + extra;
  }
  function parseStyledText(raw) {
    const runs = [];
    const parts = raw.split("**");
    for (let i = 0; i < parts.length; i++) {
      if (parts[i].length > 0) {
        runs.push({ text: parts[i], bold: i % 2 === 1 });
      }
    }
    return runs;
  }
  function plainTextLength(raw) {
    return raw.replace(/\*\*/g, "").length;
  }
  function measurePixelText(raw, scale = 1) {
    const runs = parseStyledText(raw);
    let w = 0;
    for (const r of runs) {
      for (let i = 0; i < r.text.length; i++) {
        w += charAdvance(r.text[i], r.bold);
      }
    }
    return w * scale;
  }
  function wrapPixelText(raw, maxWidth) {
    const runs = parseStyledText(raw);
    const tokens = [];
    for (const run of runs) {
      const pieces = run.text.split(/( +)/);
      for (const p of pieces) {
        if (!p) continue;
        tokens.push({ text: p, bold: run.bold, isSpace: p[0] === " " });
      }
    }
    const lines = [];
    let currentRuns = [];
    let currentW = 0;
    const tokenWidth = (t, bold) => {
      let w = 0;
      for (let i = 0; i < t.length; i++) w += charAdvance(t[i], bold);
      return w;
    };
    for (const tok of tokens) {
      const tw = tokenWidth(tok.text, tok.bold);
      if (tok.isSpace && currentRuns.length === 0) continue;
      if (!tok.isSpace && currentW > 0 && currentW + tw > maxWidth) {
        if (currentRuns.length > 0 && currentRuns[currentRuns.length - 1].text.trim() === "") {
          const sp = currentRuns.pop();
          currentW -= tokenWidth(sp.text, sp.bold);
        }
        lines.push({ runs: currentRuns, width: currentW });
        currentRuns = [];
        currentW = 0;
      }
      currentRuns.push({ text: tok.text, bold: tok.bold });
      currentW += tw;
    }
    if (currentRuns.length > 0) {
      lines.push({ runs: currentRuns, width: currentW });
    }
    return lines;
  }
  function drawGlyph(ctx, ch, x, y, bold, scale) {
    const g = GLYPHS[ch] ?? GLYPHS[ch.toUpperCase()] ?? GLYPHS[" "];
    for (let r = 0; r < g.length; r++) {
      const row = g[r];
      for (let c = 0; c < row.length; c++) {
        if (row[c] === "X") {
          ctx.fillRect(x + c * scale, y + r * scale, scale, scale);
          if (bold) {
            ctx.fillRect(x + (c + 1) * scale, y + r * scale, scale, scale);
          }
        }
      }
    }
  }
  function drawPixelText(ctx, raw, x, y, color, options) {
    const scale = options?.scale ?? 1;
    const align = options?.align ?? "left";
    const maxChars = options?.maxChars ?? 99999;
    const totalW = measurePixelText(raw, scale);
    let startX = x | 0;
    if (align === "center") startX = Math.round(x - totalW / 2);
    else if (align === "right") startX = Math.round(x - totalW);
    const runs = parseStyledText(raw);
    let cx = startX;
    let count = 0;
    const iy = y | 0;
    for (const run of runs) {
      for (let i = 0; i < run.text.length; i++) {
        if (count >= maxChars) return;
        const ch = run.text[i];
        if (options?.shadowColor) {
          ctx.fillStyle = options.shadowColor;
          drawGlyph(ctx, ch, cx + scale, iy + scale, run.bold, scale);
        }
        ctx.fillStyle = run.bold && options?.boldColor ? options.boldColor : color;
        drawGlyph(ctx, ch, cx, iy, run.bold, scale);
        cx += charAdvance(ch, run.bold) * scale;
        count++;
      }
    }
  }
  function drawWrappedPixelText(ctx, lines, x, y, color, options) {
    const lh = options?.lineHeight ?? 8;
    const align = options?.align ?? "left";
    let remaining = options?.maxChars ?? 99999;
    for (let li = 0; li < lines.length; li++) {
      if (remaining <= 0) break;
      const line = lines[li];
      let cx = align === "center" ? Math.round(x - line.width / 2) : x | 0;
      const cy = y + li * lh | 0;
      for (const run of line.runs) {
        for (let i = 0; i < run.text.length; i++) {
          if (remaining <= 0) return;
          const ch = run.text[i];
          if (options?.shadowColor) {
            ctx.fillStyle = options.shadowColor;
            drawGlyph(ctx, ch, cx + 1, cy + 1, run.bold, 1);
          }
          ctx.fillStyle = run.bold && options?.boldColor ? options.boldColor : color;
          drawGlyph(ctx, ch, cx, cy, run.bold, 1);
          cx += charAdvance(ch, run.bold);
          remaining--;
        }
      }
    }
  }

  // src/palette.ts
  var PAL = {
    // Yousef
    yHair: "#151a2e",
    yHairShadow: "#0c0f1c",
    ySkin: "#e8a870",
    ySkinShade: "#c8845a",
    yHoodie: "#1c1c1e",
    yHoodieLight: "#2e2e36",
    yJeans: "#3a5f9a",
    yJeansShade: "#2a4673",
    yShoes: "#3a2a22",
    // Interviewer
    iOutline: "#140e10",
    iHair: "#2b1f1f",
    iHairLight: "#4a3430",
    iSkin: "#f0a870",
    iSkinShade: "#d58a5c",
    iShirt: "#72843f",
    iShirtShade: "#556330",
    iTrousers: "#2a456a",
    iShoes: "#6b3f26",
    // Meeting room (Act 1 & Act 3)
    wall: "#e6d9bf",
    wallShade: "#cbbd9f",
    floor: "#8c6a4a",
    table: "#a0714a",
    tableLight: "#c28d5f",
    sunlight: "#ffe9a6",
    coolShadow: "#3d3a5c",
    tealAccent: "#3e8a8a",
    // Moon scene
    space: "#14123a",
    sky: "#231f5c",
    stars: "#f4f1ff",
    ground: "#b9b4d9",
    groundShade: "#8f89bd",
    craters: "#6b6598",
    earthBlue: "#3d7ee0",
    earthGreen: "#4aa86b",
    // Glitch accents & UI
    magenta: "#ff3d9a",
    cyan: "#3de6ff",
    nearBlack: "#0b0b14",
    panel: "#14121f",
    textCream: "#f4ecd8",
    speakerTag: "#ffcf6b",
    thoughtText: "#a9c4e8"
  };
  function drawDitherVignette(ctx, _color, strength) {
    if (strength <= 0) return;
    const b1 = Math.round(8 * strength);
    const b2 = Math.round(16 * strength);
    const b3 = Math.round(24 * strength);
    const bands = [
      [b1, 0.22 * strength],
      [b2, 0.12 * strength],
      [b3, 0.06 * strength]
    ];
    for (const [b, alpha] of bands) {
      if (b <= 0) continue;
      ctx.fillStyle = `rgba(11, 11, 20, ${Math.min(0.45, alpha)})`;
      ctx.fillRect(0, 0, 320, b);
      ctx.fillRect(0, 180 - b, 320, b);
      ctx.fillRect(0, b, b, 180 - b * 2);
      ctx.fillRect(320 - b, b, b, 180 - b * 2);
    }
  }

  // src/glitch.ts
  var GlitchEffect = class {
    scratch;
    sctx;
    timer = 0;
    pulseTimer = 0;
    activeBurst = 0;
    seed = 1337;
    // Exposed room-object glitch signals
    clockJump = false;
    posterScramble = false;
    lightFlicker = false;
    chairFlicker = false;
    shakeX = 0;
    shakeY = 0;
    lastFlashTime = -10;
    staticFramesLeft = 0;
    constructor() {
      this.scratch = document.createElement("canvas");
      this.scratch.width = 320;
      this.scratch.height = 180;
      const ctx = this.scratch.getContext("2d");
      ctx.imageSmoothingEnabled = false;
      this.sctx = ctx;
    }
    rand() {
      this.seed = this.seed * 1664525 + 1013904223 >>> 0;
      return this.seed / 4294967296;
    }
    reset() {
      this.timer = 0;
      this.pulseTimer = 0;
      this.activeBurst = 0;
      this.clockJump = false;
      this.posterScramble = false;
      this.lightFlicker = false;
      this.chairFlicker = false;
      this.shakeX = 0;
      this.shakeY = 0;
      this.staticFramesLeft = 0;
    }
    update(dt, stage, onCrackle) {
      this.timer += dt;
      this.shakeX = 0;
      this.shakeY = 0;
      this.clockJump = false;
      this.posterScramble = false;
      this.lightFlicker = false;
      this.chairFlicker = false;
      if (stage === 0) {
        this.activeBurst = 0;
        return;
      }
      if (this.activeBurst > 0) {
        this.activeBurst -= dt;
      }
      if (this.staticFramesLeft > 0) {
        this.staticFramesLeft--;
      }
      this.pulseTimer -= dt;
      if (this.pulseTimer <= 0) {
        if (stage === 1) {
          this.pulseTimer = 2.2 + this.rand() * 1.8;
          this.activeBurst = 0.14;
          if (onCrackle && this.rand() < 0.65) onCrackle();
        } else if (stage === 2) {
          this.pulseTimer = 0.85 + this.rand() * 0.9;
          this.activeBurst = 0.22;
          if (onCrackle && this.rand() < 0.7) onCrackle();
        } else {
          this.pulseTimer = 0.38 + this.rand() * 0.28;
          this.activeBurst = 0.26;
          if (this.timer - this.lastFlashTime >= 0.42) {
            this.lastFlashTime = this.timer;
            this.staticFramesLeft = 2;
          }
          if (onCrackle) onCrackle();
        }
      }
      if (this.activeBurst > 0) {
        if (stage >= 1) {
          this.clockJump = this.rand() < 0.65;
          this.lightFlicker = this.rand() < 0.45;
        }
        if (stage >= 2) {
          this.posterScramble = true;
          this.chairFlicker = this.rand() < 0.55;
          this.shakeX = Math.round((this.rand() - 0.5) * 2);
          this.shakeY = Math.round((this.rand() - 0.5) * 2);
        }
        if (stage === 3) {
          this.shakeX = Math.round((this.rand() - 0.5) * 4);
          this.shakeY = Math.round((this.rand() - 0.5) * 2);
        }
      }
    }
    apply(ctx, stage) {
      if (stage === 0) return;
      this.sctx.clearRect(0, 0, 320, 180);
      this.sctx.drawImage(ctx.canvas, 0, 0);
      if (stage === 1 && this.activeBurst > 0) {
        const bandY = Math.floor(24 + this.rand() * 110);
        const bandH = 4 + Math.floor(this.rand() * 10);
        const shift = this.rand() < 0.5 ? -1 : 1;
        ctx.drawImage(this.scratch, 0, bandY, 320, bandH, shift, bandY, 320, bandH);
        ctx.fillStyle = this.rand() < 0.5 ? PAL.cyan : PAL.magenta;
        ctx.fillRect(Math.floor(this.rand() * 280), bandY, 12, 1);
      }
      if (stage === 2) {
        drawDitherVignette(ctx, PAL.nearBlack, 0.55);
        if (this.activeBurst > 0) {
          const bands = 3;
          for (let i = 0; i < bands; i++) {
            const by = Math.floor(14 + this.rand() * 130);
            const bh = 3 + Math.floor(this.rand() * 9);
            const shift = (this.rand() < 0.5 ? -1 : 1) * (1 + Math.floor(this.rand() * 3));
            ctx.drawImage(this.scratch, 0, by, 320, bh, shift, by, 320, bh);
            ctx.fillStyle = PAL.magenta;
            ctx.fillRect(Math.max(0, shift < 0 ? 319 + shift : 0), by, 1, bh);
            ctx.fillStyle = PAL.cyan;
            ctx.fillRect(Math.min(319, Math.max(0, 40 + i * 95 + shift)), by, 24, 1);
          }
        }
      }
      if (stage === 3) {
        drawDitherVignette(ctx, PAL.nearBlack, 0.9);
        ctx.fillStyle = "rgba(11, 11, 20, 0.18)";
        ctx.fillRect(0, 0, 320, 180);
        if (this.activeBurst > 0) {
          const bands = 6;
          for (let i = 0; i < bands; i++) {
            const by = Math.floor(this.rand() * 164);
            const bh = 3 + Math.floor(this.rand() * 14);
            const shift = (this.rand() < 0.5 ? -1 : 1) * (3 + Math.floor(this.rand() * 9));
            ctx.drawImage(this.scratch, 0, by, 320, bh, shift, by, 320, bh);
            ctx.fillStyle = i % 2 === 0 ? PAL.magenta : PAL.cyan;
            ctx.fillRect(Math.floor(this.rand() * 260), by, 18 + Math.floor(this.rand() * 28), 1);
          }
        }
        if (this.staticFramesLeft > 0) {
          for (let i = 0; i < 45; i++) {
            const sx = Math.floor(this.rand() * 308);
            const sy = Math.floor(this.rand() * 176);
            const sw = 4 + Math.floor(this.rand() * 16);
            ctx.fillStyle = i % 3 === 0 ? PAL.cyan : i % 3 === 1 ? PAL.magenta : PAL.stars;
            ctx.fillRect(sx, sy, sw, 1);
          }
        }
      }
    }
  };

  // src/platform.ts
  var memoryStore = /* @__PURE__ */ new Map();
  var platform = {
    async getSetting(key) {
      try {
        if (window.pillowfort?.storage?.getItem) {
          const res = await Promise.race([
            Promise.resolve(window.pillowfort.storage.getItem(key)),
            new Promise((resolve) => setTimeout(() => resolve(null), 200))
          ]);
          return res;
        }
      } catch {
      }
      try {
        return window.localStorage.getItem(key);
      } catch {
        return memoryStore.get(key) ?? null;
      }
    },
    async setSetting(key, value) {
      memoryStore.set(key, value);
      try {
        if (window.pillowfort?.storage?.setItem) {
          await window.pillowfort.storage.setItem(key, value);
          return;
        }
      } catch {
      }
      try {
        window.localStorage.setItem(key, value);
      } catch {
      }
    },
    setTouchControls(mode) {
      try {
        if (!window.pillowfort?.gamepad?.setControls) return;
        if (mode === "pingpong") {
          window.pillowfort.gamepad.setControls({
            dpad: true,
            buttons: []
          });
        } else {
          window.pillowfort.gamepad.setControls({
            dpad: false,
            buttons: []
          });
        }
      } catch {
      }
    }
  };

  // src/scenes/meetingRoom.ts
  var MeetingRoomScene = class {
    dust = [];
    time = 0;
    bgImage;
    bgCanvas;
    bgReady = false;
    constructor() {
      this.bgCanvas = document.createElement("canvas");
      this.bgCanvas.width = 320;
      this.bgCanvas.height = 180;
      this.bgImage = new Image();
      this.bgImage.onload = () => {
        const bctx = this.bgCanvas.getContext("2d");
        bctx.imageSmoothingEnabled = false;
        bctx.clearRect(0, 0, 320, 180);
        bctx.drawImage(this.bgImage, 0, 0, 320, 180);
        this.bgReady = true;
      };
      this.bgImage.src = "assets/office_bg.png";
      let s = 918273;
      const rng = () => {
        s = s * 1664525 + 1013904223 >>> 0;
        return s / 4294967296;
      };
      for (let i = 0; i < 14; i++) {
        this.dust.push({
          x: 90 + rng() * 86,
          y: 44 + rng() * 76,
          vx: -1.6 + rng() * 3.2,
          vy: -1 + rng() * 2,
          phase: rng() * Math.PI * 2
        });
      }
    }
    update(dt) {
      this.time += dt;
      for (const d of this.dust) {
        d.x += d.vx * dt;
        d.y += d.vy * dt + Math.sin(this.time * 1.4 + d.phase) * 0.6 * dt;
        if (d.x < 88) d.x = 178;
        if (d.x > 178) d.x = 88;
        if (d.y < 40) d.y = 122;
        if (d.y > 122) d.y = 40;
      }
    }
    render(ctx, sprites, opts) {
      const t = this.time;
      const g = opts.glitch;
      ctx.imageSmoothingEnabled = false;
      if (this.bgReady) {
        ctx.drawImage(this.bgCanvas, 0, 0);
      } else {
        ctx.fillStyle = PAL.wall;
        ctx.fillRect(0, 0, 320, 180);
      }
      const charScale = 3;
      const breatheInt = Math.sin(t * 2.4) > 0.65 ? 1 : 0;
      const breatheYou = Math.sin(t * 2.4 + 1.1) > 0.65 ? 1 : 0;
      const chairJitter = g.chairFlicker ? -1 : 0;
      const launchY = opts.launchOffsetY ?? 0;
      const isLaunching = launchY !== 0;
      let intSprite = sprites.interviewer[opts.interviewerPose];
      if (opts.interviewerPose === "seated_waiting") {
        intSprite = Math.floor(t * 3.5) % 2 === 0 ? sprites.interviewer.seated_waiting : sprites.interviewerWaitingB;
      }
      const intY = Math.round(opts.interviewerY + (isLaunching ? launchY : breatheInt));
      ctx.drawImage(
        intSprite,
        0,
        0,
        intSprite.width,
        intSprite.height,
        Math.round(opts.interviewerX),
        intY,
        intSprite.width * charScale,
        intSprite.height * charScale
      );
      if (opts.yousefVisible) {
        const youSprite = sprites.yousef[opts.yousefPose];
        const isStandingOrMoving = opts.yousefPose === "walk1" || opts.yousefPose === "walk2" || opts.yousefPose === "standing";
        const walkBob = opts.yousefPose === "walk1" || opts.yousefPose === "walk2" ? -1 : 0;
        const youY = Math.round(
          opts.yousefY + (isLaunching ? launchY : isStandingOrMoving ? walkBob : breatheYou + chairJitter)
        );
        ctx.drawImage(
          youSprite,
          0,
          0,
          youSprite.width,
          youSprite.height,
          Math.round(opts.yousefX),
          youY,
          youSprite.width * charScale,
          youSprite.height * charScale
        );
      }
      if (this.bgReady) {
        ctx.save();
        ctx.beginPath();
        ctx.moveTo(88, 121);
        ctx.lineTo(228, 121);
        ctx.lineTo(240, 129);
        ctx.lineTo(240, 136);
        ctx.lineTo(76, 136);
        ctx.lineTo(76, 129);
        ctx.closePath();
        ctx.rect(87, 136, 6, 26);
        ctx.rect(225, 136, 6, 26);
        ctx.clip();
        ctx.drawImage(this.bgCanvas, 0, 0);
        ctx.restore();
      }
      if (!g.lightFlicker) {
        ctx.fillStyle = PAL.textCream;
        for (const d of this.dust) {
          if (Math.sin(t * 2 + d.phase) > -0.3) {
            ctx.fillRect(Math.round(d.x), Math.round(d.y), 1, 1);
          }
        }
      } else {
        ctx.fillStyle = "rgba(20, 18, 31, 0.14)";
        ctx.fillRect(0, 0, 320, 180);
      }
      if (opts.warmerAct3) {
        ctx.fillStyle = "rgba(255, 233, 166, 0.08)";
        ctx.fillRect(0, 0, 320, 180);
      }
    }
  };

  // src/scenes/moonPingPong.ts
  var MoonPingPongScene = class {
    dustPuffs = [];
    time = 0;
    // Uploaded pixel-art moon background (crisp 320x180 nearest-neighbor)
    bgImage;
    bgCanvas;
    bgReady = false;
    // Table geometry aligned to assets/moon_bg.png (320x180)
    tableLeft = 86;
    tableRight = 234;
    tableY = 112;
    netX = 160;
    netTopY = 101;
    // Character scale & ground positions (3x integer scale matching office scene)
    charScale = 3;
    playerBaseX = 43;
    playerBaseY = 94;
    yousefBaseX = 236;
    yousefBaseY = 91;
    paddleOffsetY = 30;
    groundShadowY = 147;
    // Low-gravity lunar jump physics for characters (negative offset = up in the air)
    charGravity = 138;
    maxJumpHeight = 56;
    // Player (Interviewer, left side)
    playerJumpOffset = 0;
    playerJumpVy = 0;
    playerPaddleY = 124;
    playerSwingTimer = 0;
    prevUpHeld = false;
    // Yousef (AI, right side)
    yousefJumpOffset = 0;
    yousefJumpVy = 0;
    yousefPaddleY = 121;
    yousefSwingTimer = 0;
    // Ball state (low-gravity slow high arcs)
    ballX = 128;
    ballY = 86;
    ballVx = 68;
    ballVy = -42;
    gravity = 56;
    // Floaty lunar low-gravity!
    rallyCount = 0;
    // Scripted moments
    isPausedFiveYear = false;
    hitState = "none";
    hitTimer = 0;
    onBounce;
    onComicHit;
    constructor() {
      this.bgCanvas = document.createElement("canvas");
      this.bgCanvas.width = 320;
      this.bgCanvas.height = 180;
      this.bgImage = new Image();
      this.bgImage.onload = () => {
        const bctx = this.bgCanvas.getContext("2d");
        bctx.imageSmoothingEnabled = false;
        bctx.clearRect(0, 0, 320, 180);
        bctx.drawImage(this.bgImage, 0, 0, 320, 180);
        this.bgReady = true;
      };
      this.bgImage.src = "assets/moon_bg.png";
    }
    reset(onBounce, onComicHit) {
      this.time = 0;
      this.dustPuffs = [];
      this.playerJumpOffset = 0;
      this.playerJumpVy = 0;
      this.yousefJumpOffset = 0;
      this.yousefJumpVy = 0;
      this.playerPaddleY = this.playerBaseY + this.paddleOffsetY;
      this.yousefPaddleY = this.yousefBaseY + this.paddleOffsetY;
      this.playerSwingTimer = 0;
      this.yousefSwingTimer = 0;
      this.prevUpHeld = false;
      this.rallyCount = 0;
      this.isPausedFiveYear = false;
      this.hitState = "none";
      this.hitTimer = 0;
      this.onBounce = onBounce;
      this.onComicHit = onComicHit;
      this.serveFromLeft();
    }
    serveFromLeft() {
      this.ballX = this.tableLeft + 10;
      this.ballY = 98;
      this.ballVx = 68;
      this.ballVy = -44;
    }
    /** Trigger a low-gravity jump for the player (from click/tap/key). */
    requestPlayerJump(targetY) {
      if (this.isPausedFiveYear || this.hitState !== "none" && this.hitState !== "homing") return;
      if (this.playerJumpOffset >= -2) {
        let impulse = 112;
        if (targetY !== void 0) {
          const desiredHeight = Math.max(18, Math.min(this.maxJumpHeight, this.playerBaseY + this.paddleOffsetY - targetY));
          impulse = Math.max(82, Math.min(124, Math.sqrt(2 * this.charGravity * desiredHeight)));
        }
        this.playerJumpVy = -impulse;
        this.spawnDustPuff(this.playerBaseX + 20, this.groundShadowY);
      }
    }
    triggerComicHit() {
      if (this.hitState !== "none") return;
      this.hitState = "homing";
      this.hitTimer = 0;
      this.ballX = Math.min(this.ballX, 175);
      this.ballY = Math.min(this.ballY, 94);
      const targetX = this.yousefBaseX + 12;
      const targetY = this.yousefBaseY + 18 + this.yousefJumpOffset * 0.4;
      const flight = 0.62;
      this.ballVx = (targetX - this.ballX) / flight;
      this.ballVy = (targetY - this.ballY - 0.5 * this.gravity * flight * flight) / flight;
    }
    spawnDustPuff(x, y) {
      for (let i = 0; i < 5; i++) {
        const a = -Math.PI + i / 4 * Math.PI;
        this.dustPuffs.push({
          x,
          y,
          vx: Math.cos(a) * (10 + i % 2 * 8),
          vy: Math.sin(a) * 10 - 6,
          life: 0.45
        });
      }
    }
    /** Predict ball Y when it reaches a target X, accounting for one table bounce. */
    predictBallYAtX(targetX) {
      if (Math.abs(this.ballVx) < 1) return null;
      const tTotal = (targetX - this.ballX) / this.ballVx;
      if (tTotal <= 0 || tTotal > 2.4) return null;
      let x = this.ballX;
      let y = this.ballY;
      const vx = this.ballVx;
      let vy = this.ballVy;
      const step = 0.04;
      let t = 0;
      while (t < tTotal) {
        const dt = Math.min(step, tTotal - t);
        x += vx * dt;
        y += vy * dt;
        vy += this.gravity * dt;
        if (vy > 0 && y >= this.tableY - 2 && x >= this.tableLeft && x <= this.tableRight) {
          y = this.tableY - 2;
          vy = -Math.max(44, Math.min(62, Math.abs(vy) * 0.92 + 12));
        }
        t += dt;
      }
      return { y, time: tTotal };
    }
    update(dt, input) {
      this.time += dt;
      if (this.isPausedFiveYear) {
        return;
      }
      for (let i = this.dustPuffs.length - 1; i >= 0; i--) {
        const p = this.dustPuffs[i];
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.vy += 18 * dt;
        p.life -= dt;
        if (p.life <= 0) this.dustPuffs.splice(i, 1);
      }
      if (this.playerSwingTimer > 0) this.playerSwingTimer -= dt;
      if (this.yousefSwingTimer > 0) this.yousefSwingTimer -= dt;
      if (this.hitState === "none" || this.hitState === "homing") {
        const onGround = this.playerJumpOffset >= -0.5;
        if (input.up && !this.prevUpHeld && onGround) {
          this.playerJumpVy = -114;
          this.spawnDustPuff(this.playerBaseX + 20, this.groundShadowY);
        } else if (input.up && onGround) {
          this.playerJumpVy = -112;
          this.spawnDustPuff(this.playerBaseX + 20, this.groundShadowY);
        }
        if (input.pointerActive && !input.up && !input.down) {
          if (onGround && input.pointerY < 104) {
            this.requestPlayerJump(input.pointerY);
          }
        }
        this.prevUpHeld = input.up;
        if (this.playerJumpOffset < 0 || this.playerJumpVy < 0) {
          let grav = this.charGravity;
          if ((input.up || input.pointerActive && input.pointerY < 92) && this.playerJumpVy < 16) {
            grav *= 0.78;
          }
          if (input.down) {
            this.playerJumpVy += 190 * dt;
          }
          this.playerJumpVy += grav * dt;
          this.playerJumpOffset += this.playerJumpVy * dt;
          if (this.playerJumpOffset < -this.maxJumpHeight) {
            this.playerJumpOffset = -this.maxJumpHeight;
            if (this.playerJumpVy < 0) this.playerJumpVy = 0;
          }
          if (this.playerJumpOffset >= 0) {
            if (this.playerJumpVy > 30) {
              this.spawnDustPuff(this.playerBaseX + 20, this.groundShadowY);
            }
            this.playerJumpOffset = 0;
            this.playerJumpVy = 0;
          }
        }
      }
      if (this.yousefJumpOffset < 0 || this.yousefJumpVy < 0) {
        this.yousefJumpVy += this.charGravity * dt;
        this.yousefJumpOffset += this.yousefJumpVy * dt;
        if (this.yousefJumpOffset < -this.maxJumpHeight) {
          this.yousefJumpOffset = -this.maxJumpHeight;
          if (this.yousefJumpVy < 0) this.yousefJumpVy = 0;
        }
        if (this.yousefJumpOffset >= 0) {
          if (this.yousefJumpVy > 30) {
            this.spawnDustPuff(this.yousefBaseX + 19, this.groundShadowY);
          }
          this.yousefJumpOffset = 0;
          this.yousefJumpVy = 0;
        }
      }
      const pPaddleX = this.playerBaseX + 38;
      this.playerPaddleY = this.playerBaseY + this.paddleOffsetY + this.playerJumpOffset;
      const yPaddleX = this.yousefBaseX + 4;
      this.yousefPaddleY = this.yousefBaseY + this.paddleOffsetY + this.yousefJumpOffset;
      if (this.hitState === "snap") {
        this.hitTimer += dt;
        this.ballX -= 48 * dt;
        this.ballY += 22 * dt;
        if (this.hitTimer >= 0.36) {
          this.hitState = "flat";
          this.hitTimer = 0;
        }
        return;
      }
      if (this.hitState === "flat") {
        this.hitTimer += dt;
        return;
      }
      this.ballX += this.ballVx * dt;
      this.ballY += this.ballVy * dt;
      this.ballVy += this.gravity * dt;
      if (this.hitState === "homing") {
        if (this.ballX >= this.yousefBaseX + 6) {
          this.hitState = "snap";
          this.hitTimer = 0;
          this.spawnDustPuff(this.yousefBaseX + 10, this.yousefBaseY + 18 + this.yousefJumpOffset);
          if (this.onComicHit) this.onComicHit();
        }
        return;
      }
      if (this.ballVx > 0 && this.yousefJumpOffset >= -0.5) {
        const pred = this.predictBallYAtX(yPaddleX);
        if (pred && pred.y < 104 && pred.time < 0.78) {
          const desiredHeight = Math.max(18, Math.min(this.maxJumpHeight, this.yousefBaseY + this.paddleOffsetY - pred.y + 4));
          this.yousefJumpVy = -Math.max(80, Math.min(122, Math.sqrt(2 * this.charGravity * desiredHeight)));
          this.spawnDustPuff(this.yousefBaseX + 19, this.groundShadowY);
        } else if (this.ballX > 176 && this.ballY < 100) {
          const desiredHeight = Math.max(20, Math.min(this.maxJumpHeight, this.yousefBaseY + this.paddleOffsetY - this.ballY + 2));
          this.yousefJumpVy = -Math.max(82, Math.min(122, Math.sqrt(2 * this.charGravity * desiredHeight)));
          this.spawnDustPuff(this.yousefBaseX + 19, this.groundShadowY);
        }
      }
      if (this.ballVy > 0 && this.ballY >= this.tableY - 2 && this.ballY <= this.tableY + 6 && this.ballX >= this.tableLeft && this.ballX <= this.tableRight) {
        this.ballY = this.tableY - 2;
        this.ballVy = -Math.max(44, Math.min(62, Math.abs(this.ballVy) * 0.92 + 12));
        this.spawnDustPuff(this.ballX, this.tableY);
        if (this.onBounce) this.onBounce();
      }
      if (Math.abs(this.ballX - this.netX) < 3 && this.ballY > this.netTopY && this.ballY < this.tableY) {
        this.ballVy = -38;
        this.ballY = this.netTopY - 1;
      }
      if (this.ballVx < 0 && this.ballX <= pPaddleX + 10 && this.ballX >= pPaddleX - 12 && Math.abs(this.ballY - (this.playerPaddleY - 8)) <= 26) {
        this.ballX = pPaddleX + 10;
        this.rallyCount++;
        const offset = (this.ballY - (this.playerPaddleY - 8)) / 26;
        const highLob = this.rallyCount % 2 === 1 ? -11 : 0;
        this.ballVx = 68 + Math.abs(offset) * 10;
        this.ballVy = -44 + highLob + offset * 6;
        this.playerSwingTimer = 0.24;
        this.spawnDustPuff(pPaddleX + 4, this.ballY);
        if (this.onBounce) this.onBounce();
      }
      if (this.ballVx > 0 && this.ballX >= yPaddleX - 10 && this.ballX <= yPaddleX + 12 && Math.abs(this.ballY - (this.yousefPaddleY - 8)) <= 28) {
        this.ballX = yPaddleX - 10;
        this.rallyCount++;
        const highArc = this.rallyCount % 2 === 0 ? -12 : 0;
        this.ballVx = -(66 + Math.sin(this.time * 2.1) * 7);
        this.ballVy = -44 + highArc;
        this.yousefSwingTimer = 0.24;
        this.spawnDustPuff(yPaddleX - 4, this.ballY);
        if (this.onBounce) this.onBounce();
      }
      if (this.ballX < 18 || this.ballX > 302 || this.ballY > 154) {
        this.serveFromLeft();
      }
    }
    render(ctx, sprites, _opts) {
      const t = this.time;
      const s = this.charScale;
      ctx.imageSmoothingEnabled = false;
      if (this.bgReady) {
        ctx.drawImage(this.bgCanvas, 0, 0);
      } else {
        ctx.fillStyle = PAL.space;
        ctx.fillRect(0, 0, 320, 180);
      }
      const intJumping = this.playerJumpOffset < -1;
      const intSprite = this.playerSwingTimer > 0 ? sprites.interviewer.pingpong_swing : sprites.interviewer.pingpong_ready;
      const intBob = !intJumping && Math.sin(t * 2) > 0.6 ? 1 : 0;
      const intDrawY = Math.round(this.playerBaseY + this.playerJumpOffset) + intBob;
      const intShadowW = Math.max(10, Math.round(24 + this.playerJumpOffset * 0.22));
      ctx.fillStyle = "rgba(42, 36, 78, 0.55)";
      ctx.fillRect(Math.round(this.playerBaseX + 18 - intShadowW / 2), this.groundShadowY, intShadowW, 3);
      ctx.drawImage(
        intSprite,
        0,
        0,
        intSprite.width,
        intSprite.height,
        this.playerBaseX,
        intDrawY,
        intSprite.width * s,
        intSprite.height * s
      );
      if (this.hitState === "flat") {
        const flat = sprites.yousef.hit_flat;
        ctx.drawImage(
          flat,
          0,
          0,
          flat.width,
          flat.height,
          172,
          this.tableY - 21,
          flat.width * s,
          flat.height * s
        );
        const starBaseX = 216;
        const starBaseY = this.tableY - 25;
        for (let i = 0; i < 3; i++) {
          const a = t * 5.2 + i * Math.PI * 2 / 3;
          const sx = Math.round(starBaseX + Math.cos(a) * 10);
          const sy = Math.round(starBaseY + Math.sin(a) * 3);
          ctx.fillStyle = PAL.speakerTag;
          ctx.fillRect(sx, sy, 3, 1);
          ctx.fillRect(sx + 1, sy - 1, 1, 3);
        }
      } else if (this.hitState === "snap") {
        const snapY = Math.round(this.yousefBaseY + this.yousefJumpOffset);
        const snap = sprites.yousef.hit_snap;
        ctx.drawImage(
          snap,
          0,
          0,
          snap.width,
          snap.height,
          this.yousefBaseX + 2,
          snapY,
          snap.width * s,
          snap.height * s
        );
        ctx.fillStyle = PAL.speakerTag;
        ctx.fillRect(this.yousefBaseX - 2, snapY + 12, 6, 2);
        ctx.fillRect(this.yousefBaseX, snapY + 9, 2, 8);
      } else {
        const youJumping = this.yousefJumpOffset < -1;
        const youBob = this.isPausedFiveYear ? Math.sin(t * 4.5) > 0.4 ? -1 : 0 : !youJumping && Math.sin(t * 2 + 1.2) > 0.6 ? 1 : 0;
        const youSprite = this.yousefSwingTimer > 0 ? sprites.yousef.pingpong_swing : sprites.yousef.pingpong_ready;
        const youDrawY = Math.round(this.yousefBaseY + this.yousefJumpOffset) + youBob;
        const youShadowW = Math.max(10, Math.round(24 + this.yousefJumpOffset * 0.22));
        ctx.fillStyle = "rgba(42, 36, 78, 0.55)";
        ctx.fillRect(Math.round(this.yousefBaseX + 20 - youShadowW / 2), this.groundShadowY, youShadowW, 3);
        ctx.drawImage(
          youSprite,
          0,
          0,
          youSprite.width,
          youSprite.height,
          this.yousefBaseX,
          youDrawY,
          youSprite.width * s,
          youSprite.height * s
        );
      }
      ctx.fillStyle = PAL.stars;
      for (const p of this.dustPuffs) {
        const sz = p.life > 0.2 ? 2 : 1;
        ctx.fillRect(Math.round(p.x), Math.round(p.y), sz, sz);
      }
      if (this.hitState !== "flat") {
        const bx = Math.round(this.ballX);
        const by = Math.round(this.ballY);
        if (bx >= this.tableLeft && bx <= this.tableRight) {
          ctx.fillStyle = "rgba(20, 18, 31, 0.55)";
          ctx.fillRect(bx - 2, this.tableY + 1, 4, 1);
        }
        ctx.fillStyle = PAL.textCream;
        ctx.fillRect(bx - 1, by - 2, 2, 4);
        ctx.fillRect(bx - 2, by - 1, 4, 2);
        ctx.fillStyle = PAL.stars;
        ctx.fillRect(bx - 1, by - 1, 2, 2);
      }
      if (this.isPausedFiveYear) {
        ctx.fillStyle = "rgba(107, 101, 152, 0.22)";
        ctx.fillRect(0, 0, 320, 180);
      }
    }
  };

  // src/script.ts
  var ACT1_AND_ACT2_LINES = [
    // Act 1: The interview
    {
      id: "a1_01",
      speaker: "Yousef",
      text: "Sorry I'm late.",
      yousefPose: "seated_neutral",
      interviewerPose: "seated_neutral"
    },
    {
      id: "a1_02",
      speaker: "Interviewer",
      text: "You're not. You're right on time.",
      yousefPose: "seated_neutral",
      interviewerPose: "seated_neutral"
    },
    {
      id: "a1_03",
      speaker: "Yousef",
      text: "Yeah. That's kinda late.",
      yousefPose: "seated_thinking",
      interviewerPose: "seated_neutral"
    },
    {
      id: "a1_04",
      speaker: "Interviewer",
      text: "Showoff.",
      isThought: true,
      yousefPose: "seated_neutral",
      interviewerPose: "seated_amused"
    },
    {
      id: "a1_05",
      speaker: "Interviewer",
      text: "Since you're **late**, why don't you go ahead and tell me a bit about yourself.",
      yousefPose: "seated_neutral",
      interviewerPose: "seated_amused"
    },
    {
      id: "a1_06",
      speaker: "Yousef",
      text: "I could say that I don't actually know who I am or what I really want. All I know is that I might find the answer here, or at least part of it.",
      isThought: true,
      yousefPose: "seated_thinking",
      interviewerPose: "seated_neutral"
    },
    {
      id: "a1_07",
      speaker: "Yousef",
      text: "I finished studying marketing this year, and I got an admin job, which I hated even though I was good at it. So now I'm trying to get into the creative industry, because I claim that's where my true potential lies.",
      yousefPose: "seated_neutral",
      interviewerPose: "seated_neutral"
    },
    {
      id: "a1_08",
      speaker: "Interviewer",
      text: "And why do you want to join 16 Dash, and why this role in particular?",
      yousefPose: "seated_neutral",
      interviewerPose: "seated_neutral"
    },
    {
      id: "a1_09",
      speaker: "Yousef",
      text: "I would've probably applied to any role here that I thought I could do, just to get in.",
      isThought: true,
      yousefPose: "seated_thinking",
      interviewerPose: "seated_neutral"
    },
    {
      id: "a1_10",
      speaker: "Yousef",
      text: "I think 16 Dash's values and culture align with mine to a big extent, so I won't have much trouble settling in. And the way I see it, this role lets me work on different things, which is pretty much tailored to me.",
      yousefPose: "seated_neutral",
      interviewerPose: "seated_neutral"
    },
    {
      id: "a1_11",
      speaker: "Interviewer",
      text: "That's a good answer. Okay, can you tell me about a time you had to learn something quickly?",
      yousefPose: "seated_neutral",
      interviewerPose: "seated_amused",
      event: "start_act2"
    },
    // Act 2: The game (Stage 1 minor glitches begin)
    {
      id: "a2_01",
      speaker: "Yousef",
      text: "You might not believe it, but I made a game just for the sole purpose of impressing my potential manager. I might even say we're in a game right now.",
      yousefPose: "seated_thinking",
      interviewerPose: "seated_neutral",
      glitchStage: 1
    },
    {
      id: "a2_02",
      speaker: "Interviewer",
      text: "So you think of this as a game?! You should take this interview more seriously.",
      yousefPose: "seated_flustered",
      interviewerPose: "seated_stern",
      glitchStage: 1,
      event: "escalate_glitch"
    },
    {
      id: "a2_03",
      speaker: "Yousef",
      text: "No, I'm saying we're in an actual game right now. To prove it to you, you'll now have three options. I suggest choosing the one in the middle.",
      yousefPose: "seated_thinking",
      interviewerPose: "seated_stern",
      glitchStage: 2,
      event: "open_choice"
    }
  ];
  var CHOICE_REPLIES = {
    moon: "Good thing I didn't build the other two.",
    fight: "That's against my manners, sorry.",
    horseback: "The horses wanted a retainer. Actually, you don't have an option here. You must choose Moon Ping-Pong."
  };
  var MOON_LINES = [
    {
      id: "m_01",
      speaker: "Interviewer",
      text: "I guess this is a game after all.",
      captionDuration: 2.8
    },
    {
      id: "m_02",
      speaker: "Yousef",
      text: "Toldya!",
      captionDuration: 2.3
    },
    {
      id: "m_03",
      speaker: "Interviewer",
      text: "Let's keep the interview going, then. Do you have a certain industry or client you want to work with?",
      captionDuration: 5
    },
    {
      id: "m_04",
      speaker: "Yousef",
      text: "Not really. I can work with clients across every industry you can name, as long as they have nothing to do with corruption, criminal activity or disgraceful political biases. Anything else, I'm good.",
      captionDuration: 5.8
    },
    {
      id: "m_05",
      speaker: "Interviewer",
      text: "Where do you see yourself in five years?",
      captionDuration: 2.8,
      event: "pause_five_years"
    },
    {
      id: "m_06",
      speaker: "Yousef",
      text: "Seriously? The five-year question? We're better than that.",
      captionDuration: 3.8,
      event: "resume_after_pause"
    },
    {
      id: "m_07",
      speaker: "Interviewer",
      text: "Fine. Why should I hire you, then? You have zero agency experience, or any real experience if I'm being honest, so why should we take the risk?",
      captionDuration: 5.6
    },
    {
      id: "m_08",
      speaker: "Yousef",
      text: "Can't hear you.",
      captionDuration: 2.3
    },
    {
      id: "m_08b",
      speaker: "Yousef",
      text: "Sound can't travel in space.",
      captionDuration: 2.6
    },
    {
      id: "m_09",
      speaker: "Interviewer",
      text: "You heard me.",
      captionDuration: 2.3
    },
    {
      id: "m_10",
      speaker: "Yousef",
      text: "Could you repeat the question, please?",
      captionDuration: 2.8
    },
    {
      id: "m_11",
      speaker: "Interviewer",
      text: "Answer the question!",
      captionDuration: 2.3,
      event: "trigger_stage3"
    },
    {
      id: "m_12",
      speaker: "Yousef",
      text: "Well, if you look at it from that perspective, you might see tha-",
      captionDuration: 2,
      event: "trigger_comic_hit"
    }
  ];
  var ACT3_LINES = [
    {
      id: "a3_01",
      speaker: "Interviewer",
      text: "Are you with me? You were lost in your head for a while there.",
      yousefPose: "seated_flustered",
      interviewerPose: "seated_waiting"
    },
    {
      id: "a3_02",
      speaker: "Yousef",
      text: "Why was I here in the first place?",
      isThought: true,
      yousefPose: "seated_thinking",
      interviewerPose: "seated_waiting"
    },
    {
      id: "a3_03",
      speaker: "Yousef",
      text: "Yes, I'm with you. Sorry, I got lost there for a minute.",
      yousefPose: "seated_neutral",
      interviewerPose: "seated_neutral"
    },
    {
      id: "a3_04",
      speaker: "Interviewer",
      text: "Do you have any questions you want to ask?",
      yousefPose: "seated_neutral",
      interviewerPose: "seated_neutral"
    },
    {
      id: "a3_05",
      speaker: "Yousef",
      text: "Yes, actually. What do you think of all this?",
      yousefPose: "seated_thinking",
      interviewerPose: "seated_neutral"
    },
    {
      id: "a3_06",
      speaker: "Interviewer",
      text: "Well, you showed real potential in the beg-",
      yousefPose: "seated_neutral",
      interviewerPose: "seated_amused"
    },
    {
      id: "a3_07",
      speaker: "Yousef",
      text: "I wasn't talking to you.",
      yousefPose: "facing_camera",
      interviewerPose: "seated_neutral"
    },
    {
      id: "a3_08",
      speaker: "Interviewer",
      text: "Sorry?!",
      yousefPose: "facing_camera",
      interviewerPose: "seated_surprised",
      event: "start_final_zoom"
    }
  ];
  var FINAL_LINE = {
    id: "a3_final",
    speaker: "Yousef",
    text: "What do **YOU** think of all this, Abdulrahman?",
    yousefPose: "facing_camera",
    interviewerPose: "seated_surprised"
  };

  // src/sprites.ts
  var YOUSEF_COLORS = {
    K: PAL.yHairShadow,
    // #0c0f1c outline & hair shadow
    H: PAL.yHair,
    // #151a2e spiky navy-black hair
    S: PAL.ySkin,
    // #e8a870 warm tan skin
    s: PAL.ySkinShade,
    // #c8845a skin shade
    D: PAL.yHoodie,
    // #1c1c1e black hoodie
    d: PAL.yHoodieLight,
    // subtle hoodie fold
    J: PAL.yJeans,
    // #3a5f9a blue jeans
    j: PAL.yJeansShade,
    // #2a4673 jeans shade
    B: PAL.yShoes,
    // #3a2a22 dark brown shoes
    W: PAL.textCream,
    // eye white / glint
    C: PAL.cyan,
    // sweat pixel
    Y: PAL.speakerTag,
    // comic stars
    R: PAL.magenta,
    // ping-pong paddle rubber
    P: PAL.tableLight
    // paddle handle
  };
  var INTERVIEWER_COLORS = {
    K: PAL.iOutline,
    // #140e10 dark outline
    H: PAL.iHair,
    // #2b1f1f dark brown hair
    h: PAL.iHairLight,
    // #4a3430 hair highlight
    S: PAL.iSkin,
    // #f0a870 fair skin
    s: PAL.iSkinShade,
    // #d58a5c skin shade
    G: PAL.iShirt,
    // #72843f olive green t-shirt
    g: PAL.iShirtShade,
    // #556330 shirt shade
    T: PAL.iTrousers,
    // #2a456a navy trousers
    B: PAL.iShoes,
    // #6b3f26 brown shoes
    W: PAL.textCream,
    // eye white / pen
    R: PAL.tealAccent,
    // paddle rubber
    P: PAL.tableLight
    // paddle handle
  };
  function renderGrid(grid, colors, flipX = false) {
    const h = grid.length;
    const w = grid[0].length;
    const c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    const ctx = c.getContext("2d");
    ctx.imageSmoothingEnabled = false;
    for (let y = 0; y < h; y++) {
      const row = grid[y];
      for (let x = 0; x < w; x++) {
        const ch = row[x];
        if (ch === "." || ch === " ") continue;
        const col = colors[ch];
        if (!col) continue;
        ctx.fillStyle = col;
        const dx = flipX ? w - 1 - x : x;
        ctx.fillRect(dx, y, 1, 1);
      }
    }
    return c;
  }
  var YOUSEF_STANDING_BASE = [
    "......K......",
    "...KKKHK.....",
    ".KKHHHKKHKK..",
    ".KHHHHHHHKHK.",
    "KKKHHHHHHHKK.",
    "KHHKHHKHHHHKK",
    "KHKsKHKsKHKKK",
    ".KKssKKssKKK.",
    ".KKSSSSSKSSK.",
    "..KSHHSSHKK..",
    "..KHSSHHKK...",
    "...KHHHKDK...",
    "..KDDsDDDK...",
    ".KDDDDDdDDK..",
    ".KDKDDDDKDK..",
    ".KSKDDDDKSK..",
    "..KKjJJJJK...",
    "...KJK.KjjK..",
    "...KBK.KBK..."
  ];
  var YOUSEF_WALK1 = [
    "......K......",
    "...KKKHK.....",
    ".KKHHHKKHKK..",
    ".KHHHHHHHKHK.",
    "KKKHHHHHHHKK.",
    "KHHKHHKHHHHKK",
    "KHKsKHKsKHKKK",
    ".KKssKKssKKK.",
    ".KKSSSSSKSSK.",
    "..KSHHSSHKK..",
    "..KHSSHHKK...",
    "...KHHHKDK...",
    "..KDDsDDDK...",
    ".KDDDDDdDDK..",
    "KDKDDDDDDKDK.",
    "KSKDDDDDDKSK.",
    "..KKjJJJJK...",
    "..KJK...KjjK.",
    "..KBK...KBK.."
  ];
  var YOUSEF_WALK2 = [
    "......K......",
    "...KKKHK.....",
    ".KKHHHKKHKK..",
    ".KHHHHHHHKHK.",
    "KKKHHHHHHHKK.",
    "KHHKHHKHHHHKK",
    "KHKsKHKsKHKKK",
    ".KKssKKssKKK.",
    ".KKSSSSSKSSK.",
    "..KSHHSSHKK..",
    "..KHSSHHKK...",
    "...KHHHKDK...",
    "..KDDsDDDK...",
    ".KDDDDDdDDK..",
    "..KDKDDKDK...",
    "..KSKDDKSK...",
    "..KKjJJJJK...",
    "..Kjj...KJK..",
    "..KBK...KBK.."
  ];
  var YOUSEF_SEATED_BASE = [
    "......K......",
    "...KKKHK.....",
    ".KKHHHKKHKK..",
    ".KHHHHHHHKHK.",
    "KKKHHHHHHHKK.",
    "KHHKHHKHHHHKK",
    "KHKsKHKsKHKKK",
    ".KKssKKssKKK.",
    ".KKSSSSSKSSK.",
    "..KSHHSSHKK..",
    "..KHSSHHKK...",
    "...KHHHKDK...",
    "..KDDsDDDK...",
    ".KDDDDDdDDK..",
    ".KDKDDDDKDK..",
    ".KSKDDDDKSK..",
    "..KKjJJJJK...",
    "..KJJjjjK....",
    "..KBK........"
  ];
  var YOUSEF_MID_AIR = [
    ".....K.......",
    "...KKHK......",
    ".KKHHHKKHK...",
    ".KHHHHHHHKK..",
    "KKKHHHHHHHK..",
    "KHHKHHKHHHK..",
    "KHKsKHKsKHK..",
    ".KKssKKssKK..",
    ".KSKSSSSKDK..",
    "KSK.KHHHKSDK.",
    ".K..KDDDDKK..",
    "....KDDdDDK..",
    "....KDDDDK...",
    "...KJJJJJK...",
    "..Kjj..KJK...",
    ".KBK....KBK..",
    ".............",
    ".............",
    "............."
  ];
  var YOUSEF_PP_READY = [
    ".......K.....",
    "....KKKHK....",
    "..KKHHHKKHKK.",
    "..KHHHHHHHKHK",
    ".KKKHHHHHHHKK",
    ".KHHKHHKHHHHK",
    ".KHKsKHKsKHKK",
    "..KKssKKssKKK",
    "..KKSSSSSKSSK",
    "...KSHHSSHKK.",
    ".RR.KHSSHHKK.",
    "RRRR.KHHHKDK.",
    ".RRPKDDsDDDK.",
    "..KSDDDDdDDK.",
    "...KDDDDDKDK.",
    "....KDDDDKSK.",
    "....KJJJJjKK.",
    "....Kjj.KJK..",
    "....KBK.KBK.."
  ];
  var YOUSEF_PP_SWING = [
    ".......K.....",
    "....KKKHK....",
    "..KKHHHKKHKK.",
    "..KHHHHHHHKHK",
    ".KKKHHHHHHHKK",
    ".KHHKHHKHHHHK",
    ".KHKsKHKsKHKK",
    "..KKssKKssKKK",
    "..KKSSSSSKSSK",
    "RR..KSHHSSHKK",
    "RRRRKHSSHHKK.",
    "RRPKKHHHKDK..",
    "..SKDDsDDDK..",
    "...KDDDDdDDK.",
    "....KDDDDKDK.",
    "....KDDDDKSK.",
    "...KJJJJjKK..",
    "...Kjj..KJK..",
    "...KBK..KBK.."
  ];
  var YOUSEF_HIT_SNAP = [
    "........K....",
    ".....KKKHK...",
    "...KKHHHKKHK.",
    "...KHHHHHHHKK",
    "..KKKHHHHHHHK",
    "..KHHKHHKHHHK",
    "..KHKsKHKsKHK",
    "...KKssKKssKK",
    "...KKSSSSSKSK",
    "...KSHHSSHKK.",
    "..KDKHSSHHK..",
    ".KSKKDDsDDK..",
    "..KKDDDDdDDK.",
    "...KDDDDDKDK.",
    "...KJJJJjKSK.",
    "...Kjj..KJK..",
    "...KBK..KBK..",
    ".............",
    "............."
  ];
  var YOUSEF_HIT_FLAT = [
    "....Y.....Y..........",
    ".......Y.............",
    "............KKKK.....",
    "....KKKKKKKKHHHHKK...",
    "..KKJJJJDDDDHHSSHHK..",
    ".KBKjjjDDDDDsSSSsHHK.",
    "..KKKKKKDDDDDSSSSHHK.",
    "........KKKKKKHHHHK..",
    "..............KKKK..."
  ];
  var YOUSEF_FACING_CAMERA = [
    "......K......",
    ".....KHKKK...",
    "..KKKHKHHHKK.",
    ".KHKHHHHHHHK.",
    ".KKHHHHHHHKKK",
    "KKHHHHKHHKHHK",
    "KHKKHKsHKsKHK",
    ".KKKKssKssKK.",
    ".KKSKSSSSSKK.",
    "..KsHSSHHSK..",
    "...KKHHSSHK..",
    "...KDKHHHK...",
    "...KDDDsDDK..",
    "..KDDdDDDDDK.",
    "..KDKDDDDKDK.",
    "..KSKDDDDKSK.",
    "...KJJJJjKK..",
    "...Kjj.KJK...",
    "...KBK.KBK..."
  ];
  var INTERVIEWER_SEATED_BASE = [
    "....KKKKK...",
    "...KHHHHHK..",
    "..KhHHHHHHK.",
    ".KHhhHHHHHhK",
    ".KHHHhHHsHHK",
    ".KHHHHHsSsHK",
    ".KHHHHsSSSHK",
    "KHHSHSKSSKHK",
    "KHHsSSSSSSK.",
    "KHHHsSSsSSK.",
    ".KHHKKssKK..",
    "..KKgGSSGgK.",
    "..KgGGGGGGgK",
    "..KSKGGGGKSK",
    "..KSKgGGGKSK",
    "...KHTTTTKK.",
    "...KHTTTTK..",
    ".....KBK...."
  ];
  var INTERVIEWER_SEATED_WAITING_A = [
    "....KKKKK...",
    "...KHHHHHK..",
    "..KhHHHHHHK.",
    ".KHhhHHHHHhK",
    ".KHHHhHHsHHK",
    ".KHHHHHsSsHK",
    ".KHHHHsSSSHK",
    "KHHSHSKSSKHK",
    "KHHsSSSSSSK.",
    "KHHHsSSsSSK.",
    ".KHHKKssKK..",
    "..KKgGSSGgK.",
    "..KgGGGGGGgK",
    "..KSKGGGGKSW",
    "..KSKgGGGKSK",
    "...KHTTTTKK.",
    "...KHTTTTK..",
    ".....KBK...."
  ];
  var INTERVIEWER_SEATED_WAITING_B = [
    "....KKKKK...",
    "...KHHHHHK..",
    "..KhHHHHHHK.",
    ".KHhhHHHHHhK",
    ".KHHHhHHsHHK",
    ".KHHHHHsSsHK",
    ".KHHHHsSSSHK",
    "KHHSHSKSSKHK",
    "KHHsSSSSSSK.",
    "KHHHsSSsSSK.",
    ".KHHKKssKK..",
    "..KKgGSSGgK.",
    "..KgGGGGGGgK",
    "..KSKGGGGKSK",
    "..KSKgGGGKSW",
    "...KHTTTTKK.",
    "...KHTTTTK..",
    ".....KBK...."
  ];
  var INTERVIEWER_MID_AIR = [
    "....KKKKK...",
    "...KHHHHHK..",
    "..KhHHHHHHK.",
    ".KHhhHHHHHhK",
    ".KHHHhHHsHHK",
    ".KHHHHsSSSHK",
    "KHHSHSKSSKHK",
    "KHHsSSSSSSK.",
    ".KHHKKssKK..",
    ".KSKgGSSGgKS",
    "K.KgGGGGGGgK",
    "..KKGGGGGGK.",
    "...KTTTTTK..",
    "..KTT...KTK.",
    ".KBK.....KBK",
    "............",
    "............",
    "............"
  ];
  var INTERVIEWER_PP_READY = [
    "....KKKKK.....",
    "...KHHHHHK....",
    "..KhHHHHHHK...",
    ".KHhhHHHHHhK..",
    ".KHHHhHHsHHK..",
    ".KHHHHHsSsHK..",
    ".KHHHHsSSSHK..",
    "KHHSHSKSSKHK..",
    "KHHsSSSSSSK...",
    "KHHHsSSsSSK...",
    ".KHHKKssKK.RR.",
    "..KKgGSSGgRRRR",
    "..KgGGGGGGPRR.",
    "..KSKGGGGKSK..",
    "..KSKgGGGKK...",
    "...KHTTTTKK...",
    "...KHTKKTK....",
    "...KBK.KBK...."
  ];
  var INTERVIEWER_PP_SWING = [
    "....KKKKK.....",
    "...KHHHHHK....",
    "..KhHHHHHHK...",
    ".KHhhHHHHHhK..",
    ".KHHHhHHsHHK..",
    ".KHHHHHsSsHK..",
    ".KHHHHsSSSHK..",
    "KHHSHSKSSKHK..",
    "KHHsSSSSSSK...",
    "KHHHsSSsSSKRR.",
    ".KHHKKssKKRRRR",
    "..KKgGSSGgKPRR",
    "..KgGGGGGGSK..",
    "..KSKGGGGKK...",
    "..KSKgGGGKK...",
    "...KHTTTTKK...",
    "...KHT.KKTK...",
    "...KBK..KBK..."
  ];
  var ICON_HORSE = [
    "...........XX.....",
    "..........XXXX....",
    ".........XXXXXX...",
    "........XXX..XX...",
    "....XXXXXXX.......",
    "..XXXXXXXXX.......",
    ".XXXXXXXXXX.......",
    "XX.XXXXXXXX.......",
    "X..XXXXXXXX.......",
    "...XX....XX.......",
    "...XX....XX.......",
    "..XX......XX......",
    "..X.......XX......",
    ".................."
  ];
  var ICON_MOON_PP = [
    "......XXXX........",
    "....XXX...........",
    "...XX......OO.....",
    "..XX.......OO.....",
    "..XX..............",
    "..XX.....RRRR.....",
    "..XXX...RRRRRR....",
    "...XXX..RRRRRR....",
    "....XXXX.RRRR.....",
    "......XXXXPP......",
    "..........PP......",
    "..........PP......",
    "..................",
    ".................."
  ];
  var ICON_FISTS = [
    "..................",
    "..................",
    "..XXXX......XXXX..",
    ".X....X....X....X.",
    ".X.XX.X....X.XX.X.",
    ".XXXXXX....XXXXXX.",
    ".XXXXXX....XXXXXX.",
    "..XXXX......XXXX..",
    "...XX........XX...",
    "...XX........XX...",
    "..................",
    "..................",
    "..................",
    ".................."
  ];
  function buildYousefCloseup(talking, blinking) {
    const w = 76;
    const h = 64;
    const c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    const ctx = c.getContext("2d");
    ctx.imageSmoothingEnabled = false;
    const px = (x, y, rw, rh, col) => {
      ctx.fillStyle = col;
      ctx.fillRect(x, y, rw, rh);
    };
    px(8, 50, 60, 14, PAL.yHairShadow);
    px(10, 51, 56, 13, PAL.yHoodie);
    px(16, 53, 44, 11, PAL.yHoodie);
    px(22, 48, 32, 6, PAL.yHairShadow);
    px(24, 49, 28, 5, PAL.yHoodieLight);
    px(28, 54, 2, 10, PAL.yHairShadow);
    px(46, 54, 2, 10, PAL.yHairShadow);
    px(31, 45, 14, 7, PAL.yHairShadow);
    px(32, 45, 12, 6, PAL.ySkinShade);
    px(15, 12, 46, 26, PAL.yHairShadow);
    px(12, 18, 52, 14, PAL.yHairShadow);
    px(34, 2, 6, 8, PAL.yHairShadow);
    px(35, 4, 4, 7, PAL.yHair);
    px(24, 5, 8, 9, PAL.yHairShadow);
    px(25, 7, 6, 8, PAL.yHair);
    px(44, 6, 9, 9, PAL.yHairShadow);
    px(45, 8, 7, 8, PAL.yHair);
    px(17, 10, 8, 8, PAL.yHairShadow);
    px(18, 11, 7, 7, PAL.yHair);
    px(52, 11, 8, 8, PAL.yHairShadow);
    px(52, 12, 7, 7, PAL.yHair);
    px(17, 11, 42, 14, PAL.yHair);
    px(14, 17, 48, 12, PAL.yHair);
    px(18, 29, 4, 7, PAL.yHairShadow);
    px(19, 30, 3, 5, PAL.ySkinShade);
    px(54, 29, 4, 7, PAL.yHairShadow);
    px(54, 30, 3, 5, PAL.ySkinShade);
    px(21, 21, 34, 25, PAL.yHairShadow);
    px(22, 22, 32, 23, PAL.ySkin);
    px(22, 24, 3, 18, PAL.ySkinShade);
    px(51, 24, 3, 18, PAL.ySkinShade);
    px(24, 22, 28, 3, PAL.ySkinShade);
    px(21, 18, 34, 6, PAL.yHair);
    px(22, 22, 7, 4, PAL.yHair);
    px(32, 22, 6, 3, PAL.yHair);
    px(44, 22, 9, 4, PAL.yHair);
    px(28, 24, 3, 2, PAL.yHairShadow);
    px(41, 23, 3, 2, PAL.yHairShadow);
    px(26, 27, 7, 2, PAL.yHairShadow);
    px(43, 27, 7, 2, PAL.yHairShadow);
    if (blinking) {
      px(27, 31, 6, 1, PAL.yHairShadow);
      px(43, 31, 6, 1, PAL.yHairShadow);
    } else {
      px(27, 30, 6, 4, PAL.yHairShadow);
      px(28, 30, 2, 2, PAL.textCream);
      px(30, 31, 2, 2, PAL.yHair);
      px(43, 30, 6, 4, PAL.yHairShadow);
      px(44, 30, 2, 2, PAL.textCream);
      px(46, 31, 2, 2, PAL.yHair);
    }
    px(37, 33, 2, 3, PAL.ySkinShade);
    px(22, 36, 4, 8, PAL.yHair);
    px(50, 36, 4, 8, PAL.yHair);
    px(24, 39, 28, 7, PAL.yHair);
    px(26, 44, 24, 3, PAL.yHairShadow);
    px(31, 38, 14, 2, PAL.yHairShadow);
    if (talking) {
      px(34, 40, 8, 3, PAL.yHairShadow);
      px(35, 41, 6, 1, PAL.ySkinShade);
    } else {
      px(34, 41, 8, 1, PAL.ySkinShade);
      px(41, 40, 2, 1, PAL.ySkinShade);
    }
    return c;
  }
  function createSpriteBank() {
    const closeupIdle = buildYousefCloseup(false, false);
    const yousefSeatedBase = renderGrid(YOUSEF_SEATED_BASE, YOUSEF_COLORS);
    const yousefFacingCamera = renderGrid(YOUSEF_FACING_CAMERA, YOUSEF_COLORS);
    const interviewerSeatedBase = renderGrid(INTERVIEWER_SEATED_BASE, INTERVIEWER_COLORS);
    const iconPalette = {
      X: PAL.textCream,
      O: PAL.speakerTag,
      R: PAL.magenta,
      P: PAL.tableLight
    };
    return {
      yousef: {
        standing: renderGrid(YOUSEF_STANDING_BASE, YOUSEF_COLORS),
        walk1: renderGrid(YOUSEF_WALK1, YOUSEF_COLORS),
        walk2: renderGrid(YOUSEF_WALK2, YOUSEF_COLORS),
        seated_neutral: yousefSeatedBase,
        seated_talk: yousefSeatedBase,
        seated_thinking: yousefSeatedBase,
        seated_flustered: yousefSeatedBase,
        mid_air: renderGrid(YOUSEF_MID_AIR, YOUSEF_COLORS),
        pingpong_ready: renderGrid(YOUSEF_PP_READY, YOUSEF_COLORS),
        pingpong_swing: renderGrid(YOUSEF_PP_SWING, YOUSEF_COLORS),
        hit_snap: renderGrid(YOUSEF_HIT_SNAP, YOUSEF_COLORS),
        hit_flat: renderGrid(YOUSEF_HIT_FLAT, YOUSEF_COLORS),
        facing_camera: yousefFacingCamera
      },
      yousefBlink: yousefSeatedBase,
      yousefFacingTalk: yousefFacingCamera,
      interviewer: {
        seated_neutral: interviewerSeatedBase,
        seated_talk: interviewerSeatedBase,
        seated_amused: interviewerSeatedBase,
        seated_stern: interviewerSeatedBase,
        seated_surprised: interviewerSeatedBase,
        seated_waiting: renderGrid(INTERVIEWER_SEATED_WAITING_A, INTERVIEWER_COLORS),
        mid_air: renderGrid(INTERVIEWER_MID_AIR, INTERVIEWER_COLORS),
        pingpong_ready: renderGrid(INTERVIEWER_PP_READY, INTERVIEWER_COLORS),
        pingpong_swing: renderGrid(INTERVIEWER_PP_SWING, INTERVIEWER_COLORS)
      },
      interviewerBlink: interviewerSeatedBase,
      interviewerWaitingB: renderGrid(INTERVIEWER_SEATED_WAITING_B, INTERVIEWER_COLORS),
      iconHorse: renderGrid(ICON_HORSE, iconPalette),
      iconMoonPP: renderGrid(ICON_MOON_PP, iconPalette),
      iconFists: renderGrid(ICON_FISTS, iconPalette),
      yousefCloseup: () => closeupIdle
    };
  }

  // src/main.ts
  var INTERNAL_W = 320;
  var INTERNAL_H = 180;
  var CHOICE_CARDS = [
    { key: "horseback", label: "HORSEBACK RACE", x: 20, y: 54, w: 86, h: 52 },
    { key: "moon", label: "MOON PING-PONG", x: 117, y: 54, w: 86, h: 52 },
    { key: "fight", label: "LET'S FIGHT", x: 214, y: 54, w: 86, h: 52 }
  ];
  var TheInterviewGame = class {
    displayCanvas;
    displayCtx;
    buffer;
    ctx;
    sprites;
    room;
    moon;
    glitch;
    audio;
    // Game state
    phase = "title";
    act = 1;
    glitchStage = 0;
    // Dialogue & typewriter state
    lineIndex = 0;
    currentLine = null;
    revealedChars = 0;
    charTimer = 0;
    charsPerSec = 42;
    // Character states in meeting room (aligned to left & right chairs in office_bg.png)
    yousefX = 322;
    yousefY = 103;
    yousefPose = "walk1";
    yousefVisible = false;
    sitTimer = -1;
    interviewerX = 56;
    interviewerY = 90;
    interviewerPose = "seated_neutral";
    // Blink timers (every 3 to 5 seconds)
    yBlinkTimer = 3.4;
    yBlinking = false;
    iBlinkTimer = 4.2;
    iBlinking = false;
    // Act 2 choice state
    refusedChoices = /* @__PURE__ */ new Set();
    hoveredChoice = null;
    shakingChoice = null;
    shakeTimer = 0;
    pendingChoiceAccepted = false;
    // Transitions & timers
    phaseTimer = 0;
    fadeAlpha = 0;
    // 0 = clear, 1 = solid black (dithered!)
    wipeProgress = 0;
    // 0..1 pixel-block wipe into moon
    zoomLevel = 1;
    // Whole-pixel zoom steps (1 -> 2 zoomed in at desk)
    // Moon Ping-Pong caption state
    moonLineIndex = 0;
    moonLineTimer = 0;
    moonPausedWaitingClick = false;
    moonComicHitTriggered = false;
    // Input state
    keys = /* @__PURE__ */ new Set();
    pointerX = 160;
    pointerY = 90;
    pointerActive = false;
    lastGamepadUp = false;
    lastGamepadDown = false;
    lastGamepadConfirm = false;
    // Loop state
    rafId = 0;
    lastFrameTime = 0;
    pausedExternal = false;
    elapsedTotal = 0;
    // UI hitboxes (in 320x180 coords)
    startBtn = { x: 118, y: 124, w: 84, h: 20 };
    replayBtn = { x: 112, y: 126, w: 96, h: 20 };
    muteBtn = { x: 6, y: 6, w: 14, h: 12 };
    constructor() {
      this.displayCanvas = document.getElementById("game-canvas");
      this.displayCtx = this.displayCanvas.getContext("2d");
      this.displayCtx.imageSmoothingEnabled = false;
      this.buffer = document.createElement("canvas");
      this.buffer.width = INTERNAL_W;
      this.buffer.height = INTERNAL_H;
      this.ctx = this.buffer.getContext("2d");
      this.ctx.imageSmoothingEnabled = false;
      this.sprites = createSpriteBank();
      this.room = new MeetingRoomScene();
      this.moon = new MoonPingPongScene();
      this.glitch = new GlitchEffect();
      this.audio = new AudioEngine();
      this.handleResize();
      window.addEventListener("resize", () => this.handleResize());
      this.bindInputs();
      this.registerWindowHandle();
      void platform.getSetting("muted").then((val) => {
        if (val === "1" && !this.audio.muted) {
          this.audio.toggleMute();
        }
      });
      this.lastFrameTime = performance.now();
      this.rafId = requestAnimationFrame((now) => this.loop(now));
    }
    /** Whole-number nearest-neighbor scaling fitting the viewport cleanly. */
    handleResize() {
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const intScale = Math.floor(Math.min(vw / INTERNAL_W, vh / INTERNAL_H));
      if (intScale >= 1) {
        const w = INTERNAL_W * intScale;
        const h = INTERNAL_H * intScale;
        this.displayCanvas.width = INTERNAL_W;
        this.displayCanvas.height = INTERNAL_H;
        this.displayCanvas.style.width = `${w}px`;
        this.displayCanvas.style.height = `${h}px`;
      } else {
        const scale = Math.min(vw / INTERNAL_W, vh / INTERNAL_H);
        this.displayCanvas.width = INTERNAL_W;
        this.displayCanvas.height = INTERNAL_H;
        this.displayCanvas.style.width = `${Math.max(160, Math.floor(INTERNAL_W * scale))}px`;
        this.displayCanvas.style.height = `${Math.max(90, Math.floor(INTERNAL_H * scale))}px`;
      }
      this.displayCtx.imageSmoothingEnabled = false;
    }
    toInternalCoords(clientX, clientY) {
      const rect = this.displayCanvas.getBoundingClientRect();
      const x = (clientX - rect.left) / Math.max(1, rect.width) * INTERNAL_W;
      const y = (clientY - rect.top) / Math.max(1, rect.height) * INTERNAL_H;
      return { x, y };
    }
    hitRect(px, py, r) {
      return px >= r.x && px <= r.x + r.w && py >= r.y && py <= r.y + r.h;
    }
    bindInputs() {
      this.displayCanvas.addEventListener("pointerdown", (e) => {
        e.preventDefault();
        this.audio.unlock();
        const { x, y } = this.toInternalCoords(e.clientX, e.clientY);
        this.pointerX = x;
        this.pointerY = y;
        this.pointerActive = true;
        if (this.hitRect(x, y, this.muteBtn)) {
          const m = this.audio.toggleMute();
          void platform.setSetting("muted", m ? "1" : "0");
          return;
        }
        this.handlePrimaryClick(x, y);
      });
      this.displayCanvas.addEventListener("pointermove", (e) => {
        const { x, y } = this.toInternalCoords(e.clientX, e.clientY);
        this.pointerX = x;
        this.pointerY = y;
        if (this.phase === "act2_moon") {
          this.pointerActive = true;
        }
        if (this.phase === "act2_choice") {
          this.hoveredChoice = null;
          for (const c of CHOICE_CARDS) {
            if (!this.refusedChoices.has(c.key) && this.hitRect(x, y, c)) {
              this.hoveredChoice = c.key;
              break;
            }
          }
        }
      });
      window.addEventListener("keydown", (e) => {
        this.audio.unlock();
        this.keys.add(e.code);
        if (e.code === "KeyM") {
          const m = this.audio.toggleMute();
          void platform.setSetting("muted", m ? "1" : "0");
          return;
        }
        if (e.code === "Space" || e.code === "Enter") {
          e.preventDefault();
          if (this.phase === "title") {
            this.startGame();
          } else if (this.phase === "ending_black" && this.phaseTimer > 1.2) {
            this.restartGame();
          } else if (this.phase === "act2_choice") {
            const target = this.hoveredChoice && !this.refusedChoices.has(this.hoveredChoice) ? this.hoveredChoice : "moon";
            this.selectChoice(target);
          } else {
            this.handleAdvanceInput();
          }
        }
        if (this.phase === "act2_choice") {
          if (e.code === "Digit1") this.selectChoice("horseback");
          if (e.code === "Digit2") this.selectChoice("moon");
          if (e.code === "Digit3") this.selectChoice("fight");
        }
      });
      window.addEventListener("keyup", (e) => {
        this.keys.delete(e.code);
      });
    }
    pollGamepad() {
      try {
        const pads = navigator.getGamepads ? navigator.getGamepads() : [];
        const gp = pads[0];
        if (!gp) return;
        const up = (gp.axes[1] ?? 0) < -0.4 || gp.buttons[12]?.pressed;
        const down = (gp.axes[1] ?? 0) > 0.4 || gp.buttons[13]?.pressed;
        const confirm = Boolean(gp.buttons[0]?.pressed || gp.buttons[9]?.pressed);
        if (up) this.keys.add("GamepadUp");
        else this.keys.delete("GamepadUp");
        if (down) this.keys.add("GamepadDown");
        else this.keys.delete("GamepadDown");
        if (confirm && !this.lastGamepadConfirm) {
          this.audio.unlock();
          if (this.phase === "title") this.startGame();
          else if (this.phase === "ending_black" && this.phaseTimer > 1.2) this.restartGame();
          else if (this.phase === "act2_choice") this.selectChoice("moon");
          else this.handleAdvanceInput();
        }
        this.lastGamepadUp = up;
        this.lastGamepadDown = down;
        this.lastGamepadConfirm = confirm;
      } catch {
      }
    }
    startGame() {
      this.audio.unlock();
      this.audio.playSfx("sfx_select", 0.6);
      this.audio.setBgmMode("room");
      platform.setTouchControls("dialogue");
      this.act = 1;
      this.glitchStage = 0;
      this.glitch.reset();
      this.refusedChoices.clear();
      this.lineIndex = 0;
      this.currentLine = null;
      this.yousefVisible = true;
      this.yousefX = 322;
      this.yousefY = 103;
      this.yousefPose = "walk1";
      this.sitTimer = -1;
      this.interviewerPose = "seated_neutral";
      this.phase = "act1_walk_in";
      this.phaseTimer = 0;
      this.fadeAlpha = 0;
      this.zoomLevel = 1;
    }
    restartGame() {
      this.startGame();
    }
    handlePrimaryClick(x, y) {
      if (this.phase === "title") {
        if (this.hitRect(x, y, this.startBtn) || y > 40) {
          this.startGame();
        }
        return;
      }
      if (this.phase === "ending_black") {
        if (this.phaseTimer > 1.2 && this.hitRect(x, y, this.replayBtn)) {
          this.restartGame();
        }
        return;
      }
      if (this.phase === "act2_choice") {
        for (const card of CHOICE_CARDS) {
          if (this.hitRect(x, y, card)) {
            this.selectChoice(card.key);
            return;
          }
        }
        return;
      }
      if (this.phase === "act2_moon") {
        if (this.moon.isPausedFiveYear && this.moonPausedWaitingClick) {
          this.handleAdvanceInput();
        } else if (!this.moon.isPausedFiveYear) {
          this.moon.requestPlayerJump(y);
        }
        return;
      }
      this.handleAdvanceInput();
    }
    selectChoice(key) {
      if (this.shakingChoice) return;
      if (this.refusedChoices.has(key)) return;
      if (key === "moon") {
        this.audio.playSfx("sfx_select", 0.75);
        this.pendingChoiceAccepted = true;
        this.phase = "act2_choice_reply";
        this.setDialogueLine({
          id: "choice_moon",
          speaker: "Yousef",
          text: CHOICE_REPLIES.moon,
          yousefPose: "seated_thinking",
          interviewerPose: "seated_surprised"
        });
      } else {
        this.audio.playSfx("sfx_refuse", 0.7);
        this.shakingChoice = key;
        this.shakeTimer = 0.42;
        this.refusedChoices.add(key);
        this.pendingChoiceAccepted = false;
      }
    }
    setDialogueLine(line) {
      this.currentLine = line;
      this.revealedChars = 0;
      this.charTimer = 0;
      if (line.yousefPose) this.yousefPose = line.yousefPose;
      if (line.interviewerPose) this.interviewerPose = line.interviewerPose;
      if (line.glitchStage !== void 0) {
        this.glitchStage = line.glitchStage;
        if (line.glitchStage >= 1) {
          this.audio.setBgmMode("room_glitch");
        }
      }
    }
    handleAdvanceInput() {
      if (this.phase === "act1_walk_in") {
        this.yousefX = 228;
        this.yousefY = 88;
        this.yousefPose = "seated_neutral";
        this.sitTimer = -1;
        this.phase = "act1_dialogue";
        this.lineIndex = 0;
        this.setDialogueLine(ACT1_AND_ACT2_LINES[0]);
        return;
      }
      if (this.phase === "act1_dialogue" || this.phase === "act2_dialogue") {
        if (!this.currentLine) return;
        const total = plainTextLength(this.currentLine.text);
        if (this.revealedChars < total) {
          this.revealedChars = total;
          return;
        }
        if (this.currentLine.event === "start_act2") {
          this.act = 2;
          this.glitchStage = 1;
          this.phase = "act2_dialogue";
          this.audio.setBgmMode("room_glitch");
          this.audio.playSfx("sfx_glitch", 0.65);
        } else if (this.currentLine.event === "escalate_glitch") {
          this.glitchStage = 2;
          this.audio.playSfx("sfx_glitch", 0.75);
        } else if (this.currentLine.event === "open_choice") {
          this.phase = "act2_choice";
          this.currentLine = null;
          return;
        }
        this.lineIndex++;
        if (this.lineIndex < ACT1_AND_ACT2_LINES.length) {
          this.setDialogueLine(ACT1_AND_ACT2_LINES[this.lineIndex]);
        }
        return;
      }
      if (this.phase === "act2_choice_reply") {
        if (!this.currentLine) return;
        const total = plainTextLength(this.currentLine.text);
        if (this.revealedChars < total) {
          this.revealedChars = total;
          return;
        }
        if (this.pendingChoiceAccepted) {
          this.currentLine = null;
          this.phase = "act2_launch";
          this.phaseTimer = 0;
          this.audio.playSfx("sfx_whoosh", 0.8);
        } else {
          this.currentLine = null;
          this.phase = "act2_choice";
        }
        return;
      }
      if (this.phase === "act2_moon" && this.moon.isPausedFiveYear) {
        if (this.currentLine) {
          const total = plainTextLength(this.currentLine.text);
          if (this.revealedChars < total) {
            this.revealedChars = total;
            return;
          }
          this.moon.isPausedFiveYear = false;
          this.moonPausedWaitingClick = false;
          this.moonLineIndex++;
          this.startMoonCaption(this.moonLineIndex);
        }
        return;
      }
      if (this.phase === "act3_dialogue") {
        if (!this.currentLine) return;
        const total = plainTextLength(this.currentLine.text);
        if (this.revealedChars < total) {
          this.revealedChars = total;
          return;
        }
        if (this.currentLine.event === "start_final_zoom") {
          this.currentLine = null;
          this.phase = "act3_zoom";
          this.phaseTimer = 0;
          this.audio.setBgmMode("near_silence");
          return;
        }
        this.lineIndex++;
        if (this.lineIndex < ACT3_LINES.length) {
          this.setDialogueLine(ACT3_LINES[this.lineIndex]);
        }
        return;
      }
      if (this.phase === "act3_final_line") {
        if (!this.currentLine) return;
        const total = plainTextLength(this.currentLine.text);
        if (this.revealedChars < total) {
          this.revealedChars = total;
          return;
        }
        this.currentLine = null;
        this.phase = "act3_hold";
        this.phaseTimer = 0;
        return;
      }
    }
    startMoonScene() {
      this.phase = "act2_moon";
      this.phaseTimer = 0;
      this.glitchStage = 0;
      this.glitch.reset();
      this.moonLineIndex = 0;
      this.moonComicHitTriggered = false;
      this.moonPausedWaitingClick = false;
      this.audio.setBgmMode("moon");
      platform.setTouchControls("pingpong");
      this.moon.reset(
        () => this.audio.playSfx("sfx_pock", 0.65, 0.96 + Math.random() * 0.08),
        () => {
          this.audio.setBgmMode("none");
          this.audio.playSfx("sfx_thud", 0.95);
        }
      );
      this.startMoonCaption(0);
    }
    startMoonCaption(idx) {
      if (idx >= MOON_LINES.length) {
        this.currentLine = null;
        return;
      }
      const line = MOON_LINES[idx];
      this.currentLine = line;
      this.revealedChars = 0;
      this.charTimer = 0;
      const plainLen = plainTextLength(line.text);
      const scaledHold = Math.min(6.2, Math.max(2.2, 2 + plainLen * 0.022));
      this.moonLineTimer = line.captionDuration ?? scaledHold;
      if (line.event === "trigger_stage3") {
        this.glitchStage = 3;
        this.audio.setBgmMode("moon_stage3");
        this.audio.playSfx("sfx_glitch", 0.8);
      }
    }
    updateTypewriter(dt) {
      if (!this.currentLine) return;
      const total = plainTextLength(this.currentLine.text);
      if (this.revealedChars >= total) return;
      this.charTimer += dt * this.charsPerSec;
      const prev = this.revealedChars;
      const next = Math.min(total, Math.floor(this.revealedChars + this.charTimer));
      if (next > prev) {
        this.charTimer -= next - prev;
        this.revealedChars = next;
        const plain = this.currentLine.text.replace(/\*\*/g, "");
        const ch = plain[next - 1];
        if (ch && ch !== " " && ch !== "." && ch !== ",") {
          this.audio.playBlip(this.currentLine.speaker, Boolean(this.currentLine.isThought));
        }
      }
    }
    updateBlinks(dt) {
      this.yBlinkTimer -= dt;
      if (this.yBlinkTimer <= 0) {
        this.yBlinking = !this.yBlinking;
        this.yBlinkTimer = this.yBlinking ? 0.14 : 3 + Math.random() * 2;
      }
      this.iBlinkTimer -= dt;
      if (this.iBlinkTimer <= 0) {
        this.iBlinking = !this.iBlinking;
        this.iBlinkTimer = this.iBlinking ? 0.14 : 3.2 + Math.random() * 1.8;
      }
    }
    step(dt) {
      const safeDt = Math.min(0.05, Math.max(0, dt));
      this.elapsedTotal += safeDt;
      this.pollGamepad();
      this.updateBlinks(safeDt);
      this.room.update(safeDt);
      this.audio.update(safeDt, this.glitchStage);
      this.glitch.update(safeDt, this.glitchStage, () => {
        if (this.glitchStage >= 1) {
          this.audio.playSfx("sfx_glitch", this.glitchStage === 3 ? 0.5 : 0.3, 0.9 + Math.random() * 0.25);
        }
      });
      if (this.shakingChoice) {
        this.shakeTimer -= safeDt;
        if (this.shakeTimer <= 0) {
          const refusedKey = this.shakingChoice;
          this.shakingChoice = null;
          this.phase = "act2_choice_reply";
          this.setDialogueLine({
            id: `choice_${refusedKey}`,
            speaker: "Yousef",
            text: CHOICE_REPLIES[refusedKey],
            yousefPose: "seated_thinking",
            interviewerPose: "seated_amused"
          });
        }
      }
      if (this.phase === "act1_walk_in") {
        this.phaseTimer += safeDt;
        if (this.sitTimer < 0) {
          this.yousefX -= 50 * safeDt;
          const walkCycle = ["walk1", "standing", "walk2", "standing"];
          this.yousefPose = walkCycle[Math.floor(this.phaseTimer * 7) % walkCycle.length];
          if (this.yousefX <= 228) {
            this.yousefX = 228;
            this.yousefPose = "seated_neutral";
            this.sitTimer = 0;
          }
        } else {
          this.sitTimer += safeDt;
          const t = Math.min(1, this.sitTimer / 0.24);
          const ease = 1 - (1 - t) * (1 - t);
          this.yousefY = Math.round(103 + (88 - 103) * ease);
          this.yousefPose = "seated_neutral";
          if (t >= 1) {
            this.yousefY = 88;
            this.sitTimer = -1;
            this.phase = "act1_dialogue";
            this.lineIndex = 0;
            this.setDialogueLine(ACT1_AND_ACT2_LINES[0]);
          }
        }
      } else if (this.phase === "act1_dialogue" || this.phase === "act2_dialogue" || this.phase === "act2_choice_reply" || this.phase === "act3_dialogue" || this.phase === "act3_final_line") {
        this.updateTypewriter(safeDt);
      } else if (this.phase === "act2_launch") {
        this.phaseTimer += safeDt;
        if (this.phaseTimer >= 0.65) {
          this.phase = "act2_wipe_to_moon";
          this.wipeProgress = 0;
        }
      } else if (this.phase === "act2_wipe_to_moon") {
        this.wipeProgress += safeDt * 1.45;
        if (this.wipeProgress >= 1) {
          this.wipeProgress = 1;
          this.startMoonScene();
        }
      } else if (this.phase === "act2_moon") {
        this.updateTypewriter(safeDt);
        const up = this.keys.has("ArrowUp") || this.keys.has("KeyW") || this.keys.has("GamepadUp") || !this.moon.isPausedFiveYear && this.keys.has("Space");
        const down = this.keys.has("ArrowDown") || this.keys.has("KeyS") || this.keys.has("GamepadDown");
        this.moon.update(safeDt, {
          up,
          down,
          pointerActive: this.pointerActive,
          pointerY: this.pointerY
        });
        const moonLineFinishedTyping = this.currentLine ? this.revealedChars >= plainTextLength(this.currentLine.text) : false;
        if (this.currentLine && !this.moon.isPausedFiveYear && !this.moonComicHitTriggered) {
          if (moonLineFinishedTyping) {
            this.moonLineTimer -= safeDt;
            if (this.moonLineTimer <= 0) {
              if (this.currentLine.event === "pause_five_years") {
                this.moon.isPausedFiveYear = true;
                this.moonPausedWaitingClick = true;
                this.audio.playSfx("sfx_pause", 0.65);
                this.moonLineIndex++;
                this.startMoonCaption(this.moonLineIndex);
              } else if (this.currentLine.event === "trigger_comic_hit") {
                this.moonComicHitTriggered = true;
                this.moon.triggerComicHit();
              } else {
                this.moonLineIndex++;
                this.startMoonCaption(this.moonLineIndex);
              }
            }
          }
        } else if (this.moon.isPausedFiveYear && this.currentLine) {
          if (moonLineFinishedTyping) {
            this.moonLineTimer -= safeDt;
            if (this.moonLineTimer <= -1.2) {
              this.moon.isPausedFiveYear = false;
              this.moonPausedWaitingClick = false;
              this.moonLineIndex++;
              this.startMoonCaption(this.moonLineIndex);
            }
          }
        }
        if (this.moon.hitState === "flat" && this.moon.hitTimer >= 1.75) {
          this.phase = "act2_moon_fade_out";
          this.fadeAlpha = 0;
          this.currentLine = null;
          this.glitchStage = 0;
          this.glitch.reset();
        }
      } else if (this.phase === "act2_moon_fade_out") {
        this.fadeAlpha += safeDt * 1.1;
        if (this.fadeAlpha >= 1) {
          this.fadeAlpha = 1;
          this.act = 3;
          this.yousefX = 228;
          this.yousefY = 88;
          this.yousefPose = "seated_flustered";
          this.interviewerPose = "seated_waiting";
          this.phase = "act3_fade_in";
          this.audio.setBgmMode("room_warm");
          platform.setTouchControls("dialogue");
        }
      } else if (this.phase === "act3_fade_in") {
        this.fadeAlpha -= safeDt * 1;
        if (this.fadeAlpha <= 0) {
          this.fadeAlpha = 0;
          this.phase = "act3_dialogue";
          this.lineIndex = 0;
          this.setDialogueLine(ACT3_LINES[0]);
        }
      } else if (this.phase === "act3_zoom") {
        this.phaseTimer += safeDt;
        if (this.phaseTimer < 0.75) {
          this.zoomLevel = 1;
        } else {
          this.zoomLevel = 2;
          if (this.phaseTimer >= 1.55) {
            this.phase = "act3_final_line";
            this.setDialogueLine(FINAL_LINE);
          }
        }
      } else if (this.phase === "act3_hold") {
        this.phaseTimer += safeDt;
        if (this.phaseTimer >= 1.6) {
          this.phase = "ending_black";
          this.phaseTimer = 0;
          this.audio.setBgmMode("none");
        }
      } else if (this.phase === "ending_black") {
        this.phaseTimer += safeDt;
      }
    }
    render() {
      const ctx = this.ctx;
      ctx.imageSmoothingEnabled = false;
      ctx.fillStyle = PAL.nearBlack;
      ctx.fillRect(0, 0, INTERNAL_W, INTERNAL_H);
      if (this.phase === "ending_black") {
        this.renderEndingBlack(ctx);
      } else if (this.phase === "act2_moon" || this.phase === "act2_moon_fade_out") {
        this.moon.render(ctx, this.sprites, { yousefTalking: false, interviewerTalking: false });
      } else if (this.phase === "act2_wipe_to_moon") {
        this.renderRoomCurrent(ctx);
        this.renderPixelBlockWipe(ctx, this.wipeProgress);
      } else {
        this.renderRoomCurrent(ctx);
      }
      if (this.glitchStage > 0 && this.phase !== "ending_black") {
        this.glitch.apply(ctx, this.glitchStage);
      }
      if (this.phase === "title") {
        this.renderTitleOverlay(ctx);
      } else if (this.phase === "act2_choice") {
        this.renderChoiceCards(ctx);
      } else if (this.phase === "act2_moon") {
        this.renderMoonUI(ctx);
      } else if (this.currentLine) {
        if (this.currentLine.isThought) {
          this.renderThoughtBubble(ctx, this.currentLine);
        } else {
          this.renderDialogueBox(ctx, this.currentLine);
        }
      }
      if (this.fadeAlpha > 0) {
        const a = Math.min(1, Math.max(0, this.fadeAlpha));
        ctx.fillStyle = `rgba(11, 11, 20, ${a})`;
        ctx.fillRect(0, 0, INTERNAL_W, INTERNAL_H);
      }
      if (this.phase !== "ending_black") {
        this.renderMuteIcon(ctx);
      }
      this.displayCtx.imageSmoothingEnabled = false;
      this.displayCtx.fillStyle = PAL.nearBlack;
      this.displayCtx.fillRect(0, 0, INTERNAL_W, INTERNAL_H);
      this.displayCtx.drawImage(this.buffer, this.glitch.shakeX, this.glitch.shakeY);
    }
    renderRoomCurrent(ctx) {
      const launchOffsetY = this.phase === "act2_launch" ? -Math.round(this.phaseTimer * this.phaseTimer * 360) : this.phase === "act2_wipe_to_moon" ? -200 : 0;
      const isZoomedOnYousef = this.phase === "act3_zoom" && this.zoomLevel === 2 || this.phase === "act3_final_line" || this.phase === "act3_hold";
      if (isZoomedOnYousef) {
        const tmp = document.createElement("canvas");
        tmp.width = INTERNAL_W;
        tmp.height = INTERNAL_H;
        const tctx = tmp.getContext("2d");
        tctx.imageSmoothingEnabled = false;
        this.room.render(tctx, this.sprites, {
          yousefX: this.yousefX,
          yousefY: this.yousefY,
          yousefPose: "facing_camera",
          yousefVisible: true,
          yousefTalking: false,
          yousefBlinking: false,
          interviewerX: this.interviewerX,
          interviewerY: this.interviewerY,
          interviewerPose: this.interviewerPose,
          interviewerTalking: false,
          interviewerBlinking: false,
          warmerAct3: true,
          glitch: this.glitch
        });
        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(tmp, 160, 56, 160, 90, 0, 0, 320, 180);
        return;
      }
      this.room.render(ctx, this.sprites, {
        yousefX: this.yousefX,
        yousefY: this.yousefY,
        yousefPose: this.yousefPose,
        yousefVisible: this.yousefVisible,
        yousefTalking: false,
        yousefBlinking: false,
        interviewerX: this.interviewerX,
        interviewerY: this.interviewerY,
        interviewerPose: this.interviewerPose,
        interviewerTalking: false,
        interviewerBlinking: false,
        warmerAct3: this.act === 3,
        glitch: this.glitch,
        launchOffsetY
      });
    }
    renderPixelBlockWipe(ctx, progress) {
      const moonBuf = document.createElement("canvas");
      moonBuf.width = INTERNAL_W;
      moonBuf.height = INTERNAL_H;
      const mctx = moonBuf.getContext("2d");
      mctx.imageSmoothingEnabled = false;
      this.moon.render(mctx, this.sprites, { yousefTalking: false, interviewerTalking: false });
      const block = 10;
      const cols = Math.ceil(INTERNAL_W / block);
      const rows = Math.ceil(INTERNAL_H / block);
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const threshold = c / cols * 0.65 + (r * 7 + c * 13) % 11 / 11 * 0.35;
          if (progress > threshold) {
            ctx.drawImage(moonBuf, c * block, r * block, block, block, c * block, r * block, block, block);
          }
        }
      }
    }
    renderTitleOverlay(ctx) {
      const bx = 68;
      const by = 18;
      const bw = 184;
      const bh = 38;
      ctx.fillStyle = "rgba(20, 18, 31, 0.92)";
      ctx.fillRect(bx, by, bw, bh);
      ctx.strokeStyle = PAL.textCream;
      ctx.lineWidth = 1;
      ctx.strokeRect(bx + 0.5, by + 0.5, bw - 1, bh - 1);
      drawPixelText(ctx, "THE INTERVIEW", 160, by + 10, PAL.speakerTag, {
        scale: 2,
        align: "center",
        shadowColor: PAL.nearBlack
      });
      drawPixelText(ctx, "16 Dash  -  12:00 PM", 160, by + 27, PAL.textCream, {
        align: "center"
      });
      const s = this.startBtn;
      const hover = this.hitRect(this.pointerX, this.pointerY, s);
      ctx.fillStyle = hover ? PAL.coolShadow : PAL.panel;
      ctx.fillRect(s.x, s.y, s.w, s.h);
      ctx.strokeStyle = hover ? PAL.speakerTag : PAL.textCream;
      ctx.strokeRect(s.x + 0.5, s.y + 0.5, s.w - 1, s.h - 1);
      drawPixelText(ctx, "START", s.x + s.w / 2, s.y + 7, hover ? PAL.speakerTag : PAL.textCream, {
        align: "center"
      });
      drawPixelText(ctx, "CLICK OR PRESS SPACE", 160, 152, PAL.textCream, {
        align: "center",
        shadowColor: PAL.nearBlack
      });
    }
    renderDialogueBox(ctx, line) {
      const bx = 12;
      const by = 132;
      const bw = 296;
      const bh = 42;
      ctx.fillStyle = "rgba(20, 18, 31, 0.88)";
      ctx.fillRect(bx, by, bw, bh);
      ctx.strokeStyle = PAL.textCream;
      ctx.lineWidth = 1;
      ctx.strokeRect(bx + 0.5, by + 0.5, bw - 1, bh - 1);
      const tagText = line.speaker;
      const tagW = tagText === "Interviewer" ? 62 : 40;
      const tagX = tagText === "Yousef" ? bx + bw - tagW : bx;
      const tagY = by - 10;
      ctx.fillStyle = PAL.panel;
      ctx.fillRect(tagX, tagY, tagW, 10);
      ctx.strokeStyle = PAL.textCream;
      ctx.strokeRect(tagX + 0.5, tagY + 0.5, tagW - 1, 9);
      drawPixelText(ctx, tagText, tagX + 5, tagY + 2, PAL.speakerTag);
      const wrapped = wrapPixelText(line.text, bw - 14);
      drawWrappedPixelText(ctx, wrapped, bx + 7, by + 6, PAL.textCream, {
        lineHeight: 8,
        boldColor: PAL.speakerTag,
        maxChars: this.revealedChars
      });
      if (this.revealedChars >= plainTextLength(line.text) && Math.floor(this.elapsedTotal * 3) % 2 === 0) {
        const ax = bx + bw - 9;
        const ay = by + bh - 7;
        ctx.fillStyle = PAL.speakerTag;
        ctx.fillRect(ax, ay, 5, 1);
        ctx.fillRect(ax + 1, ay + 1, 3, 1);
        ctx.fillRect(ax + 2, ay + 2, 1, 1);
      }
    }
    renderThoughtBubble(ctx, line) {
      ctx.fillStyle = "rgba(20, 18, 31, 0.22)";
      ctx.fillRect(0, 0, INTERNAL_W, INTERNAL_H);
      const isYousef = line.speaker === "Yousef";
      const maxW = 196;
      const wrapped = wrapPixelText(line.text, maxW);
      const contentW = Math.min(maxW, Math.max(48, ...wrapped.map((l) => l.width)));
      const contentH = wrapped.length * 8;
      const anchorX = isYousef ? 247 : 74;
      const bx = Math.max(14, Math.min(INTERNAL_W - contentW - 24, Math.round(anchorX - contentW / 2 - 6)));
      const by = Math.max(12, 74 - contentH - 12);
      const bw = contentW + 12;
      const bh = contentH + 10;
      ctx.fillStyle = "rgba(20, 18, 31, 0.85)";
      ctx.fillRect(bx + 1, by + 1, bw - 2, bh - 2);
      ctx.fillStyle = PAL.thoughtText;
      ctx.fillRect(bx + 2, by, bw - 4, 1);
      ctx.fillRect(bx + 2, by + bh - 1, bw - 4, 1);
      ctx.fillRect(bx, by + 2, 1, bh - 4);
      ctx.fillRect(bx + bw - 1, by + 2, 1, bh - 4);
      ctx.fillRect(bx + 1, by + 1, 1, 1);
      ctx.fillRect(bx + bw - 2, by + 1, 1, 1);
      ctx.fillRect(bx + 1, by + bh - 2, 1, 1);
      ctx.fillRect(bx + bw - 2, by + bh - 2, 1, 1);
      ctx.fillStyle = PAL.thoughtText;
      ctx.fillRect(anchorX - 1, by + bh + 2, 3, 2);
      ctx.fillRect(anchorX, by + bh + 6, 2, 2);
      ctx.fillRect(anchorX + (isYousef ? 1 : -1), by + bh + 10, 1, 1);
      drawWrappedPixelText(ctx, wrapped, bx + 6, by + 5, PAL.thoughtText, {
        lineHeight: 8,
        maxChars: this.revealedChars
      });
      if (this.revealedChars >= plainTextLength(line.text) && Math.floor(this.elapsedTotal * 3) % 2 === 0) {
        ctx.fillStyle = PAL.thoughtText;
        ctx.fillRect(bx + bw - 6, by + bh - 5, 2, 2);
      }
    }
    renderChoiceCards(ctx) {
      ctx.fillStyle = "rgba(20, 18, 31, 0.42)";
      ctx.fillRect(0, 0, INTERNAL_W, INTERNAL_H);
      for (const card of CHOICE_CARDS) {
        const refused = this.refusedChoices.has(card.key);
        const shaking = this.shakingChoice === card.key;
        const hover = !refused && this.hoveredChoice === card.key;
        const ox = shaking ? Math.round(Math.sin(this.shakeTimer * Math.PI * 10) * 3) : 0;
        const cx = card.x + ox;
        const cy = card.y;
        ctx.fillStyle = refused ? PAL.coolShadow : hover ? PAL.sky : PAL.panel;
        ctx.fillRect(cx, cy, card.w, card.h);
        ctx.strokeStyle = refused ? PAL.craters : hover ? PAL.speakerTag : PAL.textCream;
        ctx.lineWidth = 1;
        ctx.strokeRect(cx + 0.5, cy + 0.5, card.w - 1, card.h - 1);
        const icon = card.key === "horseback" ? this.sprites.iconHorse : card.key === "moon" ? this.sprites.iconMoonPP : this.sprites.iconFists;
        ctx.drawImage(icon, Math.round(cx + (card.w - icon.width) / 2), cy + 10);
        const labelColor = refused ? PAL.groundShade : hover ? PAL.speakerTag : PAL.textCream;
        const lines = wrapPixelText(card.label, card.w - 8);
        drawWrappedPixelText(ctx, lines, cx + card.w / 2, cy + 31, labelColor, {
          align: "center",
          lineHeight: 8
        });
        if (refused) {
          ctx.fillStyle = "rgba(20, 18, 31, 0.55)";
          ctx.fillRect(cx + 1, cy + 1, card.w - 2, card.h - 2);
        }
      }
    }
    renderMoonUI(ctx) {
      if (this.currentLine) {
        const wrapped = wrapPixelText(`${this.currentLine.speaker}: ${this.currentLine.text}`, 274);
        const stripH = Math.max(16, wrapped.length * 8 + 6);
        ctx.fillStyle = "rgba(20, 18, 31, 0.80)";
        ctx.fillRect(24, 4, 288, stripH);
        ctx.strokeStyle = PAL.craters;
        ctx.lineWidth = 1;
        ctx.strokeRect(24.5, 4.5, 287, stripH - 1);
        drawWrappedPixelText(ctx, wrapped, 30, 8, PAL.textCream, {
          lineHeight: 8,
          boldColor: PAL.speakerTag,
          maxChars: this.revealedChars + this.currentLine.speaker.length + 2
        });
      }
      if (this.moon.isPausedFiveYear) {
        if (Math.floor(this.elapsedTotal * 3.2) % 2 === 0) {
          ctx.fillStyle = PAL.panel;
          ctx.fillRect(268, 34, 44, 11);
          ctx.strokeStyle = PAL.speakerTag;
          ctx.strokeRect(268.5, 34.5, 43, 10);
          drawPixelText(ctx, "PAUSED", 290, 37, PAL.speakerTag, { align: "center" });
        }
      } else if (this.moonLineIndex === 0) {
        const isTouch = typeof window !== "undefined" && window.matchMedia?.("(pointer: coarse)").matches;
        const hint = isTouch ? "TAP OR AIM UP TO JUMP" : "W / UP / CLICK TO JUMP";
        ctx.fillStyle = "rgba(20, 18, 31, 0.78)";
        ctx.fillRect(88, 165, 144, 11);
        drawPixelText(ctx, hint, 160, 168, PAL.textCream, {
          align: "center"
        });
      }
    }
    renderEndingBlack(ctx) {
      ctx.fillStyle = PAL.nearBlack;
      ctx.fillRect(0, 0, INTERNAL_W, INTERNAL_H);
      if (this.phaseTimer > 1.5) {
        const r = this.replayBtn;
        const hover = this.hitRect(this.pointerX, this.pointerY, r);
        ctx.fillStyle = PAL.panel;
        ctx.fillRect(r.x, r.y, r.w, r.h);
        ctx.strokeStyle = hover ? PAL.speakerTag : PAL.textCream;
        ctx.strokeRect(r.x + 0.5, r.y + 0.5, r.w - 1, r.h - 1);
        drawPixelText(ctx, "PLAY AGAIN", r.x + r.w / 2, r.y + 7, hover ? PAL.speakerTag : PAL.textCream, {
          align: "center"
        });
      }
    }
    renderMuteIcon(ctx) {
      const b = this.muteBtn;
      ctx.fillStyle = PAL.panel;
      ctx.fillRect(b.x, b.y, b.w, b.h);
      ctx.strokeStyle = PAL.craters;
      ctx.strokeRect(b.x + 0.5, b.y + 0.5, b.w - 1, b.h - 1);
      ctx.fillStyle = this.audio.muted ? PAL.groundShade : PAL.textCream;
      ctx.fillRect(b.x + 3, b.y + 4, 2, 4);
      ctx.fillRect(b.x + 5, b.y + 3, 2, 6);
      if (this.audio.muted) {
        ctx.fillStyle = PAL.magenta;
        ctx.fillRect(b.x + 9, b.y + 4, 1, 1);
        ctx.fillRect(b.x + 10, b.y + 5, 1, 2);
        ctx.fillRect(b.x + 9, b.y + 7, 1, 1);
      } else {
        ctx.fillStyle = PAL.speakerTag;
        ctx.fillRect(b.x + 9, b.y + 4, 1, 4);
        ctx.fillRect(b.x + 11, b.y + 3, 1, 6);
      }
    }
    loop(now) {
      const dt = (now - this.lastFrameTime) / 1e3;
      this.lastFrameTime = now;
      if (!this.pausedExternal) {
        this.step(dt);
      }
      this.render();
      this.rafId = requestAnimationFrame((t) => this.loop(t));
    }
    getSnapshot() {
      const screen = this.phase === "title" ? "title" : this.phase === "ending_black" ? "gameover" : "playing";
      return {
        screen,
        score: 0,
        lives: 1,
        act: this.act,
        phase: this.phase,
        lineIndex: this.lineIndex,
        moonLineIndex: this.moonLineIndex,
        glitchStage: this.glitchStage,
        isPausedFiveYear: this.moon.isPausedFiveYear,
        refusedChoices: Array.from(this.refusedChoices),
        player: {
          x: this.interviewerX,
          y: this.interviewerY,
          paddleY: Math.round(this.moon.playerPaddleY)
        }
      };
    }
    registerWindowHandle() {
      const self = this;
      window.game = {
        get state() {
          return self.getSnapshot();
        },
        sim(seconds) {
          const steps = Math.max(1, Math.ceil(seconds / (1 / 60)));
          const dt = seconds / steps;
          for (let i = 0; i < steps; i++) {
            self.step(dt);
          }
          self.render();
        },
        pause() {
          self.pausedExternal = true;
        },
        resume() {
          self.pausedExternal = false;
          self.lastFrameTime = performance.now();
        },
        skipToPhase(phase) {
          if (phase === "act2_choice") {
            self.act = 2;
            self.glitchStage = 2;
            self.yousefVisible = true;
            self.yousefX = 228;
            self.yousefY = 88;
            self.yousefPose = "seated_thinking";
            self.interviewerPose = "seated_stern";
            self.currentLine = null;
            self.phase = "act2_choice";
          } else if (phase === "act2_launch") {
            self.act = 2;
            self.glitchStage = 2;
            self.yousefVisible = true;
            self.yousefX = 228;
            self.yousefY = 88;
            self.yousefPose = "seated_thinking";
            self.interviewerPose = "seated_surprised";
            self.currentLine = null;
            self.phase = "act2_launch";
            self.phaseTimer = 0.34;
          } else if (phase === "act2_moon") {
            self.act = 2;
            self.startMoonScene();
          } else if (phase === "act3_final_line") {
            self.act = 3;
            self.glitchStage = 0;
            self.yousefVisible = true;
            self.yousefX = 228;
            self.yousefY = 88;
            self.yousefPose = "facing_camera";
            self.interviewerPose = "seated_surprised";
            self.zoomLevel = 2;
            self.phase = "act3_final_line";
            self.setDialogueLine(FINAL_LINE);
            self.revealedChars = plainTextLength(FINAL_LINE.text);
          }
          self.render();
        }
      };
    }
  };
  window.addEventListener("DOMContentLoaded", () => {
    new TheInterviewGame();
  });
})();
//# sourceMappingURL=data:application/json;base64,ewogICJ2ZXJzaW9uIjogMywKICAic291cmNlcyI6IFsiLi4vc3JjL2F1ZGlvLnRzIiwgIi4uL3NyYy9mb250LnRzIiwgIi4uL3NyYy9wYWxldHRlLnRzIiwgIi4uL3NyYy9nbGl0Y2gudHMiLCAiLi4vc3JjL3BsYXRmb3JtLnRzIiwgIi4uL3NyYy9zY2VuZXMvbWVldGluZ1Jvb20udHMiLCAiLi4vc3JjL3NjZW5lcy9tb29uUGluZ1BvbmcudHMiLCAiLi4vc3JjL3NjcmlwdC50cyIsICIuLi9zcmMvc3ByaXRlcy50cyIsICIuLi9zcmMvbWFpbi50cyJdLAogICJzb3VyY2VzQ29udGVudCI6IFsiaW1wb3J0IHsgU3BlYWtlciB9IGZyb20gJy4vdHlwZXMnO1xuXG5leHBvcnQgdHlwZSBTZnhOYW1lID1cbiAgfCAnYmxpcF95b3VzZWYnXG4gIHwgJ2JsaXBfaW50ZXJ2aWV3ZXInXG4gIHwgJ2JsaXBfdGhvdWdodCdcbiAgfCAnc2Z4X2dsaXRjaCdcbiAgfCAnc2Z4X3dob29zaCdcbiAgfCAnc2Z4X3BvY2snXG4gIHwgJ3NmeF90aHVkJ1xuICB8ICdzZnhfcmVmdXNlJ1xuICB8ICdzZnhfc2VsZWN0J1xuICB8ICdzZnhfcGF1c2UnO1xuXG5leHBvcnQgdHlwZSBCZ21UcmFjayA9ICdub25lJyB8ICdyb29tJyB8ICdyb29tX2dsaXRjaCcgfCAnbW9vbicgfCAnbW9vbl9zdGFnZTMnIHwgJ3Jvb21fd2FybScgfCAnbmVhcl9zaWxlbmNlJztcblxuY29uc3QgU0ZYX1VSTFM6IFJlY29yZDxTZnhOYW1lLCBzdHJpbmc+ID0ge1xuICBibGlwX3lvdXNlZjogJ2Fzc2V0cy9hdWRpby9ibGlwX3lvdXNlZi53YXYnLFxuICBibGlwX2ludGVydmlld2VyOiAnYXNzZXRzL2F1ZGlvL2JsaXBfaW50ZXJ2aWV3ZXIud2F2JyxcbiAgYmxpcF90aG91Z2h0OiAnYXNzZXRzL2F1ZGlvL2JsaXBfdGhvdWdodC53YXYnLFxuICBzZnhfZ2xpdGNoOiAnYXNzZXRzL2F1ZGlvL3NmeF9nbGl0Y2gud2F2JyxcbiAgc2Z4X3dob29zaDogJ2Fzc2V0cy9hdWRpby9zZnhfd2hvb3NoLndhdicsXG4gIHNmeF9wb2NrOiAnYXNzZXRzL2F1ZGlvL3NmeF9wb2NrLndhdicsXG4gIHNmeF90aHVkOiAnYXNzZXRzL2F1ZGlvL3NmeF90aHVkLndhdicsXG4gIHNmeF9yZWZ1c2U6ICdhc3NldHMvYXVkaW8vc2Z4X3JlZnVzZS53YXYnLFxuICBzZnhfc2VsZWN0OiAnYXNzZXRzL2F1ZGlvL3NmeF9zZWxlY3Qud2F2JyxcbiAgc2Z4X3BhdXNlOiAnYXNzZXRzL2F1ZGlvL3NmeF9wYXVzZS53YXYnLFxufTtcblxuZXhwb3J0IGNsYXNzIEF1ZGlvRW5naW5lIHtcbiAgcHJpdmF0ZSBjdHg6IEF1ZGlvQ29udGV4dCB8IG51bGwgPSBudWxsO1xuICBwcml2YXRlIG1hc3RlckdhaW46IEdhaW5Ob2RlIHwgbnVsbCA9IG51bGw7XG4gIHByaXZhdGUgYmdtR2FpbjogR2Fpbk5vZGUgfCBudWxsID0gbnVsbDtcbiAgcHJpdmF0ZSBzZnhHYWluOiBHYWluTm9kZSB8IG51bGwgPSBudWxsO1xuXG4gIHByaXZhdGUgc2Z4QnVmZmVycyA9IG5ldyBNYXA8U2Z4TmFtZSwgQXVkaW9CdWZmZXI+KCk7XG4gIHByaXZhdGUgYmdtQnVmZmVycyA9IG5ldyBNYXA8J3Jvb20nIHwgJ21vb24nLCBBdWRpb0J1ZmZlcj4oKTtcbiAgcHJpdmF0ZSBjdXJyZW50QmdtU291cmNlOiBBdWRpb0J1ZmZlclNvdXJjZU5vZGUgfCBudWxsID0gbnVsbDtcbiAgcHJpdmF0ZSBjdXJyZW50QmdtRmlsZTogJ3Jvb20nIHwgJ21vb24nIHwgbnVsbCA9IG51bGw7XG4gIHByaXZhdGUgY3VycmVudE1vZGU6IEJnbVRyYWNrID0gJ25vbmUnO1xuXG4gIHByaXZhdGUgdW5sb2NrZWQgPSBmYWxzZTtcbiAgcHJpdmF0ZSBsb2FkaW5nU3RhcnRlZCA9IGZhbHNlO1xuICBwdWJsaWMgbXV0ZWQgPSBmYWxzZTtcblxuICBwcml2YXRlIGJsaXBDb29sZG93biA9IDA7XG4gIHByaXZhdGUgZ2xpdGNoQXVkaW9UaW1lciA9IDA7XG5cbiAgcHVibGljIHVubG9jaygpOiB2b2lkIHtcbiAgICBpZiAodGhpcy51bmxvY2tlZCAmJiB0aGlzLmN0eCkge1xuICAgICAgaWYgKHRoaXMuY3R4LnN0YXRlID09PSAnc3VzcGVuZGVkJykge1xuICAgICAgICB2b2lkIHRoaXMuY3R4LnJlc3VtZSgpO1xuICAgICAgfVxuICAgICAgcmV0dXJuO1xuICAgIH1cbiAgICB0cnkge1xuICAgICAgY29uc3QgQUMgPSB3aW5kb3cuQXVkaW9Db250ZXh0IHx8ICh3aW5kb3cgYXMgdW5rbm93biBhcyB7IHdlYmtpdEF1ZGlvQ29udGV4dDogdHlwZW9mIEF1ZGlvQ29udGV4dCB9KS53ZWJraXRBdWRpb0NvbnRleHQ7XG4gICAgICBpZiAoIUFDKSByZXR1cm47XG4gICAgICB0aGlzLmN0eCA9IG5ldyBBQygpO1xuICAgICAgdGhpcy5tYXN0ZXJHYWluID0gdGhpcy5jdHguY3JlYXRlR2FpbigpO1xuICAgICAgdGhpcy5tYXN0ZXJHYWluLmdhaW4udmFsdWUgPSB0aGlzLm11dGVkID8gMCA6IDE7XG4gICAgICB0aGlzLm1hc3RlckdhaW4uY29ubmVjdCh0aGlzLmN0eC5kZXN0aW5hdGlvbik7XG5cbiAgICAgIHRoaXMuYmdtR2FpbiA9IHRoaXMuY3R4LmNyZWF0ZUdhaW4oKTtcbiAgICAgIHRoaXMuYmdtR2Fpbi5nYWluLnZhbHVlID0gMC4zNDtcbiAgICAgIHRoaXMuYmdtR2Fpbi5jb25uZWN0KHRoaXMubWFzdGVyR2Fpbik7XG5cbiAgICAgIHRoaXMuc2Z4R2FpbiA9IHRoaXMuY3R4LmNyZWF0ZUdhaW4oKTtcbiAgICAgIHRoaXMuc2Z4R2Fpbi5nYWluLnZhbHVlID0gMC42NTtcbiAgICAgIHRoaXMuc2Z4R2Fpbi5jb25uZWN0KHRoaXMubWFzdGVyR2Fpbik7XG5cbiAgICAgIHRoaXMudW5sb2NrZWQgPSB0cnVlO1xuICAgICAgaWYgKHRoaXMuY3R4LnN0YXRlID09PSAnc3VzcGVuZGVkJykge1xuICAgICAgICB2b2lkIHRoaXMuY3R4LnJlc3VtZSgpO1xuICAgICAgfVxuICAgICAgaWYgKCF0aGlzLmxvYWRpbmdTdGFydGVkKSB7XG4gICAgICAgIHRoaXMubG9hZGluZ1N0YXJ0ZWQgPSB0cnVlO1xuICAgICAgICB2b2lkIHRoaXMucHJlbG9hZEFsbCgpO1xuICAgICAgfVxuICAgIH0gY2F0Y2gge1xuICAgICAgLy8gQXVkaW8gdW5hdmFpbGFibGUgaW4gaGVhZGxlc3MgLyByZXN0cmljdGVkIGVudmlyb25tZW50c1xuICAgIH1cbiAgfVxuXG4gIHByaXZhdGUgYXN5bmMgcHJlbG9hZEFsbCgpOiBQcm9taXNlPHZvaWQ+IHtcbiAgICBpZiAoIXRoaXMuY3R4KSByZXR1cm47XG4gICAgY29uc3QgbG9hZEJ1ZiA9IGFzeW5jICh1cmw6IHN0cmluZyk6IFByb21pc2U8QXVkaW9CdWZmZXIgfCBudWxsPiA9PiB7XG4gICAgICB0cnkge1xuICAgICAgICBjb25zdCByZXMgPSBhd2FpdCBmZXRjaCh1cmwpO1xuICAgICAgICBpZiAoIXJlcy5vaykgcmV0dXJuIG51bGw7XG4gICAgICAgIGNvbnN0IGFiID0gYXdhaXQgcmVzLmFycmF5QnVmZmVyKCk7XG4gICAgICAgIHJldHVybiBhd2FpdCB0aGlzLmN0eCEuZGVjb2RlQXVkaW9EYXRhKGFiKTtcbiAgICAgIH0gY2F0Y2gge1xuICAgICAgICByZXR1cm4gbnVsbDtcbiAgICAgIH1cbiAgICB9O1xuXG4gICAgY29uc3Qgc2Z4RW50cmllcyA9IE9iamVjdC5lbnRyaWVzKFNGWF9VUkxTKSBhcyBbU2Z4TmFtZSwgc3RyaW5nXVtdO1xuICAgIGF3YWl0IFByb21pc2UuYWxsKFtcbiAgICAgIC4uLnNmeEVudHJpZXMubWFwKGFzeW5jIChbbmFtZSwgdXJsXSkgPT4ge1xuICAgICAgICBjb25zdCBidWYgPSBhd2FpdCBsb2FkQnVmKHVybCk7XG4gICAgICAgIGlmIChidWYpIHRoaXMuc2Z4QnVmZmVycy5zZXQobmFtZSwgYnVmKTtcbiAgICAgIH0pLFxuICAgICAgbG9hZEJ1ZignYXNzZXRzL2F1ZGlvL2JnbV9yb29tLm1wMycpLnRoZW4oKGIpID0+IHtcbiAgICAgICAgaWYgKGIpIHtcbiAgICAgICAgICB0aGlzLmJnbUJ1ZmZlcnMuc2V0KCdyb29tJywgYik7XG4gICAgICAgICAgaWYgKHRoaXMuY3VycmVudE1vZGUgPT09ICdyb29tJyB8fCB0aGlzLmN1cnJlbnRNb2RlID09PSAncm9vbV9nbGl0Y2gnIHx8IHRoaXMuY3VycmVudE1vZGUgPT09ICdyb29tX3dhcm0nIHx8IHRoaXMuY3VycmVudE1vZGUgPT09ICduZWFyX3NpbGVuY2UnKSB7XG4gICAgICAgICAgICB0aGlzLmFwcGx5QmdtTW9kZSh0aGlzLmN1cnJlbnRNb2RlLCB0cnVlKTtcbiAgICAgICAgICB9XG4gICAgICAgIH1cbiAgICAgIH0pLFxuICAgICAgbG9hZEJ1ZignYXNzZXRzL2F1ZGlvL2JnbV9tb29uLm1wMycpLnRoZW4oKGIpID0+IHtcbiAgICAgICAgaWYgKGIpIHtcbiAgICAgICAgICB0aGlzLmJnbUJ1ZmZlcnMuc2V0KCdtb29uJywgYik7XG4gICAgICAgICAgaWYgKHRoaXMuY3VycmVudE1vZGUgPT09ICdtb29uJyB8fCB0aGlzLmN1cnJlbnRNb2RlID09PSAnbW9vbl9zdGFnZTMnKSB7XG4gICAgICAgICAgICB0aGlzLmFwcGx5QmdtTW9kZSh0aGlzLmN1cnJlbnRNb2RlLCB0cnVlKTtcbiAgICAgICAgICB9XG4gICAgICAgIH1cbiAgICAgIH0pLFxuICAgIF0pO1xuICB9XG5cbiAgcHVibGljIHRvZ2dsZU11dGUoKTogYm9vbGVhbiB7XG4gICAgdGhpcy5tdXRlZCA9ICF0aGlzLm11dGVkO1xuICAgIGlmICh0aGlzLm1hc3RlckdhaW4gJiYgdGhpcy5jdHgpIHtcbiAgICAgIHRoaXMubWFzdGVyR2Fpbi5nYWluLnNldFRhcmdldEF0VGltZSh0aGlzLm11dGVkID8gMCA6IDEsIHRoaXMuY3R4LmN1cnJlbnRUaW1lLCAwLjAzKTtcbiAgICB9XG4gICAgcmV0dXJuIHRoaXMubXV0ZWQ7XG4gIH1cblxuICBwdWJsaWMgc2V0QmdtTW9kZShtb2RlOiBCZ21UcmFjayk6IHZvaWQge1xuICAgIGlmICh0aGlzLmN1cnJlbnRNb2RlID09PSBtb2RlKSByZXR1cm47XG4gICAgdGhpcy5jdXJyZW50TW9kZSA9IG1vZGU7XG4gICAgdGhpcy5hcHBseUJnbU1vZGUobW9kZSwgZmFsc2UpO1xuICB9XG5cbiAgcHJpdmF0ZSBhcHBseUJnbU1vZGUobW9kZTogQmdtVHJhY2ssIGZvcmNlUmVzdGFydDogYm9vbGVhbik6IHZvaWQge1xuICAgIGlmICghdGhpcy5jdHggfHwgIXRoaXMuYmdtR2FpbikgcmV0dXJuO1xuICAgIGNvbnN0IG5vdyA9IHRoaXMuY3R4LmN1cnJlbnRUaW1lO1xuXG4gICAgaWYgKG1vZGUgPT09ICdub25lJykge1xuICAgICAgdGhpcy5iZ21HYWluLmdhaW4uc2V0VGFyZ2V0QXRUaW1lKDAsIG5vdywgMC4wOCk7XG4gICAgICBpZiAodGhpcy5jdXJyZW50QmdtU291cmNlKSB7XG4gICAgICAgIHRyeSB7XG4gICAgICAgICAgdGhpcy5jdXJyZW50QmdtU291cmNlLnN0b3Aobm93ICsgMC4xNSk7XG4gICAgICAgIH0gY2F0Y2gge1xuICAgICAgICAgIC8vIGlnbm9yZVxuICAgICAgICB9XG4gICAgICAgIHRoaXMuY3VycmVudEJnbVNvdXJjZSA9IG51bGw7XG4gICAgICAgIHRoaXMuY3VycmVudEJnbUZpbGUgPSBudWxsO1xuICAgICAgfVxuICAgICAgcmV0dXJuO1xuICAgIH1cblxuICAgIGNvbnN0IHdhbnRlZEZpbGU6ICdyb29tJyB8ICdtb29uJyA9IG1vZGUgPT09ICdtb29uJyB8fCBtb2RlID09PSAnbW9vbl9zdGFnZTMnID8gJ21vb24nIDogJ3Jvb20nO1xuICAgIGNvbnN0IGJ1ZiA9IHRoaXMuYmdtQnVmZmVycy5nZXQod2FudGVkRmlsZSk7XG4gICAgaWYgKCFidWYpIHJldHVybjtcblxuICAgIGlmIChmb3JjZVJlc3RhcnQgfHwgdGhpcy5jdXJyZW50QmdtRmlsZSAhPT0gd2FudGVkRmlsZSB8fCAhdGhpcy5jdXJyZW50QmdtU291cmNlKSB7XG4gICAgICBpZiAodGhpcy5jdXJyZW50QmdtU291cmNlKSB7XG4gICAgICAgIHRyeSB7XG4gICAgICAgICAgdGhpcy5jdXJyZW50QmdtU291cmNlLnN0b3Aobm93ICsgMC4wNSk7XG4gICAgICAgIH0gY2F0Y2gge1xuICAgICAgICAgIC8vIGlnbm9yZVxuICAgICAgICB9XG4gICAgICB9XG4gICAgICBjb25zdCBzcmMgPSB0aGlzLmN0eC5jcmVhdGVCdWZmZXJTb3VyY2UoKTtcbiAgICAgIHNyYy5idWZmZXIgPSBidWY7XG4gICAgICBzcmMubG9vcCA9IHRydWU7XG4gICAgICBzcmMuY29ubmVjdCh0aGlzLmJnbUdhaW4pO1xuICAgICAgc3JjLnN0YXJ0KG5vdyk7XG4gICAgICB0aGlzLmN1cnJlbnRCZ21Tb3VyY2UgPSBzcmM7XG4gICAgICB0aGlzLmN1cnJlbnRCZ21GaWxlID0gd2FudGVkRmlsZTtcbiAgICB9XG5cbiAgICBsZXQgdGFyZ2V0R2FpbiA9IDAuMzQ7XG4gICAgbGV0IHRhcmdldFJhdGUgPSAxLjA7XG5cbiAgICBpZiAobW9kZSA9PT0gJ3Jvb20nKSB7XG4gICAgICB0YXJnZXRHYWluID0gMC4zNDtcbiAgICAgIHRhcmdldFJhdGUgPSAxLjA7XG4gICAgfSBlbHNlIGlmIChtb2RlID09PSAncm9vbV9nbGl0Y2gnKSB7XG4gICAgICB0YXJnZXRHYWluID0gMC4zMDtcbiAgICAgIHRhcmdldFJhdGUgPSAwLjk2NTsgLy8gU2xpZ2h0bHkgZGV0dW5lZCBmb3IgQWN0IDJcbiAgICB9IGVsc2UgaWYgKG1vZGUgPT09ICdtb29uJykge1xuICAgICAgdGFyZ2V0R2FpbiA9IDAuMzY7XG4gICAgICB0YXJnZXRSYXRlID0gMS4wO1xuICAgIH0gZWxzZSBpZiAobW9kZSA9PT0gJ21vb25fc3RhZ2UzJykge1xuICAgICAgdGFyZ2V0R2FpbiA9IDAuMzI7XG4gICAgICB0YXJnZXRSYXRlID0gMC44NjsgLy8gUGl0Y2gtYmVudCBkb3duIGZvciBjb21pYyBwYW5pY1xuICAgIH0gZWxzZSBpZiAobW9kZSA9PT0gJ3Jvb21fd2FybScpIHtcbiAgICAgIHRhcmdldEdhaW4gPSAwLjI0OyAvLyBPcGVuaW5nIHRoZW1lIHJldHVybnMsIHNvZnRlclxuICAgICAgdGFyZ2V0UmF0ZSA9IDEuMDtcbiAgICB9IGVsc2UgaWYgKG1vZGUgPT09ICduZWFyX3NpbGVuY2UnKSB7XG4gICAgICB0YXJnZXRHYWluID0gMC4wMzsgLy8gRHJvcHMgdG8gbmVhci1zaWxlbmNlIGZvciBmaW5hbCB6b29tICYgbGluZVxuICAgICAgdGFyZ2V0UmF0ZSA9IDAuOTk7XG4gICAgfVxuXG4gICAgdGhpcy5iZ21HYWluLmdhaW4uc2V0VGFyZ2V0QXRUaW1lKHRhcmdldEdhaW4sIG5vdywgMC4zNSk7XG4gICAgaWYgKHRoaXMuY3VycmVudEJnbVNvdXJjZSkge1xuICAgICAgdGhpcy5jdXJyZW50QmdtU291cmNlLnBsYXliYWNrUmF0ZS5zZXRUYXJnZXRBdFRpbWUodGFyZ2V0UmF0ZSwgbm93LCAwLjI1KTtcbiAgICB9XG4gIH1cblxuICBwdWJsaWMgdXBkYXRlKGR0OiBudW1iZXIsIGdsaXRjaFN0YWdlOiAwIHwgMSB8IDIgfCAzKTogdm9pZCB7XG4gICAgaWYgKHRoaXMuYmxpcENvb2xkb3duID4gMCkgdGhpcy5ibGlwQ29vbGRvd24gLT0gZHQ7XG4gICAgaWYgKCF0aGlzLmN0eCB8fCAhdGhpcy5jdXJyZW50QmdtU291cmNlIHx8IHRoaXMubXV0ZWQpIHJldHVybjtcblxuICAgIC8vIFN1YnRsZSBkZXR1bmUgd29iYmxlIGluIEFjdCAyIC8gU3RhZ2UgMyBzdHV0dGVyc1xuICAgIGlmICh0aGlzLmN1cnJlbnRNb2RlID09PSAncm9vbV9nbGl0Y2gnICYmIGdsaXRjaFN0YWdlID49IDEpIHtcbiAgICAgIHRoaXMuZ2xpdGNoQXVkaW9UaW1lciArPSBkdDtcbiAgICAgIGNvbnN0IHdvYmJsZSA9IE1hdGguc2luKHRoaXMuZ2xpdGNoQXVkaW9UaW1lciAqIDIuNCkgKiAoZ2xpdGNoU3RhZ2UgPT09IDIgPyAwLjAyNSA6IDAuMDEyKTtcbiAgICAgIHRoaXMuY3VycmVudEJnbVNvdXJjZS5wbGF5YmFja1JhdGUuc2V0VmFsdWVBdFRpbWUoMC45NjUgKyB3b2JibGUsIHRoaXMuY3R4LmN1cnJlbnRUaW1lKTtcbiAgICB9IGVsc2UgaWYgKHRoaXMuY3VycmVudE1vZGUgPT09ICdtb29uX3N0YWdlMycpIHtcbiAgICAgIHRoaXMuZ2xpdGNoQXVkaW9UaW1lciArPSBkdDtcbiAgICAgIGNvbnN0IGRpcCA9IE1hdGguc2luKHRoaXMuZ2xpdGNoQXVkaW9UaW1lciAqIDcuNSkgPiAwLjc1ID8gLTAuMTQgOiAwO1xuICAgICAgdGhpcy5jdXJyZW50QmdtU291cmNlLnBsYXliYWNrUmF0ZS5zZXRWYWx1ZUF0VGltZSgwLjg2ICsgZGlwLCB0aGlzLmN0eC5jdXJyZW50VGltZSk7XG4gICAgfVxuICB9XG5cbiAgcHVibGljIHBsYXlCbGlwKHNwZWFrZXI6IFNwZWFrZXIsIGlzVGhvdWdodCA9IGZhbHNlKTogdm9pZCB7XG4gICAgaWYgKHRoaXMuYmxpcENvb2xkb3duID4gMCkgcmV0dXJuO1xuICAgIHRoaXMuYmxpcENvb2xkb3duID0gMC4wNTU7XG4gICAgY29uc3QgbmFtZTogU2Z4TmFtZSA9IGlzVGhvdWdodFxuICAgICAgPyAnYmxpcF90aG91Z2h0J1xuICAgICAgOiBzcGVha2VyID09PSAnWW91c2VmJ1xuICAgICAgICA/ICdibGlwX3lvdXNlZidcbiAgICAgICAgOiAnYmxpcF9pbnRlcnZpZXdlcic7XG4gICAgY29uc3Qgaml0dGVyID0gMC45NiArIE1hdGgucmFuZG9tKCkgKiAwLjA4O1xuICAgIHRoaXMucGxheVNmeChuYW1lLCBpc1Rob3VnaHQgPyAwLjM1IDogMC40NSwgaml0dGVyKTtcbiAgfVxuXG4gIHB1YmxpYyBwbGF5U2Z4KG5hbWU6IFNmeE5hbWUsIHZvbHVtZSA9IDAuNzUsIHJhdGUgPSAxLjApOiB2b2lkIHtcbiAgICBpZiAoIXRoaXMuY3R4IHx8ICF0aGlzLnNmeEdhaW4gfHwgdGhpcy5tdXRlZCkgcmV0dXJuO1xuICAgIGNvbnN0IGJ1ZiA9IHRoaXMuc2Z4QnVmZmVycy5nZXQobmFtZSk7XG4gICAgaWYgKCFidWYpIHJldHVybjtcbiAgICB0cnkge1xuICAgICAgY29uc3Qgc3JjID0gdGhpcy5jdHguY3JlYXRlQnVmZmVyU291cmNlKCk7XG4gICAgICBzcmMuYnVmZmVyID0gYnVmO1xuICAgICAgc3JjLnBsYXliYWNrUmF0ZS52YWx1ZSA9IHJhdGU7XG4gICAgICBjb25zdCBnID0gdGhpcy5jdHguY3JlYXRlR2FpbigpO1xuICAgICAgZy5nYWluLnZhbHVlID0gdm9sdW1lO1xuICAgICAgc3JjLmNvbm5lY3QoZyk7XG4gICAgICBnLmNvbm5lY3QodGhpcy5zZnhHYWluKTtcbiAgICAgIHNyYy5zdGFydCgpO1xuICAgIH0gY2F0Y2gge1xuICAgICAgLy8gU2FmZSBuby1vcFxuICAgIH1cbiAgfVxufVxuIiwgIi8qKlxuICogQ3Jpc3AgMTAwJSBwaXhlbC1ncmlkIGJpdG1hcCBmb250ICg0eDYgZ2x5cGhzLCA1cHggYWR2YW5jZSwgOHB4IGxpbmUgaGVpZ2h0KS5cbiAqIFplcm8gYW50aS1hbGlhc2luZywgemVybyBtaXhlZCBwaXhlbCBzaXplcywgc3VwcG9ydHMgKipib2xkKiogbWFya3VwIGZvciBzdHJlc3NlZCB3b3Jkcy5cbiAqL1xuXG5jb25zdCBHTFlQSFM6IFJlY29yZDxzdHJpbmcsIHN0cmluZ1tdPiA9IHtcbiAgQTogWycuWFguJywgJ1guLlgnLCAnWFhYWCcsICdYLi5YJywgJ1guLlgnLCAnLi4uLiddLFxuICBCOiBbJ1hYWC4nLCAnWC4uWCcsICdYWFguJywgJ1guLlgnLCAnWFhYLicsICcuLi4uJ10sXG4gIEM6IFsnLlhYWCcsICdYLi4uJywgJ1guLi4nLCAnWC4uLicsICcuWFhYJywgJy4uLi4nXSxcbiAgRDogWydYWFguJywgJ1guLlgnLCAnWC4uWCcsICdYLi5YJywgJ1hYWC4nLCAnLi4uLiddLFxuICBFOiBbJ1hYWFgnLCAnWC4uLicsICdYWFguJywgJ1guLi4nLCAnWFhYWCcsICcuLi4uJ10sXG4gIEY6IFsnWFhYWCcsICdYLi4uJywgJ1hYWC4nLCAnWC4uLicsICdYLi4uJywgJy4uLi4nXSxcbiAgRzogWycuWFhYJywgJ1guLi4nLCAnWC5YWCcsICdYLi5YJywgJy5YWFgnLCAnLi4uLiddLFxuICBIOiBbJ1guLlgnLCAnWC4uWCcsICdYWFhYJywgJ1guLlgnLCAnWC4uWCcsICcuLi4uJ10sXG4gIEk6IFsnWFhYLicsICcuWC4uJywgJy5YLi4nLCAnLlguLicsICdYWFguJywgJy4uLi4nXSxcbiAgSjogWycuLlhYJywgJy4uLlgnLCAnLi4uWCcsICdYLi5YJywgJy5YWC4nLCAnLi4uLiddLFxuICBLOiBbJ1guLlgnLCAnWC5YLicsICdYWC4uJywgJ1guWC4nLCAnWC4uWCcsICcuLi4uJ10sXG4gIEw6IFsnWC4uLicsICdYLi4uJywgJ1guLi4nLCAnWC4uLicsICdYWFhYJywgJy4uLi4nXSxcbiAgTTogWydYLi5YJywgJ1hYWFgnLCAnWFhYWCcsICdYLi5YJywgJ1guLlgnLCAnLi4uLiddLFxuICBOOiBbJ1guLlgnLCAnWFguWCcsICdYLlhYJywgJ1guLlgnLCAnWC4uWCcsICcuLi4uJ10sXG4gIE86IFsnLlhYLicsICdYLi5YJywgJ1guLlgnLCAnWC4uWCcsICcuWFguJywgJy4uLi4nXSxcbiAgUDogWydYWFguJywgJ1guLlgnLCAnWFhYLicsICdYLi4uJywgJ1guLi4nLCAnLi4uLiddLFxuICBROiBbJy5YWC4nLCAnWC4uWCcsICdYLi5YJywgJ1guWFgnLCAnLlhYWCcsICcuLi4uJ10sXG4gIFI6IFsnWFhYLicsICdYLi5YJywgJ1hYWC4nLCAnWC5YLicsICdYLi5YJywgJy4uLi4nXSxcbiAgUzogWycuWFhYJywgJ1guLi4nLCAnLlhYLicsICcuLi5YJywgJ1hYWC4nLCAnLi4uLiddLFxuICBUOiBbJ1hYWC4nLCAnLlguLicsICcuWC4uJywgJy5YLi4nLCAnLlguLicsICcuLi4uJ10sXG4gIFU6IFsnWC4uWCcsICdYLi5YJywgJ1guLlgnLCAnWC4uWCcsICcuWFguJywgJy4uLi4nXSxcbiAgVjogWydYLi5YJywgJ1guLlgnLCAnWC4uWCcsICcuWFguJywgJy5YWC4nLCAnLi4uLiddLFxuICBXOiBbJ1guLlgnLCAnWC4uWCcsICdYWFhYJywgJ1hYWFgnLCAnWC4uWCcsICcuLi4uJ10sXG4gIFg6IFsnWC4uWCcsICcuWFguJywgJy5YWC4nLCAnLlhYLicsICdYLi5YJywgJy4uLi4nXSxcbiAgWTogWydYLi5YJywgJ1guLlgnLCAnLlhYLicsICcuWC4uJywgJy5YLi4nLCAnLi4uLiddLFxuICBaOiBbJ1hYWFgnLCAnLi5YLicsICcuWC4uJywgJ1guLi4nLCAnWFhYWCcsICcuLi4uJ10sXG5cbiAgYTogWycuLi4uJywgJy5YWC4nLCAnLi5YWCcsICdYLi5YJywgJy5YWFgnLCAnLi4uLiddLFxuICBiOiBbJ1guLi4nLCAnWFhYLicsICdYLi5YJywgJ1guLlgnLCAnWFhYLicsICcuLi4uJ10sXG4gIGM6IFsnLi4uLicsICcuWFhYJywgJ1guLi4nLCAnWC4uLicsICcuWFhYJywgJy4uLi4nXSxcbiAgZDogWycuLi5YJywgJy5YWFgnLCAnWC4uWCcsICdYLi5YJywgJy5YWFgnLCAnLi4uLiddLFxuICBlOiBbJy4uLi4nLCAnLlhYLicsICdYWFhYJywgJ1guLi4nLCAnLlhYWCcsICcuLi4uJ10sXG4gIGY6IFsnLi5YWCcsICcuWC4uJywgJ1hYWC4nLCAnLlguLicsICcuWC4uJywgJy4uLi4nXSxcbiAgZzogWycuLi4uJywgJy5YWFgnLCAnWC4uWCcsICcuWFhYJywgJy4uLlgnLCAnLlhYLiddLFxuICBoOiBbJ1guLi4nLCAnWFhYLicsICdYLi5YJywgJ1guLlgnLCAnWC4uWCcsICcuLi4uJ10sXG4gIGk6IFsnLlguLicsICcuLi4uJywgJy5YLi4nLCAnLlguLicsICcuWC4uJywgJy4uLi4nXSxcbiAgajogWycuLlguJywgJy4uLi4nLCAnLi5YLicsICcuLlguJywgJ1guWC4nLCAnLlguLiddLFxuICBrOiBbJ1guLi4nLCAnWC5YLicsICdYWC4uJywgJ1guWC4nLCAnWC4uWCcsICcuLi4uJ10sXG4gIGw6IFsnLlguLicsICcuWC4uJywgJy5YLi4nLCAnLlguLicsICcuLlguJywgJy4uLi4nXSxcbiAgbTogWycuLi4uJywgJ1hYWFgnLCAnWC5YWCcsICdYLi5YJywgJ1guLlgnLCAnLi4uLiddLFxuICBuOiBbJy4uLi4nLCAnWFhYLicsICdYLi5YJywgJ1guLlgnLCAnWC4uWCcsICcuLi4uJ10sXG4gIG86IFsnLi4uLicsICcuWFguJywgJ1guLlgnLCAnWC4uWCcsICcuWFguJywgJy4uLi4nXSxcbiAgcDogWycuLi4uJywgJ1hYWC4nLCAnWC4uWCcsICdYWFguJywgJ1guLi4nLCAnWC4uLiddLFxuICBxOiBbJy4uLi4nLCAnLlhYWCcsICdYLi5YJywgJy5YWFgnLCAnLi4uWCcsICcuLi5YJ10sXG4gIHI6IFsnLi4uLicsICdYLlhYJywgJ1hYLi4nLCAnWC4uLicsICdYLi4uJywgJy4uLi4nXSxcbiAgczogWycuLi4uJywgJy5YWFgnLCAnWFguLicsICcuLlhYJywgJ1hYWC4nLCAnLi4uLiddLFxuICB0OiBbJy5YLi4nLCAnWFhYLicsICcuWC4uJywgJy5YLi4nLCAnLi5YLicsICcuLi4uJ10sXG4gIHU6IFsnLi4uLicsICdYLi5YJywgJ1guLlgnLCAnWC4uWCcsICcuWFhYJywgJy4uLi4nXSxcbiAgdjogWycuLi4uJywgJ1guLlgnLCAnWC4uWCcsICcuWFguJywgJy5YWC4nLCAnLi4uLiddLFxuICB3OiBbJy4uLi4nLCAnWC4uWCcsICdYLi5YJywgJ1hYWFgnLCAnWC5YWCcsICcuLi4uJ10sXG4gIHg6IFsnLi4uLicsICdYLi5YJywgJy5YWC4nLCAnLlhYLicsICdYLi5YJywgJy4uLi4nXSxcbiAgeTogWycuLi4uJywgJ1guLlgnLCAnWC4uWCcsICcuWFhYJywgJy4uLlgnLCAnLlhYLiddLFxuICB6OiBbJy4uLi4nLCAnWFhYWCcsICcuLlguJywgJy5YLi4nLCAnWFhYWCcsICcuLi4uJ10sXG5cbiAgJzAnOiBbJy5YWC4nLCAnWC5YWCcsICdYWC5YJywgJ1guLlgnLCAnLlhYLicsICcuLi4uJ10sXG4gICcxJzogWycuWC4uJywgJ1hYLi4nLCAnLlguLicsICcuWC4uJywgJ1hYWC4nLCAnLi4uLiddLFxuICAnMic6IFsnWFhYLicsICcuLi5YJywgJy5YWC4nLCAnWC4uLicsICdYWFhYJywgJy4uLi4nXSxcbiAgJzMnOiBbJ1hYWC4nLCAnLi4uWCcsICcuWFguJywgJy4uLlgnLCAnWFhYLicsICcuLi4uJ10sXG4gICc0JzogWydYLi5YJywgJ1guLlgnLCAnWFhYWCcsICcuLi5YJywgJy4uLlgnLCAnLi4uLiddLFxuICAnNSc6IFsnWFhYWCcsICdYLi4uJywgJ1hYWC4nLCAnLi4uWCcsICdYWFguJywgJy4uLi4nXSxcbiAgJzYnOiBbJy5YWFgnLCAnWC4uLicsICdYWFguJywgJ1guLlgnLCAnLlhYLicsICcuLi4uJ10sXG4gICc3JzogWydYWFhYJywgJy4uLlgnLCAnLi5YLicsICcuWC4uJywgJy5YLi4nLCAnLi4uLiddLFxuICAnOCc6IFsnLlhYLicsICdYLi5YJywgJy5YWC4nLCAnWC4uWCcsICcuWFguJywgJy4uLi4nXSxcbiAgJzknOiBbJy5YWC4nLCAnWC4uWCcsICcuWFhYJywgJy4uLlgnLCAnWFhYLicsICcuLi4uJ10sXG5cbiAgJy4nOiBbJy4uLi4nLCAnLi4uLicsICcuLi4uJywgJy4uLi4nLCAnLlguLicsICcuLi4uJ10sXG4gICcsJzogWycuLi4uJywgJy4uLi4nLCAnLi4uLicsICcuLlguJywgJy4uWC4nLCAnLlguLiddLFxuICAnISc6IFsnLlguLicsICcuWC4uJywgJy5YLi4nLCAnLi4uLicsICcuWC4uJywgJy4uLi4nXSxcbiAgJz8nOiBbJy5YWC4nLCAnWC4uWCcsICcuLlguJywgJy4uLi4nLCAnLi5YLicsICcuLi4uJ10sXG4gIFwiJ1wiOiBbJy5YLi4nLCAnLlguLicsICcuLi4uJywgJy4uLi4nLCAnLi4uLicsICcuLi4uJ10sXG4gICdcIic6IFsnWC5YLicsICdYLlguJywgJy4uLi4nLCAnLi4uLicsICcuLi4uJywgJy4uLi4nXSxcbiAgJy0nOiBbJy4uLi4nLCAnLi4uLicsICdYWFguJywgJy4uLi4nLCAnLi4uLicsICcuLi4uJ10sXG4gICc6JzogWycuLi4uJywgJy5YLi4nLCAnLi4uLicsICcuWC4uJywgJy4uLi4nLCAnLi4uLiddLFxuICAnOyc6IFsnLi4uLicsICcuWC4uJywgJy4uLi4nLCAnLlguLicsICdYLi4uJywgJy4uLi4nXSxcbiAgJy8nOiBbJy4uLlgnLCAnLi5YLicsICcuWC4uJywgJ1guLi4nLCAnLi4uLicsICcuLi4uJ10sXG4gICcoJzogWycuLlguJywgJy5YLi4nLCAnLlguLicsICcuWC4uJywgJy4uWC4nLCAnLi4uLiddLFxuICAnKSc6IFsnLlguLicsICcuLlguJywgJy4uWC4nLCAnLi5YLicsICcuWC4uJywgJy4uLi4nXSxcbiAgJ1snOiBbJy5YWC4nLCAnLlguLicsICcuWC4uJywgJy5YLi4nLCAnLlhYLicsICcuLi4uJ10sXG4gICddJzogWycuWFguJywgJy4uWC4nLCAnLi5YLicsICcuLlguJywgJy5YWC4nLCAnLi4uLiddLFxuICAnICc6IFsnLi4uLicsICcuLi4uJywgJy4uLi4nLCAnLi4uLicsICcuLi4uJywgJy4uLi4nXSxcbn07XG5cbi8vIE5hcnJvdyBnbHlwaHMgZ2V0IHRpZ2h0ZXIgYWR2YW5jZSBmb3IgY3Jpc3AgcmVhZGFiaWxpdHlcbmZ1bmN0aW9uIGNoYXJBZHZhbmNlKGNoOiBzdHJpbmcsIGJvbGQ6IGJvb2xlYW4pOiBudW1iZXIge1xuICBjb25zdCBleHRyYSA9IGJvbGQgPyAxIDogMDtcbiAgaWYgKGNoID09PSAnICcpIHJldHVybiAzO1xuICBpZiAoY2ggPT09ICdpJyB8fCBjaCA9PT0gJ2wnIHx8IGNoID09PSAnIScgfHwgY2ggPT09ICcuJyB8fCBjaCA9PT0gJywnIHx8IGNoID09PSBcIidcIiB8fCBjaCA9PT0gJzonKSByZXR1cm4gMyArIGV4dHJhO1xuICBpZiAoY2ggPT09ICdJJyB8fCBjaCA9PT0gJ3QnIHx8IGNoID09PSAnVCcgfHwgY2ggPT09ICctJyB8fCBjaCA9PT0gJygnIHx8IGNoID09PSAnKScpIHJldHVybiA0ICsgZXh0cmE7XG4gIHJldHVybiA1ICsgZXh0cmE7XG59XG5cbmV4cG9ydCBpbnRlcmZhY2UgVGV4dFJ1biB7XG4gIHRleHQ6IHN0cmluZztcbiAgYm9sZDogYm9vbGVhbjtcbn1cblxuLyoqIFBhcnNlcyAqKmJvbGQqKiBzcGFucyBpbnRvIGZsYXQgcnVucy4gKi9cbmV4cG9ydCBmdW5jdGlvbiBwYXJzZVN0eWxlZFRleHQocmF3OiBzdHJpbmcpOiBUZXh0UnVuW10ge1xuICBjb25zdCBydW5zOiBUZXh0UnVuW10gPSBbXTtcbiAgY29uc3QgcGFydHMgPSByYXcuc3BsaXQoJyoqJyk7XG4gIGZvciAobGV0IGkgPSAwOyBpIDwgcGFydHMubGVuZ3RoOyBpKyspIHtcbiAgICBpZiAocGFydHNbaV0ubGVuZ3RoID4gMCkge1xuICAgICAgcnVucy5wdXNoKHsgdGV4dDogcGFydHNbaV0sIGJvbGQ6IGkgJSAyID09PSAxIH0pO1xuICAgIH1cbiAgfVxuICByZXR1cm4gcnVucztcbn1cblxuLyoqIFN0cmlwcyAqKiBtYXJrZXJzIHRvIGdldCBwbGFpbiB2aXNpYmxlIHN0cmluZyBsZW5ndGguICovXG5leHBvcnQgZnVuY3Rpb24gcGxhaW5UZXh0TGVuZ3RoKHJhdzogc3RyaW5nKTogbnVtYmVyIHtcbiAgcmV0dXJuIHJhdy5yZXBsYWNlKC9cXCpcXCovZywgJycpLmxlbmd0aDtcbn1cblxuZXhwb3J0IGZ1bmN0aW9uIG1lYXN1cmVQaXhlbFRleHQocmF3OiBzdHJpbmcsIHNjYWxlID0gMSk6IG51bWJlciB7XG4gIGNvbnN0IHJ1bnMgPSBwYXJzZVN0eWxlZFRleHQocmF3KTtcbiAgbGV0IHcgPSAwO1xuICBmb3IgKGNvbnN0IHIgb2YgcnVucykge1xuICAgIGZvciAobGV0IGkgPSAwOyBpIDwgci50ZXh0Lmxlbmd0aDsgaSsrKSB7XG4gICAgICB3ICs9IGNoYXJBZHZhbmNlKHIudGV4dFtpXSwgci5ib2xkKTtcbiAgICB9XG4gIH1cbiAgcmV0dXJuIHcgKiBzY2FsZTtcbn1cblxuZXhwb3J0IGludGVyZmFjZSBXcmFwcGVkTGluZSB7XG4gIHJ1bnM6IFRleHRSdW5bXTtcbiAgd2lkdGg6IG51bWJlcjtcbn1cblxuLyoqIFdyYXBzICoqc3R5bGVkKiogdGV4dCBpbnRvIGxpbmVzIGZpdHRpbmcgd2l0aGluIG1heFdpZHRoIHBpeGVscy4gKi9cbmV4cG9ydCBmdW5jdGlvbiB3cmFwUGl4ZWxUZXh0KHJhdzogc3RyaW5nLCBtYXhXaWR0aDogbnVtYmVyKTogV3JhcHBlZExpbmVbXSB7XG4gIGNvbnN0IHJ1bnMgPSBwYXJzZVN0eWxlZFRleHQocmF3KTtcbiAgLy8gQnJlYWsgaW50byB3b3JkIHRva2VucyBrZWVwaW5nIGJvbGQgZmxhZ1xuICBjb25zdCB0b2tlbnM6IHsgdGV4dDogc3RyaW5nOyBib2xkOiBib29sZWFuOyBpc1NwYWNlOiBib29sZWFuIH1bXSA9IFtdO1xuICBmb3IgKGNvbnN0IHJ1biBvZiBydW5zKSB7XG4gICAgY29uc3QgcGllY2VzID0gcnVuLnRleHQuc3BsaXQoLyggKykvKTtcbiAgICBmb3IgKGNvbnN0IHAgb2YgcGllY2VzKSB7XG4gICAgICBpZiAoIXApIGNvbnRpbnVlO1xuICAgICAgdG9rZW5zLnB1c2goeyB0ZXh0OiBwLCBib2xkOiBydW4uYm9sZCwgaXNTcGFjZTogcFswXSA9PT0gJyAnIH0pO1xuICAgIH1cbiAgfVxuXG4gIGNvbnN0IGxpbmVzOiBXcmFwcGVkTGluZVtdID0gW107XG4gIGxldCBjdXJyZW50UnVuczogVGV4dFJ1bltdID0gW107XG4gIGxldCBjdXJyZW50VyA9IDA7XG5cbiAgY29uc3QgdG9rZW5XaWR0aCA9ICh0OiBzdHJpbmcsIGJvbGQ6IGJvb2xlYW4pID0+IHtcbiAgICBsZXQgdyA9IDA7XG4gICAgZm9yIChsZXQgaSA9IDA7IGkgPCB0Lmxlbmd0aDsgaSsrKSB3ICs9IGNoYXJBZHZhbmNlKHRbaV0sIGJvbGQpO1xuICAgIHJldHVybiB3O1xuICB9O1xuXG4gIGZvciAoY29uc3QgdG9rIG9mIHRva2Vucykge1xuICAgIGNvbnN0IHR3ID0gdG9rZW5XaWR0aCh0b2sudGV4dCwgdG9rLmJvbGQpO1xuICAgIGlmICh0b2suaXNTcGFjZSAmJiBjdXJyZW50UnVucy5sZW5ndGggPT09IDApIGNvbnRpbnVlO1xuICAgIGlmICghdG9rLmlzU3BhY2UgJiYgY3VycmVudFcgPiAwICYmIGN1cnJlbnRXICsgdHcgPiBtYXhXaWR0aCkge1xuICAgICAgLy8gVHJpbSB0cmFpbGluZyBzcGFjZVxuICAgICAgaWYgKGN1cnJlbnRSdW5zLmxlbmd0aCA+IDAgJiYgY3VycmVudFJ1bnNbY3VycmVudFJ1bnMubGVuZ3RoIC0gMV0udGV4dC50cmltKCkgPT09ICcnKSB7XG4gICAgICAgIGNvbnN0IHNwID0gY3VycmVudFJ1bnMucG9wKCkhO1xuICAgICAgICBjdXJyZW50VyAtPSB0b2tlbldpZHRoKHNwLnRleHQsIHNwLmJvbGQpO1xuICAgICAgfVxuICAgICAgbGluZXMucHVzaCh7IHJ1bnM6IGN1cnJlbnRSdW5zLCB3aWR0aDogY3VycmVudFcgfSk7XG4gICAgICBjdXJyZW50UnVucyA9IFtdO1xuICAgICAgY3VycmVudFcgPSAwO1xuICAgIH1cbiAgICBjdXJyZW50UnVucy5wdXNoKHsgdGV4dDogdG9rLnRleHQsIGJvbGQ6IHRvay5ib2xkIH0pO1xuICAgIGN1cnJlbnRXICs9IHR3O1xuICB9XG4gIGlmIChjdXJyZW50UnVucy5sZW5ndGggPiAwKSB7XG4gICAgbGluZXMucHVzaCh7IHJ1bnM6IGN1cnJlbnRSdW5zLCB3aWR0aDogY3VycmVudFcgfSk7XG4gIH1cbiAgcmV0dXJuIGxpbmVzO1xufVxuXG4vKiogRHJhd3MgYSBzaW5nbGUgZ2x5cGggYXQgaW50ZWdlciAoeCwgeSkgd2l0aCBvcHRpb25hbCB3aG9sZS1udW1iZXIgc2NhbGUgYW5kIGJvbGQgKDFweCBkb3VibGUtc3RyaWtlKS4gKi9cbmZ1bmN0aW9uIGRyYXdHbHlwaChcbiAgY3R4OiBDYW52YXNSZW5kZXJpbmdDb250ZXh0MkQsXG4gIGNoOiBzdHJpbmcsXG4gIHg6IG51bWJlcixcbiAgeTogbnVtYmVyLFxuICBib2xkOiBib29sZWFuLFxuICBzY2FsZTogbnVtYmVyXG4pOiB2b2lkIHtcbiAgY29uc3QgZyA9IEdMWVBIU1tjaF0gPz8gR0xZUEhTW2NoLnRvVXBwZXJDYXNlKCldID8/IEdMWVBIU1snICddO1xuICBmb3IgKGxldCByID0gMDsgciA8IGcubGVuZ3RoOyByKyspIHtcbiAgICBjb25zdCByb3cgPSBnW3JdO1xuICAgIGZvciAobGV0IGMgPSAwOyBjIDwgcm93Lmxlbmd0aDsgYysrKSB7XG4gICAgICBpZiAocm93W2NdID09PSAnWCcpIHtcbiAgICAgICAgY3R4LmZpbGxSZWN0KHggKyBjICogc2NhbGUsIHkgKyByICogc2NhbGUsIHNjYWxlLCBzY2FsZSk7XG4gICAgICAgIGlmIChib2xkKSB7XG4gICAgICAgICAgY3R4LmZpbGxSZWN0KHggKyAoYyArIDEpICogc2NhbGUsIHkgKyByICogc2NhbGUsIHNjYWxlLCBzY2FsZSk7XG4gICAgICAgIH1cbiAgICAgIH1cbiAgICB9XG4gIH1cbn1cblxuLyoqIERyYXdzIHNpbmdsZS1saW5lIHN0eWxlZCBwaXhlbCB0ZXh0LiBTdXBwb3J0cyBtYXhDaGFycyBmb3IgdHlwZXdyaXRlciByZXZlYWwuICovXG5leHBvcnQgZnVuY3Rpb24gZHJhd1BpeGVsVGV4dChcbiAgY3R4OiBDYW52YXNSZW5kZXJpbmdDb250ZXh0MkQsXG4gIHJhdzogc3RyaW5nLFxuICB4OiBudW1iZXIsXG4gIHk6IG51bWJlcixcbiAgY29sb3I6IHN0cmluZyxcbiAgb3B0aW9ucz86IHtcbiAgICBzY2FsZT86IG51bWJlcjtcbiAgICBib2xkQ29sb3I/OiBzdHJpbmc7XG4gICAgc2hhZG93Q29sb3I/OiBzdHJpbmc7XG4gICAgYWxpZ24/OiAnbGVmdCcgfCAnY2VudGVyJyB8ICdyaWdodCc7XG4gICAgbWF4Q2hhcnM/OiBudW1iZXI7XG4gIH1cbik6IHZvaWQge1xuICBjb25zdCBzY2FsZSA9IG9wdGlvbnM/LnNjYWxlID8/IDE7XG4gIGNvbnN0IGFsaWduID0gb3B0aW9ucz8uYWxpZ24gPz8gJ2xlZnQnO1xuICBjb25zdCBtYXhDaGFycyA9IG9wdGlvbnM/Lm1heENoYXJzID8/IDk5OTk5O1xuICBjb25zdCB0b3RhbFcgPSBtZWFzdXJlUGl4ZWxUZXh0KHJhdywgc2NhbGUpO1xuICBsZXQgc3RhcnRYID0geCB8IDA7XG4gIGlmIChhbGlnbiA9PT0gJ2NlbnRlcicpIHN0YXJ0WCA9IE1hdGgucm91bmQoeCAtIHRvdGFsVyAvIDIpO1xuICBlbHNlIGlmIChhbGlnbiA9PT0gJ3JpZ2h0Jykgc3RhcnRYID0gTWF0aC5yb3VuZCh4IC0gdG90YWxXKTtcblxuICBjb25zdCBydW5zID0gcGFyc2VTdHlsZWRUZXh0KHJhdyk7XG4gIGxldCBjeCA9IHN0YXJ0WDtcbiAgbGV0IGNvdW50ID0gMDtcbiAgY29uc3QgaXkgPSB5IHwgMDtcblxuICBmb3IgKGNvbnN0IHJ1biBvZiBydW5zKSB7XG4gICAgZm9yIChsZXQgaSA9IDA7IGkgPCBydW4udGV4dC5sZW5ndGg7IGkrKykge1xuICAgICAgaWYgKGNvdW50ID49IG1heENoYXJzKSByZXR1cm47XG4gICAgICBjb25zdCBjaCA9IHJ1bi50ZXh0W2ldO1xuICAgICAgaWYgKG9wdGlvbnM/LnNoYWRvd0NvbG9yKSB7XG4gICAgICAgIGN0eC5maWxsU3R5bGUgPSBvcHRpb25zLnNoYWRvd0NvbG9yO1xuICAgICAgICBkcmF3R2x5cGgoY3R4LCBjaCwgY3ggKyBzY2FsZSwgaXkgKyBzY2FsZSwgcnVuLmJvbGQsIHNjYWxlKTtcbiAgICAgIH1cbiAgICAgIGN0eC5maWxsU3R5bGUgPSBydW4uYm9sZCAmJiBvcHRpb25zPy5ib2xkQ29sb3IgPyBvcHRpb25zLmJvbGRDb2xvciA6IGNvbG9yO1xuICAgICAgZHJhd0dseXBoKGN0eCwgY2gsIGN4LCBpeSwgcnVuLmJvbGQsIHNjYWxlKTtcbiAgICAgIGN4ICs9IGNoYXJBZHZhbmNlKGNoLCBydW4uYm9sZCkgKiBzY2FsZTtcbiAgICAgIGNvdW50Kys7XG4gICAgfVxuICB9XG59XG5cbi8qKiBEcmF3cyB3cmFwcGVkIG11bHRpLWxpbmUgc3R5bGVkIHBpeGVsIHRleHQgd2l0aCB0eXBld3JpdGVyIHJldmVhbC4gKi9cbmV4cG9ydCBmdW5jdGlvbiBkcmF3V3JhcHBlZFBpeGVsVGV4dChcbiAgY3R4OiBDYW52YXNSZW5kZXJpbmdDb250ZXh0MkQsXG4gIGxpbmVzOiBXcmFwcGVkTGluZVtdLFxuICB4OiBudW1iZXIsXG4gIHk6IG51bWJlcixcbiAgY29sb3I6IHN0cmluZyxcbiAgb3B0aW9ucz86IHtcbiAgICBsaW5lSGVpZ2h0PzogbnVtYmVyO1xuICAgIGJvbGRDb2xvcj86IHN0cmluZztcbiAgICBzaGFkb3dDb2xvcj86IHN0cmluZztcbiAgICBhbGlnbj86ICdsZWZ0JyB8ICdjZW50ZXInO1xuICAgIG1heENoYXJzPzogbnVtYmVyO1xuICB9XG4pOiB2b2lkIHtcbiAgY29uc3QgbGggPSBvcHRpb25zPy5saW5lSGVpZ2h0ID8/IDg7XG4gIGNvbnN0IGFsaWduID0gb3B0aW9ucz8uYWxpZ24gPz8gJ2xlZnQnO1xuICBsZXQgcmVtYWluaW5nID0gb3B0aW9ucz8ubWF4Q2hhcnMgPz8gOTk5OTk7XG5cbiAgZm9yIChsZXQgbGkgPSAwOyBsaSA8IGxpbmVzLmxlbmd0aDsgbGkrKykge1xuICAgIGlmIChyZW1haW5pbmcgPD0gMCkgYnJlYWs7XG4gICAgY29uc3QgbGluZSA9IGxpbmVzW2xpXTtcbiAgICBsZXQgY3ggPSBhbGlnbiA9PT0gJ2NlbnRlcicgPyBNYXRoLnJvdW5kKHggLSBsaW5lLndpZHRoIC8gMikgOiB4IHwgMDtcbiAgICBjb25zdCBjeSA9ICh5ICsgbGkgKiBsaCkgfCAwO1xuICAgIGZvciAoY29uc3QgcnVuIG9mIGxpbmUucnVucykge1xuICAgICAgZm9yIChsZXQgaSA9IDA7IGkgPCBydW4udGV4dC5sZW5ndGg7IGkrKykge1xuICAgICAgICBpZiAocmVtYWluaW5nIDw9IDApIHJldHVybjtcbiAgICAgICAgY29uc3QgY2ggPSBydW4udGV4dFtpXTtcbiAgICAgICAgaWYgKG9wdGlvbnM/LnNoYWRvd0NvbG9yKSB7XG4gICAgICAgICAgY3R4LmZpbGxTdHlsZSA9IG9wdGlvbnMuc2hhZG93Q29sb3I7XG4gICAgICAgICAgZHJhd0dseXBoKGN0eCwgY2gsIGN4ICsgMSwgY3kgKyAxLCBydW4uYm9sZCwgMSk7XG4gICAgICAgIH1cbiAgICAgICAgY3R4LmZpbGxTdHlsZSA9IHJ1bi5ib2xkICYmIG9wdGlvbnM/LmJvbGRDb2xvciA/IG9wdGlvbnMuYm9sZENvbG9yIDogY29sb3I7XG4gICAgICAgIGRyYXdHbHlwaChjdHgsIGNoLCBjeCwgY3ksIHJ1bi5ib2xkLCAxKTtcbiAgICAgICAgY3ggKz0gY2hhckFkdmFuY2UoY2gsIHJ1bi5ib2xkKTtcbiAgICAgICAgcmVtYWluaW5nLS07XG4gICAgICB9XG4gICAgfVxuICB9XG59XG4iLCAiLyoqXG4gKiBTdHJpY3QgMzEtY29sb3IgcGFsZXR0ZSBzYW1wbGVkIGZyb20gU3R5bGUgJiBNb29kIEJyaWVmIHBhZ2VzIDItMy5cbiAqIEFsbCBzaGFkaW5nIHVzZXMgc3RlcHBlZCBCYXllciBkaXRoZXJpbmcgXHUyMDE0IG5ldmVyIHNtb290aCBncmFkaWVudHMuXG4gKiBVc2VzIGNhY2hlZCA0eDQgQ2FudmFzUGF0dGVybiB0aWxlcyBmb3IgaW5zdGFudCBwaXhlbC1leGFjdCBkaXRoZXJpbmcuXG4gKi9cbmV4cG9ydCBjb25zdCBQQUwgPSB7XG4gIC8vIFlvdXNlZlxuICB5SGFpcjogJyMxNTFhMmUnLFxuICB5SGFpclNoYWRvdzogJyMwYzBmMWMnLFxuICB5U2tpbjogJyNlOGE4NzAnLFxuICB5U2tpblNoYWRlOiAnI2M4ODQ1YScsXG4gIHlIb29kaWU6ICcjMWMxYzFlJyxcbiAgeUhvb2RpZUxpZ2h0OiAnIzJlMmUzNicsXG4gIHlKZWFuczogJyMzYTVmOWEnLFxuICB5SmVhbnNTaGFkZTogJyMyYTQ2NzMnLFxuICB5U2hvZXM6ICcjM2EyYTIyJyxcblxuICAvLyBJbnRlcnZpZXdlclxuICBpT3V0bGluZTogJyMxNDBlMTAnLFxuICBpSGFpcjogJyMyYjFmMWYnLFxuICBpSGFpckxpZ2h0OiAnIzRhMzQzMCcsXG4gIGlTa2luOiAnI2YwYTg3MCcsXG4gIGlTa2luU2hhZGU6ICcjZDU4YTVjJyxcbiAgaVNoaXJ0OiAnIzcyODQzZicsXG4gIGlTaGlydFNoYWRlOiAnIzU1NjMzMCcsXG4gIGlUcm91c2VyczogJyMyYTQ1NmEnLFxuICBpU2hvZXM6ICcjNmIzZjI2JyxcblxuICAvLyBNZWV0aW5nIHJvb20gKEFjdCAxICYgQWN0IDMpXG4gIHdhbGw6ICcjZTZkOWJmJyxcbiAgd2FsbFNoYWRlOiAnI2NiYmQ5ZicsXG4gIGZsb29yOiAnIzhjNmE0YScsXG4gIHRhYmxlOiAnI2EwNzE0YScsXG4gIHRhYmxlTGlnaHQ6ICcjYzI4ZDVmJyxcbiAgc3VubGlnaHQ6ICcjZmZlOWE2JyxcbiAgY29vbFNoYWRvdzogJyMzZDNhNWMnLFxuICB0ZWFsQWNjZW50OiAnIzNlOGE4YScsXG5cbiAgLy8gTW9vbiBzY2VuZVxuICBzcGFjZTogJyMxNDEyM2EnLFxuICBza3k6ICcjMjMxZjVjJyxcbiAgc3RhcnM6ICcjZjRmMWZmJyxcbiAgZ3JvdW5kOiAnI2I5YjRkOScsXG4gIGdyb3VuZFNoYWRlOiAnIzhmODliZCcsXG4gIGNyYXRlcnM6ICcjNmI2NTk4JyxcbiAgZWFydGhCbHVlOiAnIzNkN2VlMCcsXG4gIGVhcnRoR3JlZW46ICcjNGFhODZiJyxcblxuICAvLyBHbGl0Y2ggYWNjZW50cyAmIFVJXG4gIG1hZ2VudGE6ICcjZmYzZDlhJyxcbiAgY3lhbjogJyMzZGU2ZmYnLFxuICBuZWFyQmxhY2s6ICcjMGIwYjE0JyxcbiAgcGFuZWw6ICcjMTQxMjFmJyxcbiAgdGV4dENyZWFtOiAnI2Y0ZWNkOCcsXG4gIHNwZWFrZXJUYWc6ICcjZmZjZjZiJyxcbiAgdGhvdWdodFRleHQ6ICcjYTljNGU4Jyxcbn0gYXMgY29uc3Q7XG5cbi8vIDR4NCBCYXllciBvcmRlcmVkIGRpdGhlcmluZyBtYXRyaXggKHZhbHVlcyAwLi4xNSlcbmNvbnN0IEJBWUVSNCA9IFtcbiAgWzAsIDgsIDIsIDEwXSxcbiAgWzEyLCA0LCAxNCwgNl0sXG4gIFszLCAxMSwgMSwgOV0sXG4gIFsxNSwgNywgMTMsIDVdLFxuXTtcblxuY29uc3QgcGF0dGVybkNhY2hlID0gbmV3IE1hcDxzdHJpbmcsIENhbnZhc1BhdHRlcm4gfCBudWxsPigpO1xuXG5mdW5jdGlvbiBnZXRCYXllclBhdHRlcm4oXG4gIGN0eDogQ2FudmFzUmVuZGVyaW5nQ29udGV4dDJELFxuICBjb2xvcjogc3RyaW5nLFxuICBsZXZlbDogbnVtYmVyXG4pOiBDYW52YXNQYXR0ZXJuIHwgbnVsbCB7XG4gIGNvbnN0IGtleSA9IGAke2NvbG9yfV8ke2xldmVsfWA7XG4gIGlmIChwYXR0ZXJuQ2FjaGUuaGFzKGtleSkpIHJldHVybiBwYXR0ZXJuQ2FjaGUuZ2V0KGtleSkhO1xuICBjb25zdCB0aWxlID0gZG9jdW1lbnQuY3JlYXRlRWxlbWVudCgnY2FudmFzJyk7XG4gIHRpbGUud2lkdGggPSA0O1xuICB0aWxlLmhlaWdodCA9IDQ7XG4gIGNvbnN0IHRjdHggPSB0aWxlLmdldENvbnRleHQoJzJkJykhO1xuICB0Y3R4LmZpbGxTdHlsZSA9IGNvbG9yO1xuICBmb3IgKGxldCB5ID0gMDsgeSA8IDQ7IHkrKykge1xuICAgIGZvciAobGV0IHggPSAwOyB4IDwgNDsgeCsrKSB7XG4gICAgICBpZiAoQkFZRVI0W3ldW3hdIDwgbGV2ZWwpIHtcbiAgICAgICAgdGN0eC5maWxsUmVjdCh4LCB5LCAxLCAxKTtcbiAgICAgIH1cbiAgICB9XG4gIH1cbiAgY29uc3QgcGF0ID0gY3R4LmNyZWF0ZVBhdHRlcm4odGlsZSwgJ3JlcGVhdCcpO1xuICBwYXR0ZXJuQ2FjaGUuc2V0KGtleSwgcGF0KTtcbiAgcmV0dXJuIHBhdDtcbn1cblxuLyoqIERyYXdzIGEgZGl0aGVyZWQgc29saWQtY29sb3IgcmVjdGFuZ2xlIHVzaW5nIGNhY2hlZCA0eDQgQmF5ZXIgcGF0dGVybnMgKGluc3RhbnQsIHplcm8gc21vb3RoIGdyYWRpZW50cykuICovXG5leHBvcnQgZnVuY3Rpb24gZmlsbERpdGhlclJlY3QoXG4gIGN0eDogQ2FudmFzUmVuZGVyaW5nQ29udGV4dDJELFxuICB4OiBudW1iZXIsXG4gIHk6IG51bWJlcixcbiAgdzogbnVtYmVyLFxuICBoOiBudW1iZXIsXG4gIGNvbG9yOiBzdHJpbmcsXG4gIGRlbnNpdHk6IG51bWJlclxuKTogdm9pZCB7XG4gIGlmIChkZW5zaXR5IDw9IDAgfHwgdyA8PSAwIHx8IGggPD0gMCkgcmV0dXJuO1xuICBjb25zdCBpeCA9IHggfCAwO1xuICBjb25zdCBpeSA9IHkgfCAwO1xuICBjb25zdCBpdyA9IHcgfCAwO1xuICBjb25zdCBpaCA9IGggfCAwO1xuICBpZiAoZGVuc2l0eSA+PSAwLjk4KSB7XG4gICAgY3R4LmZpbGxTdHlsZSA9IGNvbG9yO1xuICAgIGN0eC5maWxsUmVjdChpeCwgaXksIGl3LCBpaCk7XG4gICAgcmV0dXJuO1xuICB9XG4gIGNvbnN0IGxldmVsID0gTWF0aC5tYXgoMSwgTWF0aC5taW4oMTUsIE1hdGgucm91bmQoZGVuc2l0eSAqIDE2KSkpO1xuICBjb25zdCBwYXQgPSBnZXRCYXllclBhdHRlcm4oY3R4LCBjb2xvciwgbGV2ZWwpO1xuICBpZiAoIXBhdCkgcmV0dXJuO1xuICBjdHguZmlsbFN0eWxlID0gcGF0O1xuICBjdHguZmlsbFJlY3QoaXgsIGl5LCBpdywgaWgpO1xufVxuXG4vKiogRHJhd3MgYSBzdGVwcGVkIDMtYmFuZCB0cmFuc2x1Y2VudCBlZGdlIHZpZ25ldHRlIHdpdGhvdXQgZGlzdHJhY3RpbmcgZG90IGdyaWRzLiAqL1xuZXhwb3J0IGZ1bmN0aW9uIGRyYXdEaXRoZXJWaWduZXR0ZShcbiAgY3R4OiBDYW52YXNSZW5kZXJpbmdDb250ZXh0MkQsXG4gIF9jb2xvcjogc3RyaW5nLFxuICBzdHJlbmd0aDogbnVtYmVyXG4pOiB2b2lkIHtcbiAgaWYgKHN0cmVuZ3RoIDw9IDApIHJldHVybjtcbiAgY29uc3QgYjEgPSBNYXRoLnJvdW5kKDggKiBzdHJlbmd0aCk7XG4gIGNvbnN0IGIyID0gTWF0aC5yb3VuZCgxNiAqIHN0cmVuZ3RoKTtcbiAgY29uc3QgYjMgPSBNYXRoLnJvdW5kKDI0ICogc3RyZW5ndGgpO1xuXG4gIGNvbnN0IGJhbmRzOiBbbnVtYmVyLCBudW1iZXJdW10gPSBbXG4gICAgW2IxLCAwLjIyICogc3RyZW5ndGhdLFxuICAgIFtiMiwgMC4xMiAqIHN0cmVuZ3RoXSxcbiAgICBbYjMsIDAuMDYgKiBzdHJlbmd0aF0sXG4gIF07XG5cbiAgZm9yIChjb25zdCBbYiwgYWxwaGFdIG9mIGJhbmRzKSB7XG4gICAgaWYgKGIgPD0gMCkgY29udGludWU7XG4gICAgY3R4LmZpbGxTdHlsZSA9IGByZ2JhKDExLCAxMSwgMjAsICR7TWF0aC5taW4oMC40NSwgYWxwaGEpfSlgO1xuICAgIGN0eC5maWxsUmVjdCgwLCAwLCAzMjAsIGIpO1xuICAgIGN0eC5maWxsUmVjdCgwLCAxODAgLSBiLCAzMjAsIGIpO1xuICAgIGN0eC5maWxsUmVjdCgwLCBiLCBiLCAxODAgLSBiICogMik7XG4gICAgY3R4LmZpbGxSZWN0KDMyMCAtIGIsIGIsIGIsIDE4MCAtIGIgKiAyKTtcbiAgfVxufVxuIiwgImltcG9ydCB7IFBBTCwgZHJhd0RpdGhlclZpZ25ldHRlIH0gZnJvbSAnLi9wYWxldHRlJztcblxuLyoqXG4gKiAzLXN0YWdlIHBsYXlmdWwgZ2xpdGNoIHBvc3QtcHJvY2Vzc29yIGZvciB0aGUgMzIweDE4MCBwaXhlbCBidWZmZXIuXG4gKiBTdHJpY3RseSByZXNwZWN0czpcbiAqIC0gUGxheWZ1bCB1bmNhbm55LCBuZXZlciBzY2FyeVxuICogLSBObyByYXBpZCBmdWxsLXNjcmVlbiBmbGFzaGluZyAoPD0gMyBmbGFzaGVzL3NlYylcbiAqIC0gU3RlcHBlZCBkaXRoZXJpbmcgb25seSwgd2hvbGUtcGl4ZWwgc2hpZnRzIG9ubHlcbiAqL1xuZXhwb3J0IGNsYXNzIEdsaXRjaEVmZmVjdCB7XG4gIHByaXZhdGUgc2NyYXRjaDogSFRNTENhbnZhc0VsZW1lbnQ7XG4gIHByaXZhdGUgc2N0eDogQ2FudmFzUmVuZGVyaW5nQ29udGV4dDJEO1xuXG4gIHByaXZhdGUgdGltZXIgPSAwO1xuICBwcml2YXRlIHB1bHNlVGltZXIgPSAwO1xuICBwcml2YXRlIGFjdGl2ZUJ1cnN0ID0gMDtcbiAgcHJpdmF0ZSBzZWVkID0gMTMzNztcblxuICAvLyBFeHBvc2VkIHJvb20tb2JqZWN0IGdsaXRjaCBzaWduYWxzXG4gIHB1YmxpYyBjbG9ja0p1bXAgPSBmYWxzZTtcbiAgcHVibGljIHBvc3RlclNjcmFtYmxlID0gZmFsc2U7XG4gIHB1YmxpYyBsaWdodEZsaWNrZXIgPSBmYWxzZTtcbiAgcHVibGljIGNoYWlyRmxpY2tlciA9IGZhbHNlO1xuICBwdWJsaWMgc2hha2VYID0gMDtcbiAgcHVibGljIHNoYWtlWSA9IDA7XG5cbiAgcHJpdmF0ZSBsYXN0Rmxhc2hUaW1lID0gLTEwO1xuICBwcml2YXRlIHN0YXRpY0ZyYW1lc0xlZnQgPSAwO1xuXG4gIGNvbnN0cnVjdG9yKCkge1xuICAgIHRoaXMuc2NyYXRjaCA9IGRvY3VtZW50LmNyZWF0ZUVsZW1lbnQoJ2NhbnZhcycpO1xuICAgIHRoaXMuc2NyYXRjaC53aWR0aCA9IDMyMDtcbiAgICB0aGlzLnNjcmF0Y2guaGVpZ2h0ID0gMTgwO1xuICAgIGNvbnN0IGN0eCA9IHRoaXMuc2NyYXRjaC5nZXRDb250ZXh0KCcyZCcpITtcbiAgICBjdHguaW1hZ2VTbW9vdGhpbmdFbmFibGVkID0gZmFsc2U7XG4gICAgdGhpcy5zY3R4ID0gY3R4O1xuICB9XG5cbiAgcHJpdmF0ZSByYW5kKCk6IG51bWJlciB7XG4gICAgdGhpcy5zZWVkID0gKHRoaXMuc2VlZCAqIDE2NjQ1MjUgKyAxMDEzOTA0MjIzKSA+Pj4gMDtcbiAgICByZXR1cm4gdGhpcy5zZWVkIC8gNDI5NDk2NzI5NjtcbiAgfVxuXG4gIHB1YmxpYyByZXNldCgpOiB2b2lkIHtcbiAgICB0aGlzLnRpbWVyID0gMDtcbiAgICB0aGlzLnB1bHNlVGltZXIgPSAwO1xuICAgIHRoaXMuYWN0aXZlQnVyc3QgPSAwO1xuICAgIHRoaXMuY2xvY2tKdW1wID0gZmFsc2U7XG4gICAgdGhpcy5wb3N0ZXJTY3JhbWJsZSA9IGZhbHNlO1xuICAgIHRoaXMubGlnaHRGbGlja2VyID0gZmFsc2U7XG4gICAgdGhpcy5jaGFpckZsaWNrZXIgPSBmYWxzZTtcbiAgICB0aGlzLnNoYWtlWCA9IDA7XG4gICAgdGhpcy5zaGFrZVkgPSAwO1xuICAgIHRoaXMuc3RhdGljRnJhbWVzTGVmdCA9IDA7XG4gIH1cblxuICBwdWJsaWMgdXBkYXRlKGR0OiBudW1iZXIsIHN0YWdlOiAwIHwgMSB8IDIgfCAzLCBvbkNyYWNrbGU/OiAoKSA9PiB2b2lkKTogdm9pZCB7XG4gICAgdGhpcy50aW1lciArPSBkdDtcbiAgICB0aGlzLnNoYWtlWCA9IDA7XG4gICAgdGhpcy5zaGFrZVkgPSAwO1xuICAgIHRoaXMuY2xvY2tKdW1wID0gZmFsc2U7XG4gICAgdGhpcy5wb3N0ZXJTY3JhbWJsZSA9IGZhbHNlO1xuICAgIHRoaXMubGlnaHRGbGlja2VyID0gZmFsc2U7XG4gICAgdGhpcy5jaGFpckZsaWNrZXIgPSBmYWxzZTtcblxuICAgIGlmIChzdGFnZSA9PT0gMCkge1xuICAgICAgdGhpcy5hY3RpdmVCdXJzdCA9IDA7XG4gICAgICByZXR1cm47XG4gICAgfVxuXG4gICAgaWYgKHRoaXMuYWN0aXZlQnVyc3QgPiAwKSB7XG4gICAgICB0aGlzLmFjdGl2ZUJ1cnN0IC09IGR0O1xuICAgIH1cblxuICAgIGlmICh0aGlzLnN0YXRpY0ZyYW1lc0xlZnQgPiAwKSB7XG4gICAgICB0aGlzLnN0YXRpY0ZyYW1lc0xlZnQtLTtcbiAgICB9XG5cbiAgICB0aGlzLnB1bHNlVGltZXIgLT0gZHQ7XG4gICAgaWYgKHRoaXMucHVsc2VUaW1lciA8PSAwKSB7XG4gICAgICBpZiAoc3RhZ2UgPT09IDEpIHtcbiAgICAgICAgdGhpcy5wdWxzZVRpbWVyID0gMi4yICsgdGhpcy5yYW5kKCkgKiAxLjg7XG4gICAgICAgIHRoaXMuYWN0aXZlQnVyc3QgPSAwLjE0O1xuICAgICAgICBpZiAob25DcmFja2xlICYmIHRoaXMucmFuZCgpIDwgMC42NSkgb25DcmFja2xlKCk7XG4gICAgICB9IGVsc2UgaWYgKHN0YWdlID09PSAyKSB7XG4gICAgICAgIHRoaXMucHVsc2VUaW1lciA9IDAuODUgKyB0aGlzLnJhbmQoKSAqIDAuOTtcbiAgICAgICAgdGhpcy5hY3RpdmVCdXJzdCA9IDAuMjI7XG4gICAgICAgIGlmIChvbkNyYWNrbGUgJiYgdGhpcy5yYW5kKCkgPCAwLjcpIG9uQ3JhY2tsZSgpO1xuICAgICAgfSBlbHNlIHtcbiAgICAgICAgLy8gU3RhZ2UgMzogc3Ryb25nZXIsIHN0aWxsIGNhcHBlZCBhdCA8PSAzIHB1bHNlcy9zZWMgKG1pbiAwLjM4cyBhcGFydClcbiAgICAgICAgdGhpcy5wdWxzZVRpbWVyID0gMC4zOCArIHRoaXMucmFuZCgpICogMC4yODtcbiAgICAgICAgdGhpcy5hY3RpdmVCdXJzdCA9IDAuMjY7XG4gICAgICAgIGlmICh0aGlzLnRpbWVyIC0gdGhpcy5sYXN0Rmxhc2hUaW1lID49IDAuNDIpIHtcbiAgICAgICAgICB0aGlzLmxhc3RGbGFzaFRpbWUgPSB0aGlzLnRpbWVyO1xuICAgICAgICAgIHRoaXMuc3RhdGljRnJhbWVzTGVmdCA9IDI7XG4gICAgICAgIH1cbiAgICAgICAgaWYgKG9uQ3JhY2tsZSkgb25DcmFja2xlKCk7XG4gICAgICB9XG4gICAgfVxuXG4gICAgaWYgKHRoaXMuYWN0aXZlQnVyc3QgPiAwKSB7XG4gICAgICBpZiAoc3RhZ2UgPj0gMSkge1xuICAgICAgICB0aGlzLmNsb2NrSnVtcCA9IHRoaXMucmFuZCgpIDwgMC42NTtcbiAgICAgICAgdGhpcy5saWdodEZsaWNrZXIgPSB0aGlzLnJhbmQoKSA8IDAuNDU7XG4gICAgICB9XG4gICAgICBpZiAoc3RhZ2UgPj0gMikge1xuICAgICAgICB0aGlzLnBvc3RlclNjcmFtYmxlID0gdHJ1ZTtcbiAgICAgICAgdGhpcy5jaGFpckZsaWNrZXIgPSB0aGlzLnJhbmQoKSA8IDAuNTU7XG4gICAgICAgIHRoaXMuc2hha2VYID0gTWF0aC5yb3VuZCgodGhpcy5yYW5kKCkgLSAwLjUpICogMik7XG4gICAgICAgIHRoaXMuc2hha2VZID0gTWF0aC5yb3VuZCgodGhpcy5yYW5kKCkgLSAwLjUpICogMik7XG4gICAgICB9XG4gICAgICBpZiAoc3RhZ2UgPT09IDMpIHtcbiAgICAgICAgdGhpcy5zaGFrZVggPSBNYXRoLnJvdW5kKCh0aGlzLnJhbmQoKSAtIDAuNSkgKiA0KTtcbiAgICAgICAgdGhpcy5zaGFrZVkgPSBNYXRoLnJvdW5kKCh0aGlzLnJhbmQoKSAtIDAuNSkgKiAyKTtcbiAgICAgIH1cbiAgICB9XG4gIH1cblxuICBwdWJsaWMgYXBwbHkoY3R4OiBDYW52YXNSZW5kZXJpbmdDb250ZXh0MkQsIHN0YWdlOiAwIHwgMSB8IDIgfCAzKTogdm9pZCB7XG4gICAgaWYgKHN0YWdlID09PSAwKSByZXR1cm47XG5cbiAgICAvLyBDb3B5IGN1cnJlbnQgMzIweDE4MCBmcmFtZSBpbnRvIHNjcmF0Y2hcbiAgICB0aGlzLnNjdHguY2xlYXJSZWN0KDAsIDAsIDMyMCwgMTgwKTtcbiAgICB0aGlzLnNjdHguZHJhd0ltYWdlKGN0eC5jYW52YXMsIDAsIDApO1xuXG4gICAgLy8gU3RhZ2UgMTogcmFyZSAxLXBpeGVsIGhvcml6b250YWwgcm93IHNoaWZ0IGZvciBhIGZldyBmcmFtZXNcbiAgICBpZiAoc3RhZ2UgPT09IDEgJiYgdGhpcy5hY3RpdmVCdXJzdCA+IDApIHtcbiAgICAgIGNvbnN0IGJhbmRZID0gTWF0aC5mbG9vcigyNCArIHRoaXMucmFuZCgpICogMTEwKTtcbiAgICAgIGNvbnN0IGJhbmRIID0gNCArIE1hdGguZmxvb3IodGhpcy5yYW5kKCkgKiAxMCk7XG4gICAgICBjb25zdCBzaGlmdCA9IHRoaXMucmFuZCgpIDwgMC41ID8gLTEgOiAxO1xuICAgICAgY3R4LmRyYXdJbWFnZSh0aGlzLnNjcmF0Y2gsIDAsIGJhbmRZLCAzMjAsIGJhbmRILCBzaGlmdCwgYmFuZFksIDMyMCwgYmFuZEgpO1xuICAgICAgLy8gVGlueSBtYWdlbnRhL2N5YW4gMXB4IGFjY2VudCBmbGljayBvbiBhIHNpbmdsZSBzdHJpcFxuICAgICAgY3R4LmZpbGxTdHlsZSA9IHRoaXMucmFuZCgpIDwgMC41ID8gUEFMLmN5YW4gOiBQQUwubWFnZW50YTtcbiAgICAgIGN0eC5maWxsUmVjdChNYXRoLmZsb29yKHRoaXMucmFuZCgpICogMjgwKSwgYmFuZFksIDEyLCAxKTtcbiAgICB9XG5cbiAgICAvLyBTdGFnZSAyOiBzY3JlZW4tdGVhciBiYW5kcywgMXB4IG1hZ2VudGEgJiBjeWFuIGVkZ2Ugb2Zmc2V0LCBzbGlnaHQgZGl0aGVyZWQgdmlnbmV0dGVcbiAgICBpZiAoc3RhZ2UgPT09IDIpIHtcbiAgICAgIGRyYXdEaXRoZXJWaWduZXR0ZShjdHgsIFBBTC5uZWFyQmxhY2ssIDAuNTUpO1xuICAgICAgaWYgKHRoaXMuYWN0aXZlQnVyc3QgPiAwKSB7XG4gICAgICAgIGNvbnN0IGJhbmRzID0gMztcbiAgICAgICAgZm9yIChsZXQgaSA9IDA7IGkgPCBiYW5kczsgaSsrKSB7XG4gICAgICAgICAgY29uc3QgYnkgPSBNYXRoLmZsb29yKDE0ICsgdGhpcy5yYW5kKCkgKiAxMzApO1xuICAgICAgICAgIGNvbnN0IGJoID0gMyArIE1hdGguZmxvb3IodGhpcy5yYW5kKCkgKiA5KTtcbiAgICAgICAgICBjb25zdCBzaGlmdCA9ICh0aGlzLnJhbmQoKSA8IDAuNSA/IC0xIDogMSkgKiAoMSArIE1hdGguZmxvb3IodGhpcy5yYW5kKCkgKiAzKSk7XG4gICAgICAgICAgY3R4LmRyYXdJbWFnZSh0aGlzLnNjcmF0Y2gsIDAsIGJ5LCAzMjAsIGJoLCBzaGlmdCwgYnksIDMyMCwgYmgpO1xuICAgICAgICAgIC8vIDEtcGl4ZWwgbWFnZW50YS9jeWFuIGNocm9tYXRpYyBlZGdlIG9mZnNldCBiYXJzXG4gICAgICAgICAgY3R4LmZpbGxTdHlsZSA9IFBBTC5tYWdlbnRhO1xuICAgICAgICAgIGN0eC5maWxsUmVjdChNYXRoLm1heCgwLCBzaGlmdCA8IDAgPyAzMTkgKyBzaGlmdCA6IDApLCBieSwgMSwgYmgpO1xuICAgICAgICAgIGN0eC5maWxsU3R5bGUgPSBQQUwuY3lhbjtcbiAgICAgICAgICBjdHguZmlsbFJlY3QoTWF0aC5taW4oMzE5LCBNYXRoLm1heCgwLCA0MCArIGkgKiA5NSArIHNoaWZ0KSksIGJ5LCAyNCwgMSk7XG4gICAgICAgIH1cbiAgICAgIH1cbiAgICB9XG5cbiAgICAvLyBTdGFnZSAzOiBsYXJnZSByb3cgZGlzcGxhY2VtZW50LCBicmllZiBzdGF0aWMgZnJhbWVzICg8PSAzL3NlYyksIHN1YnRsZSBkYXJrZW5pbmdcbiAgICBpZiAoc3RhZ2UgPT09IDMpIHtcbiAgICAgIGRyYXdEaXRoZXJWaWduZXR0ZShjdHgsIFBBTC5uZWFyQmxhY2ssIDAuOSk7XG4gICAgICBjdHguZmlsbFN0eWxlID0gJ3JnYmEoMTEsIDExLCAyMCwgMC4xOCknO1xuICAgICAgY3R4LmZpbGxSZWN0KDAsIDAsIDMyMCwgMTgwKTtcblxuICAgICAgaWYgKHRoaXMuYWN0aXZlQnVyc3QgPiAwKSB7XG4gICAgICAgIGNvbnN0IGJhbmRzID0gNjtcbiAgICAgICAgZm9yIChsZXQgaSA9IDA7IGkgPCBiYW5kczsgaSsrKSB7XG4gICAgICAgICAgY29uc3QgYnkgPSBNYXRoLmZsb29yKHRoaXMucmFuZCgpICogMTY0KTtcbiAgICAgICAgICBjb25zdCBiaCA9IDMgKyBNYXRoLmZsb29yKHRoaXMucmFuZCgpICogMTQpO1xuICAgICAgICAgIGNvbnN0IHNoaWZ0ID0gKHRoaXMucmFuZCgpIDwgMC41ID8gLTEgOiAxKSAqICgzICsgTWF0aC5mbG9vcih0aGlzLnJhbmQoKSAqIDkpKTtcbiAgICAgICAgICBjdHguZHJhd0ltYWdlKHRoaXMuc2NyYXRjaCwgMCwgYnksIDMyMCwgYmgsIHNoaWZ0LCBieSwgMzIwLCBiaCk7XG4gICAgICAgICAgY3R4LmZpbGxTdHlsZSA9IGkgJSAyID09PSAwID8gUEFMLm1hZ2VudGEgOiBQQUwuY3lhbjtcbiAgICAgICAgICBjdHguZmlsbFJlY3QoTWF0aC5mbG9vcih0aGlzLnJhbmQoKSAqIDI2MCksIGJ5LCAxOCArIE1hdGguZmxvb3IodGhpcy5yYW5kKCkgKiAyOCksIDEpO1xuICAgICAgICB9XG4gICAgICB9XG5cbiAgICAgIGlmICh0aGlzLnN0YXRpY0ZyYW1lc0xlZnQgPiAwKSB7XG4gICAgICAgIC8vIEJyaWVmIHBpeGVsIHN0YXRpYyBzdHJpcHMgKG5ldmVyIGJsaW5kaW5nIGZ1bGwgd2hpdGUgZmxhc2gpXG4gICAgICAgIGZvciAobGV0IGkgPSAwOyBpIDwgNDU7IGkrKykge1xuICAgICAgICAgIGNvbnN0IHN4ID0gTWF0aC5mbG9vcih0aGlzLnJhbmQoKSAqIDMwOCk7XG4gICAgICAgICAgY29uc3Qgc3kgPSBNYXRoLmZsb29yKHRoaXMucmFuZCgpICogMTc2KTtcbiAgICAgICAgICBjb25zdCBzdyA9IDQgKyBNYXRoLmZsb29yKHRoaXMucmFuZCgpICogMTYpO1xuICAgICAgICAgIGN0eC5maWxsU3R5bGUgPSBpICUgMyA9PT0gMCA/IFBBTC5jeWFuIDogaSAlIDMgPT09IDEgPyBQQUwubWFnZW50YSA6IFBBTC5zdGFycztcbiAgICAgICAgICBjdHguZmlsbFJlY3Qoc3gsIHN5LCBzdywgMSk7XG4gICAgICAgIH1cbiAgICAgIH1cbiAgICB9XG4gIH1cbn1cbiIsICJjb25zdCBtZW1vcnlTdG9yZSA9IG5ldyBNYXA8c3RyaW5nLCBzdHJpbmc+KCk7XG5cbmV4cG9ydCBjb25zdCBwbGF0Zm9ybSA9IHtcbiAgYXN5bmMgZ2V0U2V0dGluZyhrZXk6IHN0cmluZyk6IFByb21pc2U8c3RyaW5nIHwgbnVsbD4ge1xuICAgIHRyeSB7XG4gICAgICBpZiAod2luZG93LnBpbGxvd2ZvcnQ/LnN0b3JhZ2U/LmdldEl0ZW0pIHtcbiAgICAgICAgY29uc3QgcmVzID0gYXdhaXQgUHJvbWlzZS5yYWNlKFtcbiAgICAgICAgICBQcm9taXNlLnJlc29sdmUod2luZG93LnBpbGxvd2ZvcnQuc3RvcmFnZS5nZXRJdGVtKGtleSkpLFxuICAgICAgICAgIG5ldyBQcm9taXNlPG51bGw+KChyZXNvbHZlKSA9PiBzZXRUaW1lb3V0KCgpID0+IHJlc29sdmUobnVsbCksIDIwMCkpLFxuICAgICAgICBdKTtcbiAgICAgICAgcmV0dXJuIHJlcztcbiAgICAgIH1cbiAgICB9IGNhdGNoIHtcbiAgICAgIC8vIEZhbGxiYWNrIGJlbG93XG4gICAgfVxuICAgIHRyeSB7XG4gICAgICByZXR1cm4gd2luZG93LmxvY2FsU3RvcmFnZS5nZXRJdGVtKGtleSk7XG4gICAgfSBjYXRjaCB7XG4gICAgICByZXR1cm4gbWVtb3J5U3RvcmUuZ2V0KGtleSkgPz8gbnVsbDtcbiAgICB9XG4gIH0sXG5cbiAgYXN5bmMgc2V0U2V0dGluZyhrZXk6IHN0cmluZywgdmFsdWU6IHN0cmluZyk6IFByb21pc2U8dm9pZD4ge1xuICAgIG1lbW9yeVN0b3JlLnNldChrZXksIHZhbHVlKTtcbiAgICB0cnkge1xuICAgICAgaWYgKHdpbmRvdy5waWxsb3dmb3J0Py5zdG9yYWdlPy5zZXRJdGVtKSB7XG4gICAgICAgIGF3YWl0IHdpbmRvdy5waWxsb3dmb3J0LnN0b3JhZ2Uuc2V0SXRlbShrZXksIHZhbHVlKTtcbiAgICAgICAgcmV0dXJuO1xuICAgICAgfVxuICAgIH0gY2F0Y2gge1xuICAgICAgLy8gRmFsbGJhY2sgYmVsb3dcbiAgICB9XG4gICAgdHJ5IHtcbiAgICAgIHdpbmRvdy5sb2NhbFN0b3JhZ2Uuc2V0SXRlbShrZXksIHZhbHVlKTtcbiAgICB9IGNhdGNoIHtcbiAgICAgIC8vIElnbm9yZWQgaW4gc2FuZGJveGVkIGlmcmFtZXNcbiAgICB9XG4gIH0sXG5cbiAgc2V0VG91Y2hDb250cm9scyhtb2RlOiAnZGlhbG9ndWUnIHwgJ3Bpbmdwb25nJyk6IHZvaWQge1xuICAgIHRyeSB7XG4gICAgICBpZiAoIXdpbmRvdy5waWxsb3dmb3J0Py5nYW1lcGFkPy5zZXRDb250cm9scykgcmV0dXJuO1xuICAgICAgaWYgKG1vZGUgPT09ICdwaW5ncG9uZycpIHtcbiAgICAgICAgd2luZG93LnBpbGxvd2ZvcnQuZ2FtZXBhZC5zZXRDb250cm9scyh7XG4gICAgICAgICAgZHBhZDogdHJ1ZSxcbiAgICAgICAgICBidXR0b25zOiBbXSxcbiAgICAgICAgfSk7XG4gICAgICB9IGVsc2Uge1xuICAgICAgICB3aW5kb3cucGlsbG93Zm9ydC5nYW1lcGFkLnNldENvbnRyb2xzKHtcbiAgICAgICAgICBkcGFkOiBmYWxzZSxcbiAgICAgICAgICBidXR0b25zOiBbXSxcbiAgICAgICAgfSk7XG4gICAgICB9XG4gICAgfSBjYXRjaCB7XG4gICAgICAvLyBTYWZlIG5vLW9wIG91dHNpZGUgaG9zdFxuICAgIH1cbiAgfSxcbn07XG4iLCAiaW1wb3J0IHsgUEFMIH0gZnJvbSAnLi4vcGFsZXR0ZSc7XG5pbXBvcnQgeyBTcHJpdGVCYW5rIH0gZnJvbSAnLi4vc3ByaXRlcyc7XG5pbXBvcnQgeyBJbnRlcnZpZXdlclBvc2UsIFlvdXNlZlBvc2UgfSBmcm9tICcuLi90eXBlcyc7XG5pbXBvcnQgeyBHbGl0Y2hFZmZlY3QgfSBmcm9tICcuLi9nbGl0Y2gnO1xuXG5pbnRlcmZhY2UgRHVzdFNwZWNrIHtcbiAgeDogbnVtYmVyO1xuICB5OiBudW1iZXI7XG4gIHZ4OiBudW1iZXI7XG4gIHZ5OiBudW1iZXI7XG4gIHBoYXNlOiBudW1iZXI7XG59XG5cbmV4cG9ydCBjbGFzcyBNZWV0aW5nUm9vbVNjZW5lIHtcbiAgcHJpdmF0ZSBkdXN0OiBEdXN0U3BlY2tbXSA9IFtdO1xuICBwcml2YXRlIHRpbWUgPSAwO1xuICBwcml2YXRlIGJnSW1hZ2U6IEhUTUxJbWFnZUVsZW1lbnQ7XG4gIHByaXZhdGUgYmdDYW52YXM6IEhUTUxDYW52YXNFbGVtZW50O1xuICBwcml2YXRlIGJnUmVhZHkgPSBmYWxzZTtcblxuICBjb25zdHJ1Y3RvcigpIHtcbiAgICAvLyBMb2FkIHRoZSB1cGxvYWRlZCBwaXhlbC1hcnQgb2ZmaWNlIGJhY2tncm91bmQgYW5kIGJha2UgY3Jpc3AgMzIweDE4MCBuZWFyZXN0LW5laWdoYm9yIGNhbnZhc1xuICAgIHRoaXMuYmdDYW52YXMgPSBkb2N1bWVudC5jcmVhdGVFbGVtZW50KCdjYW52YXMnKTtcbiAgICB0aGlzLmJnQ2FudmFzLndpZHRoID0gMzIwO1xuICAgIHRoaXMuYmdDYW52YXMuaGVpZ2h0ID0gMTgwO1xuICAgIHRoaXMuYmdJbWFnZSA9IG5ldyBJbWFnZSgpO1xuICAgIHRoaXMuYmdJbWFnZS5vbmxvYWQgPSAoKSA9PiB7XG4gICAgICBjb25zdCBiY3R4ID0gdGhpcy5iZ0NhbnZhcy5nZXRDb250ZXh0KCcyZCcpITtcbiAgICAgIGJjdHguaW1hZ2VTbW9vdGhpbmdFbmFibGVkID0gZmFsc2U7XG4gICAgICBiY3R4LmNsZWFyUmVjdCgwLCAwLCAzMjAsIDE4MCk7XG4gICAgICBiY3R4LmRyYXdJbWFnZSh0aGlzLmJnSW1hZ2UsIDAsIDAsIDMyMCwgMTgwKTtcbiAgICAgIHRoaXMuYmdSZWFkeSA9IHRydWU7XG4gICAgfTtcbiAgICB0aGlzLmJnSW1hZ2Uuc3JjID0gJ2Fzc2V0cy9vZmZpY2VfYmcucG5nJztcblxuICAgIC8vIDE0IGZsb2F0aW5nIGR1c3Qgc3BlY2tzIGluIHRoZSBkaWFnb25hbCBtaWRkYXkgc3VuIHNoYWZ0cyBmcm9tIHRoZSB3aW5kb3dcbiAgICBsZXQgcyA9IDkxODI3MztcbiAgICBjb25zdCBybmcgPSAoKSA9PiB7XG4gICAgICBzID0gKHMgKiAxNjY0NTI1ICsgMTAxMzkwNDIyMykgPj4+IDA7XG4gICAgICByZXR1cm4gcyAvIDQyOTQ5NjcyOTY7XG4gICAgfTtcbiAgICBmb3IgKGxldCBpID0gMDsgaSA8IDE0OyBpKyspIHtcbiAgICAgIHRoaXMuZHVzdC5wdXNoKHtcbiAgICAgICAgeDogOTAgKyBybmcoKSAqIDg2LFxuICAgICAgICB5OiA0NCArIHJuZygpICogNzYsXG4gICAgICAgIHZ4OiAtMS42ICsgcm5nKCkgKiAzLjIsXG4gICAgICAgIHZ5OiAtMS4wICsgcm5nKCkgKiAyLjAsXG4gICAgICAgIHBoYXNlOiBybmcoKSAqIE1hdGguUEkgKiAyLFxuICAgICAgfSk7XG4gICAgfVxuICB9XG5cbiAgcHVibGljIHVwZGF0ZShkdDogbnVtYmVyKTogdm9pZCB7XG4gICAgdGhpcy50aW1lICs9IGR0O1xuICAgIGZvciAoY29uc3QgZCBvZiB0aGlzLmR1c3QpIHtcbiAgICAgIGQueCArPSBkLnZ4ICogZHQ7XG4gICAgICBkLnkgKz0gZC52eSAqIGR0ICsgTWF0aC5zaW4odGhpcy50aW1lICogMS40ICsgZC5waGFzZSkgKiAwLjYgKiBkdDtcbiAgICAgIGlmIChkLnggPCA4OCkgZC54ID0gMTc4O1xuICAgICAgaWYgKGQueCA+IDE3OCkgZC54ID0gODg7XG4gICAgICBpZiAoZC55IDwgNDApIGQueSA9IDEyMjtcbiAgICAgIGlmIChkLnkgPiAxMjIpIGQueSA9IDQwO1xuICAgIH1cbiAgfVxuXG4gIHB1YmxpYyByZW5kZXIoXG4gICAgY3R4OiBDYW52YXNSZW5kZXJpbmdDb250ZXh0MkQsXG4gICAgc3ByaXRlczogU3ByaXRlQmFuayxcbiAgICBvcHRzOiB7XG4gICAgICB5b3VzZWZYOiBudW1iZXI7XG4gICAgICB5b3VzZWZZOiBudW1iZXI7XG4gICAgICB5b3VzZWZQb3NlOiBZb3VzZWZQb3NlO1xuICAgICAgeW91c2VmVmlzaWJsZTogYm9vbGVhbjtcbiAgICAgIHlvdXNlZlRhbGtpbmc6IGJvb2xlYW47XG4gICAgICB5b3VzZWZCbGlua2luZzogYm9vbGVhbjtcbiAgICAgIGludGVydmlld2VyWDogbnVtYmVyO1xuICAgICAgaW50ZXJ2aWV3ZXJZOiBudW1iZXI7XG4gICAgICBpbnRlcnZpZXdlclBvc2U6IEludGVydmlld2VyUG9zZTtcbiAgICAgIGludGVydmlld2VyVGFsa2luZzogYm9vbGVhbjtcbiAgICAgIGludGVydmlld2VyQmxpbmtpbmc6IGJvb2xlYW47XG4gICAgICB3YXJtZXJBY3QzOiBib29sZWFuO1xuICAgICAgZ2xpdGNoOiBHbGl0Y2hFZmZlY3Q7XG4gICAgICBsYXVuY2hPZmZzZXRZPzogbnVtYmVyO1xuICAgICAgc2hvd0NoYWlycz86IGJvb2xlYW47XG4gICAgfVxuICApOiB2b2lkIHtcbiAgICBjb25zdCB0ID0gdGhpcy50aW1lO1xuICAgIGNvbnN0IGcgPSBvcHRzLmdsaXRjaDtcbiAgICBjdHguaW1hZ2VTbW9vdGhpbmdFbmFibGVkID0gZmFsc2U7XG5cbiAgICAvLyAxLiBVcGxvYWRlZCBwaXhlbC1hcnQgY3JlYXRpdmUgb2ZmaWNlIGJhY2tncm91bmQgKGNyaXNwIDMyMHgxODAgbmVhcmVzdC1uZWlnaGJvcilcbiAgICBpZiAodGhpcy5iZ1JlYWR5KSB7XG4gICAgICBjdHguZHJhd0ltYWdlKHRoaXMuYmdDYW52YXMsIDAsIDApO1xuICAgIH0gZWxzZSB7XG4gICAgICBjdHguZmlsbFN0eWxlID0gUEFMLndhbGw7XG4gICAgICBjdHguZmlsbFJlY3QoMCwgMCwgMzIwLCAxODApO1xuICAgIH1cblxuICAgIC8vIDIuIENoYXJhY3RlcnMgKDN4IGludGVnZXIgcGl4ZWwgc2NhbGUgc28gdGhleSBzaXQgbmF0dXJhbGx5IG9uIHRoZSB0d28gb2ZmaWNlIGNoYWlycylcbiAgICBjb25zdCBjaGFyU2NhbGUgPSAzO1xuICAgIGNvbnN0IGJyZWF0aGVJbnQgPSBNYXRoLnNpbih0ICogMi40KSA+IDAuNjUgPyAxIDogMDtcbiAgICBjb25zdCBicmVhdGhlWW91ID0gTWF0aC5zaW4odCAqIDIuNCArIDEuMSkgPiAwLjY1ID8gMSA6IDA7XG4gICAgY29uc3QgY2hhaXJKaXR0ZXIgPSBnLmNoYWlyRmxpY2tlciA/IC0xIDogMDtcbiAgICBjb25zdCBsYXVuY2hZID0gb3B0cy5sYXVuY2hPZmZzZXRZID8/IDA7XG4gICAgY29uc3QgaXNMYXVuY2hpbmcgPSBsYXVuY2hZICE9PSAwO1xuXG4gICAgLy8gSW50ZXJ2aWV3ZXIgc3ByaXRlIHNlbGVjdGlvbiAobGVmdCBjaGFpcikgXHUyMDE0IGtlZXAgZmFjZSBzdGF0aWMgd2hpbGUgdGFsa2luZ1xuICAgIGxldCBpbnRTcHJpdGUgPSBzcHJpdGVzLmludGVydmlld2VyW29wdHMuaW50ZXJ2aWV3ZXJQb3NlXTtcbiAgICBpZiAob3B0cy5pbnRlcnZpZXdlclBvc2UgPT09ICdzZWF0ZWRfd2FpdGluZycpIHtcbiAgICAgIGludFNwcml0ZSA9IE1hdGguZmxvb3IodCAqIDMuNSkgJSAyID09PSAwXG4gICAgICAgID8gc3ByaXRlcy5pbnRlcnZpZXdlci5zZWF0ZWRfd2FpdGluZ1xuICAgICAgICA6IHNwcml0ZXMuaW50ZXJ2aWV3ZXJXYWl0aW5nQjtcbiAgICB9XG4gICAgY29uc3QgaW50WSA9IE1hdGgucm91bmQob3B0cy5pbnRlcnZpZXdlclkgKyAoaXNMYXVuY2hpbmcgPyBsYXVuY2hZIDogYnJlYXRoZUludCkpO1xuICAgIGN0eC5kcmF3SW1hZ2UoXG4gICAgICBpbnRTcHJpdGUsXG4gICAgICAwLFxuICAgICAgMCxcbiAgICAgIGludFNwcml0ZS53aWR0aCxcbiAgICAgIGludFNwcml0ZS5oZWlnaHQsXG4gICAgICBNYXRoLnJvdW5kKG9wdHMuaW50ZXJ2aWV3ZXJYKSxcbiAgICAgIGludFksXG4gICAgICBpbnRTcHJpdGUud2lkdGggKiBjaGFyU2NhbGUsXG4gICAgICBpbnRTcHJpdGUuaGVpZ2h0ICogY2hhclNjYWxlXG4gICAgKTtcblxuICAgIC8vIFlvdXNlZiBzcHJpdGUgc2VsZWN0aW9uIChyaWdodCBjaGFpciAvIHdhbGtpbmcgaW4pIFx1MjAxNCBrZWVwIGZhY2Ugc3RhdGljIHdoaWxlIHRhbGtpbmdcbiAgICBpZiAob3B0cy55b3VzZWZWaXNpYmxlKSB7XG4gICAgICBjb25zdCB5b3VTcHJpdGUgPSBzcHJpdGVzLnlvdXNlZltvcHRzLnlvdXNlZlBvc2VdO1xuICAgICAgY29uc3QgaXNTdGFuZGluZ09yTW92aW5nID0gb3B0cy55b3VzZWZQb3NlID09PSAnd2FsazEnIHx8IG9wdHMueW91c2VmUG9zZSA9PT0gJ3dhbGsyJyB8fCBvcHRzLnlvdXNlZlBvc2UgPT09ICdzdGFuZGluZyc7XG4gICAgICBjb25zdCB3YWxrQm9iID0gb3B0cy55b3VzZWZQb3NlID09PSAnd2FsazEnIHx8IG9wdHMueW91c2VmUG9zZSA9PT0gJ3dhbGsyJyA/IC0xIDogMDtcbiAgICAgIGNvbnN0IHlvdVkgPSBNYXRoLnJvdW5kKFxuICAgICAgICBvcHRzLnlvdXNlZlkgKyAoaXNMYXVuY2hpbmcgPyBsYXVuY2hZIDogaXNTdGFuZGluZ09yTW92aW5nID8gd2Fsa0JvYiA6IGJyZWF0aGVZb3UgKyBjaGFpckppdHRlcilcbiAgICAgICk7XG4gICAgICBjdHguZHJhd0ltYWdlKFxuICAgICAgICB5b3VTcHJpdGUsXG4gICAgICAgIDAsXG4gICAgICAgIDAsXG4gICAgICAgIHlvdVNwcml0ZS53aWR0aCxcbiAgICAgICAgeW91U3ByaXRlLmhlaWdodCxcbiAgICAgICAgTWF0aC5yb3VuZChvcHRzLnlvdXNlZlgpLFxuICAgICAgICB5b3VZLFxuICAgICAgICB5b3VTcHJpdGUud2lkdGggKiBjaGFyU2NhbGUsXG4gICAgICAgIHlvdVNwcml0ZS5oZWlnaHQgKiBjaGFyU2NhbGVcbiAgICAgICk7XG4gICAgfVxuXG4gICAgLy8gMy4gRGVzayBmb3JlZ3JvdW5kIG92ZXJsYXkgc28gc2VhdGVkIGNoYXJhY3RlcnMnIGtuZWVzL2xlZ3MgdHVjayBuYXR1cmFsbHkgYmVoaW5kIHRoZSBkZXNrIGVkZ2VcbiAgICBpZiAodGhpcy5iZ1JlYWR5KSB7XG4gICAgICBjdHguc2F2ZSgpO1xuICAgICAgY3R4LmJlZ2luUGF0aCgpO1xuICAgICAgLy8gRGVzayB0YWJsZXRvcCB0cmFwZXpvaWQgKyBmcm9udCBmYXNjaWFcbiAgICAgIGN0eC5tb3ZlVG8oODgsIDEyMSk7XG4gICAgICBjdHgubGluZVRvKDIyOCwgMTIxKTtcbiAgICAgIGN0eC5saW5lVG8oMjQwLCAxMjkpO1xuICAgICAgY3R4LmxpbmVUbygyNDAsIDEzNik7XG4gICAgICBjdHgubGluZVRvKDc2LCAxMzYpO1xuICAgICAgY3R4LmxpbmVUbyg3NiwgMTI5KTtcbiAgICAgIGN0eC5jbG9zZVBhdGgoKTtcbiAgICAgIC8vIEZyb250IGRlc2sgbGVncyAobGVmdCAmIHJpZ2h0KVxuICAgICAgY3R4LnJlY3QoODcsIDEzNiwgNiwgMjYpO1xuICAgICAgY3R4LnJlY3QoMjI1LCAxMzYsIDYsIDI2KTtcbiAgICAgIGN0eC5jbGlwKCk7XG4gICAgICBjdHguZHJhd0ltYWdlKHRoaXMuYmdDYW52YXMsIDAsIDApO1xuICAgICAgY3R4LnJlc3RvcmUoKTtcbiAgICB9XG5cbiAgICAvLyA0LiBGbG9hdGluZyAxcHggZHVzdCBzcGVja3MgaW5zaWRlIHRoZSB3aW5kb3cncyB3YXJtIG1pZGRheSBzdW4gc2hhZnRzXG4gICAgaWYgKCFnLmxpZ2h0RmxpY2tlcikge1xuICAgICAgY3R4LmZpbGxTdHlsZSA9IFBBTC50ZXh0Q3JlYW07XG4gICAgICBmb3IgKGNvbnN0IGQgb2YgdGhpcy5kdXN0KSB7XG4gICAgICAgIGlmIChNYXRoLnNpbih0ICogMiArIGQucGhhc2UpID4gLTAuMykge1xuICAgICAgICAgIGN0eC5maWxsUmVjdChNYXRoLnJvdW5kKGQueCksIE1hdGgucm91bmQoZC55KSwgMSwgMSk7XG4gICAgICAgIH1cbiAgICAgIH1cbiAgICB9IGVsc2Uge1xuICAgICAgLy8gU3VidGxlIGJyaWVmIGRpbSBkdXJpbmcgZ2xpdGNoIGxpZ2h0IGZsaWNrZXJcbiAgICAgIGN0eC5maWxsU3R5bGUgPSAncmdiYSgyMCwgMTgsIDMxLCAwLjE0KSc7XG4gICAgICBjdHguZmlsbFJlY3QoMCwgMCwgMzIwLCAxODApO1xuICAgIH1cblxuICAgIC8vIEFjdCAzIHN1YnRsZSBleHRyYSB3YXJtdGhcbiAgICBpZiAob3B0cy53YXJtZXJBY3QzKSB7XG4gICAgICBjdHguZmlsbFN0eWxlID0gJ3JnYmEoMjU1LCAyMzMsIDE2NiwgMC4wOCknO1xuICAgICAgY3R4LmZpbGxSZWN0KDAsIDAsIDMyMCwgMTgwKTtcbiAgICB9XG4gIH1cbn1cbiIsICJpbXBvcnQgeyBQQUwgfSBmcm9tICcuLi9wYWxldHRlJztcbmltcG9ydCB7IFNwcml0ZUJhbmsgfSBmcm9tICcuLi9zcHJpdGVzJztcblxuaW50ZXJmYWNlIER1c3RQdWZmIHtcbiAgeDogbnVtYmVyO1xuICB5OiBudW1iZXI7XG4gIHZ4OiBudW1iZXI7XG4gIHZ5OiBudW1iZXI7XG4gIGxpZmU6IG51bWJlcjtcbn1cblxuZXhwb3J0IGNsYXNzIE1vb25QaW5nUG9uZ1NjZW5lIHtcbiAgcHJpdmF0ZSBkdXN0UHVmZnM6IER1c3RQdWZmW10gPSBbXTtcbiAgcHJpdmF0ZSB0aW1lID0gMDtcblxuICAvLyBVcGxvYWRlZCBwaXhlbC1hcnQgbW9vbiBiYWNrZ3JvdW5kIChjcmlzcCAzMjB4MTgwIG5lYXJlc3QtbmVpZ2hib3IpXG4gIHByaXZhdGUgYmdJbWFnZTogSFRNTEltYWdlRWxlbWVudDtcbiAgcHJpdmF0ZSBiZ0NhbnZhczogSFRNTENhbnZhc0VsZW1lbnQ7XG4gIHByaXZhdGUgYmdSZWFkeSA9IGZhbHNlO1xuXG4gIC8vIFRhYmxlIGdlb21ldHJ5IGFsaWduZWQgdG8gYXNzZXRzL21vb25fYmcucG5nICgzMjB4MTgwKVxuICBwdWJsaWMgcmVhZG9ubHkgdGFibGVMZWZ0ID0gODY7XG4gIHB1YmxpYyByZWFkb25seSB0YWJsZVJpZ2h0ID0gMjM0O1xuICBwdWJsaWMgcmVhZG9ubHkgdGFibGVZID0gMTEyO1xuICBwdWJsaWMgcmVhZG9ubHkgbmV0WCA9IDE2MDtcbiAgcHVibGljIHJlYWRvbmx5IG5ldFRvcFkgPSAxMDE7XG5cbiAgLy8gQ2hhcmFjdGVyIHNjYWxlICYgZ3JvdW5kIHBvc2l0aW9ucyAoM3ggaW50ZWdlciBzY2FsZSBtYXRjaGluZyBvZmZpY2Ugc2NlbmUpXG4gIHByaXZhdGUgcmVhZG9ubHkgY2hhclNjYWxlID0gMztcbiAgcHJpdmF0ZSByZWFkb25seSBwbGF5ZXJCYXNlWCA9IDQzO1xuICBwcml2YXRlIHJlYWRvbmx5IHBsYXllckJhc2VZID0gOTQ7XG4gIHByaXZhdGUgcmVhZG9ubHkgeW91c2VmQmFzZVggPSAyMzY7XG4gIHByaXZhdGUgcmVhZG9ubHkgeW91c2VmQmFzZVkgPSA5MTtcbiAgcHJpdmF0ZSByZWFkb25seSBwYWRkbGVPZmZzZXRZID0gMzA7XG4gIHByaXZhdGUgcmVhZG9ubHkgZ3JvdW5kU2hhZG93WSA9IDE0NztcblxuICAvLyBMb3ctZ3Jhdml0eSBsdW5hciBqdW1wIHBoeXNpY3MgZm9yIGNoYXJhY3RlcnMgKG5lZ2F0aXZlIG9mZnNldCA9IHVwIGluIHRoZSBhaXIpXG4gIHByaXZhdGUgcmVhZG9ubHkgY2hhckdyYXZpdHkgPSAxMzg7XG4gIHByaXZhdGUgcmVhZG9ubHkgbWF4SnVtcEhlaWdodCA9IDU2O1xuXG4gIC8vIFBsYXllciAoSW50ZXJ2aWV3ZXIsIGxlZnQgc2lkZSlcbiAgcHVibGljIHBsYXllckp1bXBPZmZzZXQgPSAwO1xuICBwcml2YXRlIHBsYXllckp1bXBWeSA9IDA7XG4gIHB1YmxpYyBwbGF5ZXJQYWRkbGVZID0gMTI0O1xuICBwcml2YXRlIHBsYXllclN3aW5nVGltZXIgPSAwO1xuICBwcml2YXRlIHByZXZVcEhlbGQgPSBmYWxzZTtcblxuICAvLyBZb3VzZWYgKEFJLCByaWdodCBzaWRlKVxuICBwdWJsaWMgeW91c2VmSnVtcE9mZnNldCA9IDA7XG4gIHByaXZhdGUgeW91c2VmSnVtcFZ5ID0gMDtcbiAgcHVibGljIHlvdXNlZlBhZGRsZVkgPSAxMjE7XG4gIHByaXZhdGUgeW91c2VmU3dpbmdUaW1lciA9IDA7XG5cbiAgLy8gQmFsbCBzdGF0ZSAobG93LWdyYXZpdHkgc2xvdyBoaWdoIGFyY3MpXG4gIHB1YmxpYyBiYWxsWCA9IDEyODtcbiAgcHVibGljIGJhbGxZID0gODY7XG4gIHB1YmxpYyBiYWxsVnggPSA2ODtcbiAgcHVibGljIGJhbGxWeSA9IC00MjtcbiAgcHJpdmF0ZSByZWFkb25seSBncmF2aXR5ID0gNTY7IC8vIEZsb2F0eSBsdW5hciBsb3ctZ3Jhdml0eSFcbiAgcHJpdmF0ZSByYWxseUNvdW50ID0gMDtcblxuICAvLyBTY3JpcHRlZCBtb21lbnRzXG4gIHB1YmxpYyBpc1BhdXNlZEZpdmVZZWFyID0gZmFsc2U7XG4gIHB1YmxpYyBoaXRTdGF0ZTogJ25vbmUnIHwgJ2hvbWluZycgfCAnc25hcCcgfCAnZmxhdCcgPSAnbm9uZSc7XG4gIHB1YmxpYyBoaXRUaW1lciA9IDA7XG5cbiAgcHJpdmF0ZSBvbkJvdW5jZT86ICgpID0+IHZvaWQ7XG4gIHByaXZhdGUgb25Db21pY0hpdD86ICgpID0+IHZvaWQ7XG5cbiAgY29uc3RydWN0b3IoKSB7XG4gICAgdGhpcy5iZ0NhbnZhcyA9IGRvY3VtZW50LmNyZWF0ZUVsZW1lbnQoJ2NhbnZhcycpO1xuICAgIHRoaXMuYmdDYW52YXMud2lkdGggPSAzMjA7XG4gICAgdGhpcy5iZ0NhbnZhcy5oZWlnaHQgPSAxODA7XG4gICAgdGhpcy5iZ0ltYWdlID0gbmV3IEltYWdlKCk7XG4gICAgdGhpcy5iZ0ltYWdlLm9ubG9hZCA9ICgpID0+IHtcbiAgICAgIGNvbnN0IGJjdHggPSB0aGlzLmJnQ2FudmFzLmdldENvbnRleHQoJzJkJykhO1xuICAgICAgYmN0eC5pbWFnZVNtb290aGluZ0VuYWJsZWQgPSBmYWxzZTtcbiAgICAgIGJjdHguY2xlYXJSZWN0KDAsIDAsIDMyMCwgMTgwKTtcbiAgICAgIGJjdHguZHJhd0ltYWdlKHRoaXMuYmdJbWFnZSwgMCwgMCwgMzIwLCAxODApO1xuICAgICAgdGhpcy5iZ1JlYWR5ID0gdHJ1ZTtcbiAgICB9O1xuICAgIHRoaXMuYmdJbWFnZS5zcmMgPSAnYXNzZXRzL21vb25fYmcucG5nJztcbiAgfVxuXG4gIHB1YmxpYyByZXNldChvbkJvdW5jZTogKCkgPT4gdm9pZCwgb25Db21pY0hpdDogKCkgPT4gdm9pZCk6IHZvaWQge1xuICAgIHRoaXMudGltZSA9IDA7XG4gICAgdGhpcy5kdXN0UHVmZnMgPSBbXTtcbiAgICB0aGlzLnBsYXllckp1bXBPZmZzZXQgPSAwO1xuICAgIHRoaXMucGxheWVySnVtcFZ5ID0gMDtcbiAgICB0aGlzLnlvdXNlZkp1bXBPZmZzZXQgPSAwO1xuICAgIHRoaXMueW91c2VmSnVtcFZ5ID0gMDtcbiAgICB0aGlzLnBsYXllclBhZGRsZVkgPSB0aGlzLnBsYXllckJhc2VZICsgdGhpcy5wYWRkbGVPZmZzZXRZO1xuICAgIHRoaXMueW91c2VmUGFkZGxlWSA9IHRoaXMueW91c2VmQmFzZVkgKyB0aGlzLnBhZGRsZU9mZnNldFk7XG4gICAgdGhpcy5wbGF5ZXJTd2luZ1RpbWVyID0gMDtcbiAgICB0aGlzLnlvdXNlZlN3aW5nVGltZXIgPSAwO1xuICAgIHRoaXMucHJldlVwSGVsZCA9IGZhbHNlO1xuICAgIHRoaXMucmFsbHlDb3VudCA9IDA7XG4gICAgdGhpcy5pc1BhdXNlZEZpdmVZZWFyID0gZmFsc2U7XG4gICAgdGhpcy5oaXRTdGF0ZSA9ICdub25lJztcbiAgICB0aGlzLmhpdFRpbWVyID0gMDtcbiAgICB0aGlzLm9uQm91bmNlID0gb25Cb3VuY2U7XG4gICAgdGhpcy5vbkNvbWljSGl0ID0gb25Db21pY0hpdDtcbiAgICB0aGlzLnNlcnZlRnJvbUxlZnQoKTtcbiAgfVxuXG4gIHByaXZhdGUgc2VydmVGcm9tTGVmdCgpOiB2b2lkIHtcbiAgICB0aGlzLmJhbGxYID0gdGhpcy50YWJsZUxlZnQgKyAxMDtcbiAgICB0aGlzLmJhbGxZID0gOTg7XG4gICAgdGhpcy5iYWxsVnggPSA2ODtcbiAgICB0aGlzLmJhbGxWeSA9IC00NDtcbiAgfVxuXG4gIC8qKiBUcmlnZ2VyIGEgbG93LWdyYXZpdHkganVtcCBmb3IgdGhlIHBsYXllciAoZnJvbSBjbGljay90YXAva2V5KS4gKi9cbiAgcHVibGljIHJlcXVlc3RQbGF5ZXJKdW1wKHRhcmdldFk/OiBudW1iZXIpOiB2b2lkIHtcbiAgICBpZiAodGhpcy5pc1BhdXNlZEZpdmVZZWFyIHx8ICh0aGlzLmhpdFN0YXRlICE9PSAnbm9uZScgJiYgdGhpcy5oaXRTdGF0ZSAhPT0gJ2hvbWluZycpKSByZXR1cm47XG4gICAgaWYgKHRoaXMucGxheWVySnVtcE9mZnNldCA+PSAtMikge1xuICAgICAgbGV0IGltcHVsc2UgPSAxMTI7XG4gICAgICBpZiAodGFyZ2V0WSAhPT0gdW5kZWZpbmVkKSB7XG4gICAgICAgIGNvbnN0IGRlc2lyZWRIZWlnaHQgPSBNYXRoLm1heCgxOCwgTWF0aC5taW4odGhpcy5tYXhKdW1wSGVpZ2h0LCB0aGlzLnBsYXllckJhc2VZICsgdGhpcy5wYWRkbGVPZmZzZXRZIC0gdGFyZ2V0WSkpO1xuICAgICAgICBpbXB1bHNlID0gTWF0aC5tYXgoODIsIE1hdGgubWluKDEyNCwgTWF0aC5zcXJ0KDIgKiB0aGlzLmNoYXJHcmF2aXR5ICogZGVzaXJlZEhlaWdodCkpKTtcbiAgICAgIH1cbiAgICAgIHRoaXMucGxheWVySnVtcFZ5ID0gLWltcHVsc2U7XG4gICAgICB0aGlzLnNwYXduRHVzdFB1ZmYodGhpcy5wbGF5ZXJCYXNlWCArIDIwLCB0aGlzLmdyb3VuZFNoYWRvd1kpO1xuICAgIH1cbiAgfVxuXG4gIHB1YmxpYyB0cmlnZ2VyQ29taWNIaXQoKTogdm9pZCB7XG4gICAgaWYgKHRoaXMuaGl0U3RhdGUgIT09ICdub25lJykgcmV0dXJuO1xuICAgIHRoaXMuaGl0U3RhdGUgPSAnaG9taW5nJztcbiAgICB0aGlzLmhpdFRpbWVyID0gMDtcbiAgICAvLyBMYXVuY2ggYmFsbCBkaXJlY3RseSB0b3dhcmQgWW91c2VmJ3MgZmFjZSByZWdhcmRsZXNzIG9mIHBsYXllciBpbnB1dFxuICAgIHRoaXMuYmFsbFggPSBNYXRoLm1pbih0aGlzLmJhbGxYLCAxNzUpO1xuICAgIHRoaXMuYmFsbFkgPSBNYXRoLm1pbih0aGlzLmJhbGxZLCA5NCk7XG4gICAgY29uc3QgdGFyZ2V0WCA9IHRoaXMueW91c2VmQmFzZVggKyAxMjtcbiAgICBjb25zdCB0YXJnZXRZID0gdGhpcy55b3VzZWZCYXNlWSArIDE4ICsgdGhpcy55b3VzZWZKdW1wT2Zmc2V0ICogMC40O1xuICAgIGNvbnN0IGZsaWdodCA9IDAuNjI7XG4gICAgdGhpcy5iYWxsVnggPSAodGFyZ2V0WCAtIHRoaXMuYmFsbFgpIC8gZmxpZ2h0O1xuICAgIHRoaXMuYmFsbFZ5ID0gKHRhcmdldFkgLSB0aGlzLmJhbGxZIC0gMC41ICogdGhpcy5ncmF2aXR5ICogZmxpZ2h0ICogZmxpZ2h0KSAvIGZsaWdodDtcbiAgfVxuXG4gIHByaXZhdGUgc3Bhd25EdXN0UHVmZih4OiBudW1iZXIsIHk6IG51bWJlcik6IHZvaWQge1xuICAgIGZvciAobGV0IGkgPSAwOyBpIDwgNTsgaSsrKSB7XG4gICAgICBjb25zdCBhID0gLU1hdGguUEkgKyAoaSAvIDQpICogTWF0aC5QSTtcbiAgICAgIHRoaXMuZHVzdFB1ZmZzLnB1c2goe1xuICAgICAgICB4LFxuICAgICAgICB5LFxuICAgICAgICB2eDogTWF0aC5jb3MoYSkgKiAoMTAgKyAoaSAlIDIpICogOCksXG4gICAgICAgIHZ5OiBNYXRoLnNpbihhKSAqIDEwIC0gNixcbiAgICAgICAgbGlmZTogMC40NSxcbiAgICAgIH0pO1xuICAgIH1cbiAgfVxuXG4gIC8qKiBQcmVkaWN0IGJhbGwgWSB3aGVuIGl0IHJlYWNoZXMgYSB0YXJnZXQgWCwgYWNjb3VudGluZyBmb3Igb25lIHRhYmxlIGJvdW5jZS4gKi9cbiAgcHJpdmF0ZSBwcmVkaWN0QmFsbFlBdFgodGFyZ2V0WDogbnVtYmVyKTogeyB5OiBudW1iZXI7IHRpbWU6IG51bWJlciB9IHwgbnVsbCB7XG4gICAgaWYgKE1hdGguYWJzKHRoaXMuYmFsbFZ4KSA8IDEpIHJldHVybiBudWxsO1xuICAgIGNvbnN0IHRUb3RhbCA9ICh0YXJnZXRYIC0gdGhpcy5iYWxsWCkgLyB0aGlzLmJhbGxWeDtcbiAgICBpZiAodFRvdGFsIDw9IDAgfHwgdFRvdGFsID4gMi40KSByZXR1cm4gbnVsbDtcblxuICAgIGxldCB4ID0gdGhpcy5iYWxsWDtcbiAgICBsZXQgeSA9IHRoaXMuYmFsbFk7XG4gICAgY29uc3QgdnggPSB0aGlzLmJhbGxWeDtcbiAgICBsZXQgdnkgPSB0aGlzLmJhbGxWeTtcbiAgICBjb25zdCBzdGVwID0gMC4wNDtcbiAgICBsZXQgdCA9IDA7XG4gICAgd2hpbGUgKHQgPCB0VG90YWwpIHtcbiAgICAgIGNvbnN0IGR0ID0gTWF0aC5taW4oc3RlcCwgdFRvdGFsIC0gdCk7XG4gICAgICB4ICs9IHZ4ICogZHQ7XG4gICAgICB5ICs9IHZ5ICogZHQ7XG4gICAgICB2eSArPSB0aGlzLmdyYXZpdHkgKiBkdDtcbiAgICAgIGlmICh2eSA+IDAgJiYgeSA+PSB0aGlzLnRhYmxlWSAtIDIgJiYgeCA+PSB0aGlzLnRhYmxlTGVmdCAmJiB4IDw9IHRoaXMudGFibGVSaWdodCkge1xuICAgICAgICB5ID0gdGhpcy50YWJsZVkgLSAyO1xuICAgICAgICB2eSA9IC1NYXRoLm1heCg0NCwgTWF0aC5taW4oNjIsIE1hdGguYWJzKHZ5KSAqIDAuOTIgKyAxMikpO1xuICAgICAgfVxuICAgICAgdCArPSBkdDtcbiAgICB9XG4gICAgcmV0dXJuIHsgeSwgdGltZTogdFRvdGFsIH07XG4gIH1cblxuICBwdWJsaWMgdXBkYXRlKFxuICAgIGR0OiBudW1iZXIsXG4gICAgaW5wdXQ6IHsgdXA6IGJvb2xlYW47IGRvd246IGJvb2xlYW47IHBvaW50ZXJBY3RpdmU6IGJvb2xlYW47IHBvaW50ZXJZOiBudW1iZXIgfVxuICApOiB2b2lkIHtcbiAgICB0aGlzLnRpbWUgKz0gZHQ7XG5cbiAgICAvLyBEdXJpbmcgdGhlIHNjcmlwdGVkIDUteWVhciBmcmVlemU6IGJhbGwgYW5kIGNoYXJhY3RlcnMgZnJlZXplIGluIG1pZC1haXIgYW5kIHBsYXllciBjb250cm9scyBsb2NrIVxuICAgIGlmICh0aGlzLmlzUGF1c2VkRml2ZVllYXIpIHtcbiAgICAgIHJldHVybjtcbiAgICB9XG5cbiAgICAvLyBVcGRhdGUgZHVzdCBwdWZmc1xuICAgIGZvciAobGV0IGkgPSB0aGlzLmR1c3RQdWZmcy5sZW5ndGggLSAxOyBpID49IDA7IGktLSkge1xuICAgICAgY29uc3QgcCA9IHRoaXMuZHVzdFB1ZmZzW2ldO1xuICAgICAgcC54ICs9IHAudnggKiBkdDtcbiAgICAgIHAueSArPSBwLnZ5ICogZHQ7XG4gICAgICBwLnZ5ICs9IDE4ICogZHQ7XG4gICAgICBwLmxpZmUgLT0gZHQ7XG4gICAgICBpZiAocC5saWZlIDw9IDApIHRoaXMuZHVzdFB1ZmZzLnNwbGljZShpLCAxKTtcbiAgICB9XG5cbiAgICBpZiAodGhpcy5wbGF5ZXJTd2luZ1RpbWVyID4gMCkgdGhpcy5wbGF5ZXJTd2luZ1RpbWVyIC09IGR0O1xuICAgIGlmICh0aGlzLnlvdXNlZlN3aW5nVGltZXIgPiAwKSB0aGlzLnlvdXNlZlN3aW5nVGltZXIgLT0gZHQ7XG5cbiAgICAvLyBQbGF5ZXIgbG93LWdyYXZpdHkganVtcCBjb250cm9sIChrZXlib2FyZCBXL1VwL1NwYWNlIEFORCBtb3VzZS90b3VjaCBwb2ludGVyIFkpXG4gICAgaWYgKHRoaXMuaGl0U3RhdGUgPT09ICdub25lJyB8fCB0aGlzLmhpdFN0YXRlID09PSAnaG9taW5nJykge1xuICAgICAgY29uc3Qgb25Hcm91bmQgPSB0aGlzLnBsYXllckp1bXBPZmZzZXQgPj0gLTAuNTtcblxuICAgICAgLy8gS2V5Ym9hcmQgLyBHYW1lcGFkIGp1bXBcbiAgICAgIGlmIChpbnB1dC51cCAmJiAhdGhpcy5wcmV2VXBIZWxkICYmIG9uR3JvdW5kKSB7XG4gICAgICAgIHRoaXMucGxheWVySnVtcFZ5ID0gLTExNDtcbiAgICAgICAgdGhpcy5zcGF3bkR1c3RQdWZmKHRoaXMucGxheWVyQmFzZVggKyAyMCwgdGhpcy5ncm91bmRTaGFkb3dZKTtcbiAgICAgIH0gZWxzZSBpZiAoaW5wdXQudXAgJiYgb25Hcm91bmQpIHtcbiAgICAgICAgdGhpcy5wbGF5ZXJKdW1wVnkgPSAtMTEyO1xuICAgICAgICB0aGlzLnNwYXduRHVzdFB1ZmYodGhpcy5wbGF5ZXJCYXNlWCArIDIwLCB0aGlzLmdyb3VuZFNoYWRvd1kpO1xuICAgICAgfVxuXG4gICAgICAvLyBQb2ludGVyIGFpbWluZyBoaWdoIGFib3ZlIHRoZSB0YWJsZSB0cmlnZ2VycyBhIHNtb290aCBsdW5hciBqdW1wIHRvIHRoYXQgaGVpZ2h0XG4gICAgICBpZiAoaW5wdXQucG9pbnRlckFjdGl2ZSAmJiAhaW5wdXQudXAgJiYgIWlucHV0LmRvd24pIHtcbiAgICAgICAgaWYgKG9uR3JvdW5kICYmIGlucHV0LnBvaW50ZXJZIDwgMTA0KSB7XG4gICAgICAgICAgdGhpcy5yZXF1ZXN0UGxheWVySnVtcChpbnB1dC5wb2ludGVyWSk7XG4gICAgICAgIH1cbiAgICAgIH1cblxuICAgICAgdGhpcy5wcmV2VXBIZWxkID0gaW5wdXQudXA7XG5cbiAgICAgIC8vIEludGVncmF0ZSBwbGF5ZXIgdmVydGljYWwgbHVuYXIgcGh5c2ljc1xuICAgICAgaWYgKHRoaXMucGxheWVySnVtcE9mZnNldCA8IDAgfHwgdGhpcy5wbGF5ZXJKdW1wVnkgPCAwKSB7XG4gICAgICAgIGxldCBncmF2ID0gdGhpcy5jaGFyR3Jhdml0eTtcbiAgICAgICAgaWYgKChpbnB1dC51cCB8fCAoaW5wdXQucG9pbnRlckFjdGl2ZSAmJiBpbnB1dC5wb2ludGVyWSA8IDkyKSkgJiYgdGhpcy5wbGF5ZXJKdW1wVnkgPCAxNikge1xuICAgICAgICAgIGdyYXYgKj0gMC43ODtcbiAgICAgICAgfVxuICAgICAgICBpZiAoaW5wdXQuZG93bikge1xuICAgICAgICAgIHRoaXMucGxheWVySnVtcFZ5ICs9IDE5MCAqIGR0O1xuICAgICAgICB9XG4gICAgICAgIHRoaXMucGxheWVySnVtcFZ5ICs9IGdyYXYgKiBkdDtcbiAgICAgICAgdGhpcy5wbGF5ZXJKdW1wT2Zmc2V0ICs9IHRoaXMucGxheWVySnVtcFZ5ICogZHQ7XG5cbiAgICAgICAgaWYgKHRoaXMucGxheWVySnVtcE9mZnNldCA8IC10aGlzLm1heEp1bXBIZWlnaHQpIHtcbiAgICAgICAgICB0aGlzLnBsYXllckp1bXBPZmZzZXQgPSAtdGhpcy5tYXhKdW1wSGVpZ2h0O1xuICAgICAgICAgIGlmICh0aGlzLnBsYXllckp1bXBWeSA8IDApIHRoaXMucGxheWVySnVtcFZ5ID0gMDtcbiAgICAgICAgfVxuICAgICAgICBpZiAodGhpcy5wbGF5ZXJKdW1wT2Zmc2V0ID49IDApIHtcbiAgICAgICAgICBpZiAodGhpcy5wbGF5ZXJKdW1wVnkgPiAzMCkge1xuICAgICAgICAgICAgdGhpcy5zcGF3bkR1c3RQdWZmKHRoaXMucGxheWVyQmFzZVggKyAyMCwgdGhpcy5ncm91bmRTaGFkb3dZKTtcbiAgICAgICAgICB9XG4gICAgICAgICAgdGhpcy5wbGF5ZXJKdW1wT2Zmc2V0ID0gMDtcbiAgICAgICAgICB0aGlzLnBsYXllckp1bXBWeSA9IDA7XG4gICAgICAgIH1cbiAgICAgIH1cbiAgICB9XG5cbiAgICAvLyBZb3VzZWYgdmVydGljYWwgbHVuYXIgcGh5c2ljcyAoc2V0dGxlcyBnZW50bHkgdG8gZ3JvdW5kIGR1cmluZyBjb21pYyBoaXQpXG4gICAgaWYgKHRoaXMueW91c2VmSnVtcE9mZnNldCA8IDAgfHwgdGhpcy55b3VzZWZKdW1wVnkgPCAwKSB7XG4gICAgICB0aGlzLnlvdXNlZkp1bXBWeSArPSB0aGlzLmNoYXJHcmF2aXR5ICogZHQ7XG4gICAgICB0aGlzLnlvdXNlZkp1bXBPZmZzZXQgKz0gdGhpcy55b3VzZWZKdW1wVnkgKiBkdDtcbiAgICAgIGlmICh0aGlzLnlvdXNlZkp1bXBPZmZzZXQgPCAtdGhpcy5tYXhKdW1wSGVpZ2h0KSB7XG4gICAgICAgIHRoaXMueW91c2VmSnVtcE9mZnNldCA9IC10aGlzLm1heEp1bXBIZWlnaHQ7XG4gICAgICAgIGlmICh0aGlzLnlvdXNlZkp1bXBWeSA8IDApIHRoaXMueW91c2VmSnVtcFZ5ID0gMDtcbiAgICAgIH1cbiAgICAgIGlmICh0aGlzLnlvdXNlZkp1bXBPZmZzZXQgPj0gMCkge1xuICAgICAgICBpZiAodGhpcy55b3VzZWZKdW1wVnkgPiAzMCkge1xuICAgICAgICAgIHRoaXMuc3Bhd25EdXN0UHVmZih0aGlzLnlvdXNlZkJhc2VYICsgMTksIHRoaXMuZ3JvdW5kU2hhZG93WSk7XG4gICAgICAgIH1cbiAgICAgICAgdGhpcy55b3VzZWZKdW1wT2Zmc2V0ID0gMDtcbiAgICAgICAgdGhpcy55b3VzZWZKdW1wVnkgPSAwO1xuICAgICAgfVxuICAgIH1cblxuICAgIC8vIEtlZXAgbGl2ZSBwYWRkbGUgWSBzeW5jZWQgdG8gZWFjaCBjaGFyYWN0ZXIncyBhY3R1YWwgaGVsZCBwYWRkbGUgKGF0IDN4IHNwcml0ZSBzY2FsZSlcbiAgICBjb25zdCBwUGFkZGxlWCA9IHRoaXMucGxheWVyQmFzZVggKyAzODtcbiAgICB0aGlzLnBsYXllclBhZGRsZVkgPSB0aGlzLnBsYXllckJhc2VZICsgdGhpcy5wYWRkbGVPZmZzZXRZICsgdGhpcy5wbGF5ZXJKdW1wT2Zmc2V0O1xuICAgIGNvbnN0IHlQYWRkbGVYID0gdGhpcy55b3VzZWZCYXNlWCArIDQ7XG4gICAgdGhpcy55b3VzZWZQYWRkbGVZID0gdGhpcy55b3VzZWZCYXNlWSArIHRoaXMucGFkZGxlT2Zmc2V0WSArIHRoaXMueW91c2VmSnVtcE9mZnNldDtcblxuICAgIC8vIENvbWljIGhpdCByZXNvbHV0aW9uIHN0YXRlc1xuICAgIGlmICh0aGlzLmhpdFN0YXRlID09PSAnc25hcCcpIHtcbiAgICAgIHRoaXMuaGl0VGltZXIgKz0gZHQ7XG4gICAgICB0aGlzLmJhbGxYIC09IDQ4ICogZHQ7XG4gICAgICB0aGlzLmJhbGxZICs9IDIyICogZHQ7XG4gICAgICBpZiAodGhpcy5oaXRUaW1lciA+PSAwLjM2KSB7XG4gICAgICAgIHRoaXMuaGl0U3RhdGUgPSAnZmxhdCc7XG4gICAgICAgIHRoaXMuaGl0VGltZXIgPSAwO1xuICAgICAgfVxuICAgICAgcmV0dXJuO1xuICAgIH1cblxuICAgIGlmICh0aGlzLmhpdFN0YXRlID09PSAnZmxhdCcpIHtcbiAgICAgIHRoaXMuaGl0VGltZXIgKz0gZHQ7XG4gICAgICByZXR1cm47XG4gICAgfVxuXG4gICAgLy8gQmFsbCBwaHlzaWNzXG4gICAgdGhpcy5iYWxsWCArPSB0aGlzLmJhbGxWeCAqIGR0O1xuICAgIHRoaXMuYmFsbFkgKz0gdGhpcy5iYWxsVnkgKiBkdDtcbiAgICB0aGlzLmJhbGxWeSArPSB0aGlzLmdyYXZpdHkgKiBkdDtcblxuICAgIC8vIEhvbWluZyBjb21pYyBoaXQgY2hlY2tzIFlvdXNlZidzIGZhY2VcbiAgICBpZiAodGhpcy5oaXRTdGF0ZSA9PT0gJ2hvbWluZycpIHtcbiAgICAgIGlmICh0aGlzLmJhbGxYID49IHRoaXMueW91c2VmQmFzZVggKyA2KSB7XG4gICAgICAgIHRoaXMuaGl0U3RhdGUgPSAnc25hcCc7XG4gICAgICAgIHRoaXMuaGl0VGltZXIgPSAwO1xuICAgICAgICB0aGlzLnNwYXduRHVzdFB1ZmYodGhpcy55b3VzZWZCYXNlWCArIDEwLCB0aGlzLnlvdXNlZkJhc2VZICsgMTggKyB0aGlzLnlvdXNlZkp1bXBPZmZzZXQpO1xuICAgICAgICBpZiAodGhpcy5vbkNvbWljSGl0KSB0aGlzLm9uQ29taWNIaXQoKTtcbiAgICAgIH1cbiAgICAgIHJldHVybjtcbiAgICB9XG5cbiAgICAvLyBZb3VzZWYgQUk6IGp1bXBzIGluIGxvdyBncmF2aXR5IHdoZW4gYW4gaW5jb21pbmcgYmFsbCB3aWxsIGFycml2ZSBoaWdoIVxuICAgIGlmICh0aGlzLmJhbGxWeCA+IDAgJiYgdGhpcy55b3VzZWZKdW1wT2Zmc2V0ID49IC0wLjUpIHtcbiAgICAgIGNvbnN0IHByZWQgPSB0aGlzLnByZWRpY3RCYWxsWUF0WCh5UGFkZGxlWCk7XG4gICAgICBpZiAocHJlZCAmJiBwcmVkLnkgPCAxMDQgJiYgcHJlZC50aW1lIDwgMC43OCkge1xuICAgICAgICBjb25zdCBkZXNpcmVkSGVpZ2h0ID0gTWF0aC5tYXgoMTgsIE1hdGgubWluKHRoaXMubWF4SnVtcEhlaWdodCwgdGhpcy55b3VzZWZCYXNlWSArIHRoaXMucGFkZGxlT2Zmc2V0WSAtIHByZWQueSArIDQpKTtcbiAgICAgICAgdGhpcy55b3VzZWZKdW1wVnkgPSAtTWF0aC5tYXgoODAsIE1hdGgubWluKDEyMiwgTWF0aC5zcXJ0KDIgKiB0aGlzLmNoYXJHcmF2aXR5ICogZGVzaXJlZEhlaWdodCkpKTtcbiAgICAgICAgdGhpcy5zcGF3bkR1c3RQdWZmKHRoaXMueW91c2VmQmFzZVggKyAxOSwgdGhpcy5ncm91bmRTaGFkb3dZKTtcbiAgICAgIH0gZWxzZSBpZiAodGhpcy5iYWxsWCA+IDE3NiAmJiB0aGlzLmJhbGxZIDwgMTAwKSB7XG4gICAgICAgIGNvbnN0IGRlc2lyZWRIZWlnaHQgPSBNYXRoLm1heCgyMCwgTWF0aC5taW4odGhpcy5tYXhKdW1wSGVpZ2h0LCB0aGlzLnlvdXNlZkJhc2VZICsgdGhpcy5wYWRkbGVPZmZzZXRZIC0gdGhpcy5iYWxsWSArIDIpKTtcbiAgICAgICAgdGhpcy55b3VzZWZKdW1wVnkgPSAtTWF0aC5tYXgoODIsIE1hdGgubWluKDEyMiwgTWF0aC5zcXJ0KDIgKiB0aGlzLmNoYXJHcmF2aXR5ICogZGVzaXJlZEhlaWdodCkpKTtcbiAgICAgICAgdGhpcy5zcGF3bkR1c3RQdWZmKHRoaXMueW91c2VmQmFzZVggKyAxOSwgdGhpcy5ncm91bmRTaGFkb3dZKTtcbiAgICAgIH1cbiAgICB9XG5cbiAgICAvLyBUYWJsZSBib3VuY2UgKHNsb3cgaGlnaCBsdW5hciBhcmNzICsgZHVzdCBwdWZmICsgc29mdCBtb29uIHBvY2spXG4gICAgaWYgKFxuICAgICAgdGhpcy5iYWxsVnkgPiAwICYmXG4gICAgICB0aGlzLmJhbGxZID49IHRoaXMudGFibGVZIC0gMiAmJlxuICAgICAgdGhpcy5iYWxsWSA8PSB0aGlzLnRhYmxlWSArIDYgJiZcbiAgICAgIHRoaXMuYmFsbFggPj0gdGhpcy50YWJsZUxlZnQgJiZcbiAgICAgIHRoaXMuYmFsbFggPD0gdGhpcy50YWJsZVJpZ2h0XG4gICAgKSB7XG4gICAgICB0aGlzLmJhbGxZID0gdGhpcy50YWJsZVkgLSAyO1xuICAgICAgdGhpcy5iYWxsVnkgPSAtTWF0aC5tYXgoNDQsIE1hdGgubWluKDYyLCBNYXRoLmFicyh0aGlzLmJhbGxWeSkgKiAwLjkyICsgMTIpKTtcbiAgICAgIHRoaXMuc3Bhd25EdXN0UHVmZih0aGlzLmJhbGxYLCB0aGlzLnRhYmxlWSk7XG4gICAgICBpZiAodGhpcy5vbkJvdW5jZSkgdGhpcy5vbkJvdW5jZSgpO1xuICAgIH1cblxuICAgIC8vIEdlbnRsZSBuZXQgaG9wIGlmIGJhbGwgZ3JhemVzIHRvcCBvZiBuZXRcbiAgICBpZiAoTWF0aC5hYnModGhpcy5iYWxsWCAtIHRoaXMubmV0WCkgPCAzICYmIHRoaXMuYmFsbFkgPiB0aGlzLm5ldFRvcFkgJiYgdGhpcy5iYWxsWSA8IHRoaXMudGFibGVZKSB7XG4gICAgICB0aGlzLmJhbGxWeSA9IC0zODtcbiAgICAgIHRoaXMuYmFsbFkgPSB0aGlzLm5ldFRvcFkgLSAxO1xuICAgIH1cblxuICAgIC8vIFBsYXllciBjaGFyYWN0ZXIvcGFkZGxlIGhpdCAoYWxpZ25lZCB3aXRoIGludGVydmlld2VyJ3MgYWN0dWFsIGhlbGQgcGFkZGxlIGFzIHRoZXkganVtcClcbiAgICBpZiAoXG4gICAgICB0aGlzLmJhbGxWeCA8IDAgJiZcbiAgICAgIHRoaXMuYmFsbFggPD0gcFBhZGRsZVggKyAxMCAmJlxuICAgICAgdGhpcy5iYWxsWCA+PSBwUGFkZGxlWCAtIDEyICYmXG4gICAgICBNYXRoLmFicyh0aGlzLmJhbGxZIC0gKHRoaXMucGxheWVyUGFkZGxlWSAtIDgpKSA8PSAyNlxuICAgICkge1xuICAgICAgdGhpcy5iYWxsWCA9IHBQYWRkbGVYICsgMTA7XG4gICAgICB0aGlzLnJhbGx5Q291bnQrKztcbiAgICAgIGNvbnN0IG9mZnNldCA9ICh0aGlzLmJhbGxZIC0gKHRoaXMucGxheWVyUGFkZGxlWSAtIDgpKSAvIDI2O1xuICAgICAgY29uc3QgaGlnaExvYiA9IHRoaXMucmFsbHlDb3VudCAlIDIgPT09IDEgPyAtMTEgOiAwO1xuICAgICAgdGhpcy5iYWxsVnggPSA2OCArIE1hdGguYWJzKG9mZnNldCkgKiAxMDtcbiAgICAgIHRoaXMuYmFsbFZ5ID0gLTQ0ICsgaGlnaExvYiArIG9mZnNldCAqIDY7XG4gICAgICB0aGlzLnBsYXllclN3aW5nVGltZXIgPSAwLjI0O1xuICAgICAgdGhpcy5zcGF3bkR1c3RQdWZmKHBQYWRkbGVYICsgNCwgdGhpcy5iYWxsWSk7XG4gICAgICBpZiAodGhpcy5vbkJvdW5jZSkgdGhpcy5vbkJvdW5jZSgpO1xuICAgIH1cblxuICAgIC8vIFlvdXNlZiBBSSBjaGFyYWN0ZXIvcGFkZGxlIHJldHVybiAoYWxpZ25lZCB3aXRoIFlvdXNlZidzIGFjdHVhbCBoZWxkIHBhZGRsZSBhcyBoZSBqdW1wcylcbiAgICBpZiAoXG4gICAgICB0aGlzLmJhbGxWeCA+IDAgJiZcbiAgICAgIHRoaXMuYmFsbFggPj0geVBhZGRsZVggLSAxMCAmJlxuICAgICAgdGhpcy5iYWxsWCA8PSB5UGFkZGxlWCArIDEyICYmXG4gICAgICBNYXRoLmFicyh0aGlzLmJhbGxZIC0gKHRoaXMueW91c2VmUGFkZGxlWSAtIDgpKSA8PSAyOFxuICAgICkge1xuICAgICAgdGhpcy5iYWxsWCA9IHlQYWRkbGVYIC0gMTA7XG4gICAgICB0aGlzLnJhbGx5Q291bnQrKztcbiAgICAgIGNvbnN0IGhpZ2hBcmMgPSB0aGlzLnJhbGx5Q291bnQgJSAyID09PSAwID8gLTEyIDogMDtcbiAgICAgIHRoaXMuYmFsbFZ4ID0gLSg2NiArIE1hdGguc2luKHRoaXMudGltZSAqIDIuMSkgKiA3KTtcbiAgICAgIHRoaXMuYmFsbFZ5ID0gLTQ0ICsgaGlnaEFyYztcbiAgICAgIHRoaXMueW91c2VmU3dpbmdUaW1lciA9IDAuMjQ7XG4gICAgICB0aGlzLnNwYXduRHVzdFB1ZmYoeVBhZGRsZVggLSA0LCB0aGlzLmJhbGxZKTtcbiAgICAgIGlmICh0aGlzLm9uQm91bmNlKSB0aGlzLm9uQm91bmNlKCk7XG4gICAgfVxuXG4gICAgLy8gTm8gc2NvcmUsIG5vIHdpbi9sb3NlIFx1MjAxNCBpZiBiYWxsIGdvZXMgcGFzdCBlaXRoZXIgc2lkZSBvciBoaXRzIGx1bmFyIGdyb3VuZCwgZ2VudGx5IHJlLXNlcnZlIHJpZ2h0IGF3YXkhXG4gICAgaWYgKHRoaXMuYmFsbFggPCAxOCB8fCB0aGlzLmJhbGxYID4gMzAyIHx8IHRoaXMuYmFsbFkgPiAxNTQpIHtcbiAgICAgIHRoaXMuc2VydmVGcm9tTGVmdCgpO1xuICAgIH1cbiAgfVxuXG4gIHB1YmxpYyByZW5kZXIoXG4gICAgY3R4OiBDYW52YXNSZW5kZXJpbmdDb250ZXh0MkQsXG4gICAgc3ByaXRlczogU3ByaXRlQmFuayxcbiAgICBfb3B0czoge1xuICAgICAgeW91c2VmVGFsa2luZzogYm9vbGVhbjtcbiAgICAgIGludGVydmlld2VyVGFsa2luZzogYm9vbGVhbjtcbiAgICB9XG4gICk6IHZvaWQge1xuICAgIGNvbnN0IHQgPSB0aGlzLnRpbWU7XG4gICAgY29uc3QgcyA9IHRoaXMuY2hhclNjYWxlO1xuICAgIGN0eC5pbWFnZVNtb290aGluZ0VuYWJsZWQgPSBmYWxzZTtcblxuICAgIC8vIDEuIFVwbG9hZGVkIHBpeGVsLWFydCBtb29uIHNjZW5lIGJhY2tncm91bmQgKEVhcnRoLCBzdGFycywgY3JhdGVycywgcGluZy1wb25nIHRhYmxlICYgbmV0KVxuICAgIGlmICh0aGlzLmJnUmVhZHkpIHtcbiAgICAgIGN0eC5kcmF3SW1hZ2UodGhpcy5iZ0NhbnZhcywgMCwgMCk7XG4gICAgfSBlbHNlIHtcbiAgICAgIGN0eC5maWxsU3R5bGUgPSBQQUwuc3BhY2U7XG4gICAgICBjdHguZmlsbFJlY3QoMCwgMCwgMzIwLCAxODApO1xuICAgIH1cblxuICAgIC8vIDIuIENoYXJhY3RlcnMgaW4gb2ZmaWNlIGNsb3RoZXMgYXQgM3ggaW50ZWdlciBwaXhlbCBzY2FsZSAobWF0Y2hpbmcgb2ZmaWNlIHNjZW5lISlcbiAgICAvLyBJbnRlcnZpZXdlciAobGVmdCBzaWRlLCBqdW1wcyBpbiBsb3cgZ3Jhdml0eSB0byBoaXQgaGlnaCBiYWxscylcbiAgICBjb25zdCBpbnRKdW1waW5nID0gdGhpcy5wbGF5ZXJKdW1wT2Zmc2V0IDwgLTE7XG4gICAgY29uc3QgaW50U3ByaXRlID1cbiAgICAgIHRoaXMucGxheWVyU3dpbmdUaW1lciA+IDBcbiAgICAgICAgPyBzcHJpdGVzLmludGVydmlld2VyLnBpbmdwb25nX3N3aW5nXG4gICAgICAgIDogc3ByaXRlcy5pbnRlcnZpZXdlci5waW5ncG9uZ19yZWFkeTtcbiAgICBjb25zdCBpbnRCb2IgPSAhaW50SnVtcGluZyAmJiBNYXRoLnNpbih0ICogMi4wKSA+IDAuNiA/IDEgOiAwO1xuICAgIGNvbnN0IGludERyYXdZID0gTWF0aC5yb3VuZCh0aGlzLnBsYXllckJhc2VZICsgdGhpcy5wbGF5ZXJKdW1wT2Zmc2V0KSArIGludEJvYjtcblxuICAgIC8vIEdyb3VuZCBzaGFkb3cgdW5kZXIgSW50ZXJ2aWV3ZXIgKHNocmlua3Mgc2xpZ2h0bHkgd2hlbiBqdW1waW5nIGhpZ2gpXG4gICAgY29uc3QgaW50U2hhZG93VyA9IE1hdGgubWF4KDEwLCBNYXRoLnJvdW5kKDI0ICsgdGhpcy5wbGF5ZXJKdW1wT2Zmc2V0ICogMC4yMikpO1xuICAgIGN0eC5maWxsU3R5bGUgPSAncmdiYSg0MiwgMzYsIDc4LCAwLjU1KSc7XG4gICAgY3R4LmZpbGxSZWN0KE1hdGgucm91bmQodGhpcy5wbGF5ZXJCYXNlWCArIDE4IC0gaW50U2hhZG93VyAvIDIpLCB0aGlzLmdyb3VuZFNoYWRvd1ksIGludFNoYWRvd1csIDMpO1xuICAgIGN0eC5kcmF3SW1hZ2UoXG4gICAgICBpbnRTcHJpdGUsXG4gICAgICAwLFxuICAgICAgMCxcbiAgICAgIGludFNwcml0ZS53aWR0aCxcbiAgICAgIGludFNwcml0ZS5oZWlnaHQsXG4gICAgICB0aGlzLnBsYXllckJhc2VYLFxuICAgICAgaW50RHJhd1ksXG4gICAgICBpbnRTcHJpdGUud2lkdGggKiBzLFxuICAgICAgaW50U3ByaXRlLmhlaWdodCAqIHNcbiAgICApO1xuXG4gICAgLy8gWW91c2VmIChyaWdodCBzaWRlLCBqdW1wcyBpbiBsb3cgZ3Jhdml0eSB0byByZXR1cm4gaGlnaCBiYWxscylcbiAgICBpZiAodGhpcy5oaXRTdGF0ZSA9PT0gJ2ZsYXQnKSB7XG4gICAgICAvLyBDb21pYyBmbGF0IG9uIHRoZSByaWdodCBzaWRlIG9mIHRoZSBwaW5nLXBvbmcgdGFibGUgd2l0aCBjaXJjbGluZyB5ZWxsb3cgcGl4ZWwgc3RhcnMhXG4gICAgICBjb25zdCBmbGF0ID0gc3ByaXRlcy55b3VzZWYuaGl0X2ZsYXQ7XG4gICAgICBjdHguZHJhd0ltYWdlKFxuICAgICAgICBmbGF0LFxuICAgICAgICAwLFxuICAgICAgICAwLFxuICAgICAgICBmbGF0LndpZHRoLFxuICAgICAgICBmbGF0LmhlaWdodCxcbiAgICAgICAgMTcyLFxuICAgICAgICB0aGlzLnRhYmxlWSAtIDIxLFxuICAgICAgICBmbGF0LndpZHRoICogcyxcbiAgICAgICAgZmxhdC5oZWlnaHQgKiBzXG4gICAgICApO1xuICAgICAgY29uc3Qgc3RhckJhc2VYID0gMjE2O1xuICAgICAgY29uc3Qgc3RhckJhc2VZID0gdGhpcy50YWJsZVkgLSAyNTtcbiAgICAgIGZvciAobGV0IGkgPSAwOyBpIDwgMzsgaSsrKSB7XG4gICAgICAgIGNvbnN0IGEgPSB0ICogNS4yICsgKGkgKiBNYXRoLlBJICogMikgLyAzO1xuICAgICAgICBjb25zdCBzeCA9IE1hdGgucm91bmQoc3RhckJhc2VYICsgTWF0aC5jb3MoYSkgKiAxMCk7XG4gICAgICAgIGNvbnN0IHN5ID0gTWF0aC5yb3VuZChzdGFyQmFzZVkgKyBNYXRoLnNpbihhKSAqIDMpO1xuICAgICAgICBjdHguZmlsbFN0eWxlID0gUEFMLnNwZWFrZXJUYWc7XG4gICAgICAgIGN0eC5maWxsUmVjdChzeCwgc3ksIDMsIDEpO1xuICAgICAgICBjdHguZmlsbFJlY3Qoc3ggKyAxLCBzeSAtIDEsIDEsIDMpO1xuICAgICAgfVxuICAgIH0gZWxzZSBpZiAodGhpcy5oaXRTdGF0ZSA9PT0gJ3NuYXAnKSB7XG4gICAgICBjb25zdCBzbmFwWSA9IE1hdGgucm91bmQodGhpcy55b3VzZWZCYXNlWSArIHRoaXMueW91c2VmSnVtcE9mZnNldCk7XG4gICAgICBjb25zdCBzbmFwID0gc3ByaXRlcy55b3VzZWYuaGl0X3NuYXA7XG4gICAgICBjdHguZHJhd0ltYWdlKFxuICAgICAgICBzbmFwLFxuICAgICAgICAwLFxuICAgICAgICAwLFxuICAgICAgICBzbmFwLndpZHRoLFxuICAgICAgICBzbmFwLmhlaWdodCxcbiAgICAgICAgdGhpcy55b3VzZWZCYXNlWCArIDIsXG4gICAgICAgIHNuYXBZLFxuICAgICAgICBzbmFwLndpZHRoICogcyxcbiAgICAgICAgc25hcC5oZWlnaHQgKiBzXG4gICAgICApO1xuICAgICAgLy8gQ29taWMgaW1wYWN0IHN0YXJidXJzdFxuICAgICAgY3R4LmZpbGxTdHlsZSA9IFBBTC5zcGVha2VyVGFnO1xuICAgICAgY3R4LmZpbGxSZWN0KHRoaXMueW91c2VmQmFzZVggLSAyLCBzbmFwWSArIDEyLCA2LCAyKTtcbiAgICAgIGN0eC5maWxsUmVjdCh0aGlzLnlvdXNlZkJhc2VYLCBzbmFwWSArIDksIDIsIDgpO1xuICAgIH0gZWxzZSB7XG4gICAgICBjb25zdCB5b3VKdW1waW5nID0gdGhpcy55b3VzZWZKdW1wT2Zmc2V0IDwgLTE7XG4gICAgICBjb25zdCB5b3VCb2IgPSB0aGlzLmlzUGF1c2VkRml2ZVllYXJcbiAgICAgICAgPyBNYXRoLnNpbih0ICogNC41KSA+IDAuNCA/IC0xIDogMFxuICAgICAgICA6ICF5b3VKdW1waW5nICYmIE1hdGguc2luKHQgKiAyLjAgKyAxLjIpID4gMC42ID8gMSA6IDA7XG4gICAgICBjb25zdCB5b3VTcHJpdGUgPVxuICAgICAgICB0aGlzLnlvdXNlZlN3aW5nVGltZXIgPiAwXG4gICAgICAgICAgPyBzcHJpdGVzLnlvdXNlZi5waW5ncG9uZ19zd2luZ1xuICAgICAgICAgIDogc3ByaXRlcy55b3VzZWYucGluZ3BvbmdfcmVhZHk7XG4gICAgICBjb25zdCB5b3VEcmF3WSA9IE1hdGgucm91bmQodGhpcy55b3VzZWZCYXNlWSArIHRoaXMueW91c2VmSnVtcE9mZnNldCkgKyB5b3VCb2I7XG5cbiAgICAgIC8vIEdyb3VuZCBzaGFkb3cgdW5kZXIgWW91c2VmXG4gICAgICBjb25zdCB5b3VTaGFkb3dXID0gTWF0aC5tYXgoMTAsIE1hdGgucm91bmQoMjQgKyB0aGlzLnlvdXNlZkp1bXBPZmZzZXQgKiAwLjIyKSk7XG4gICAgICBjdHguZmlsbFN0eWxlID0gJ3JnYmEoNDIsIDM2LCA3OCwgMC41NSknO1xuICAgICAgY3R4LmZpbGxSZWN0KE1hdGgucm91bmQodGhpcy55b3VzZWZCYXNlWCArIDIwIC0geW91U2hhZG93VyAvIDIpLCB0aGlzLmdyb3VuZFNoYWRvd1ksIHlvdVNoYWRvd1csIDMpO1xuICAgICAgY3R4LmRyYXdJbWFnZShcbiAgICAgICAgeW91U3ByaXRlLFxuICAgICAgICAwLFxuICAgICAgICAwLFxuICAgICAgICB5b3VTcHJpdGUud2lkdGgsXG4gICAgICAgIHlvdVNwcml0ZS5oZWlnaHQsXG4gICAgICAgIHRoaXMueW91c2VmQmFzZVgsXG4gICAgICAgIHlvdURyYXdZLFxuICAgICAgICB5b3VTcHJpdGUud2lkdGggKiBzLFxuICAgICAgICB5b3VTcHJpdGUuaGVpZ2h0ICogc1xuICAgICAgKTtcbiAgICB9XG5cbiAgICAvLyAzLiBMdW5hciBkdXN0IHB1ZmZzIG9uIGJvdW5jZXMgJiBqdW1wc1xuICAgIGN0eC5maWxsU3R5bGUgPSBQQUwuc3RhcnM7XG4gICAgZm9yIChjb25zdCBwIG9mIHRoaXMuZHVzdFB1ZmZzKSB7XG4gICAgICBjb25zdCBzeiA9IHAubGlmZSA+IDAuMiA/IDIgOiAxO1xuICAgICAgY3R4LmZpbGxSZWN0KE1hdGgucm91bmQocC54KSwgTWF0aC5yb3VuZChwLnkpLCBzeiwgc3opO1xuICAgIH1cblxuICAgIC8vIDQuIFBpbmctcG9uZyBiYWxsIChjcmlzcCA0eDQgcm91bmRlZCBwaXhlbCBiYWxsIG1hdGNoaW5nIHRoZSBzY2VuZSBhcnQpXG4gICAgaWYgKHRoaXMuaGl0U3RhdGUgIT09ICdmbGF0Jykge1xuICAgICAgY29uc3QgYnggPSBNYXRoLnJvdW5kKHRoaXMuYmFsbFgpO1xuICAgICAgY29uc3QgYnkgPSBNYXRoLnJvdW5kKHRoaXMuYmFsbFkpO1xuICAgICAgLy8gU2hhZG93IGRpcmVjdGx5IG9uIHRhYmxlIHdoZW4gYWJvdmUgdGFibGVcbiAgICAgIGlmIChieCA+PSB0aGlzLnRhYmxlTGVmdCAmJiBieCA8PSB0aGlzLnRhYmxlUmlnaHQpIHtcbiAgICAgICAgY3R4LmZpbGxTdHlsZSA9ICdyZ2JhKDIwLCAxOCwgMzEsIDAuNTUpJztcbiAgICAgICAgY3R4LmZpbGxSZWN0KGJ4IC0gMiwgdGhpcy50YWJsZVkgKyAxLCA0LCAxKTtcbiAgICAgIH1cbiAgICAgIGN0eC5maWxsU3R5bGUgPSBQQUwudGV4dENyZWFtO1xuICAgICAgY3R4LmZpbGxSZWN0KGJ4IC0gMSwgYnkgLSAyLCAyLCA0KTtcbiAgICAgIGN0eC5maWxsUmVjdChieCAtIDIsIGJ5IC0gMSwgNCwgMik7XG4gICAgICBjdHguZmlsbFN0eWxlID0gUEFMLnN0YXJzO1xuICAgICAgY3R4LmZpbGxSZWN0KGJ4IC0gMSwgYnkgLSAxLCAyLCAyKTtcbiAgICB9XG5cbiAgICAvLyA1LiBTbGlnaHQgY2xlYW4gdGludCBkdXJpbmcgdGhlIHNjcmlwdGVkIDUteWVhciBQQVVTRUQgbW9tZW50XG4gICAgaWYgKHRoaXMuaXNQYXVzZWRGaXZlWWVhcikge1xuICAgICAgY3R4LmZpbGxTdHlsZSA9ICdyZ2JhKDEwNywgMTAxLCAxNTIsIDAuMjIpJztcbiAgICAgIGN0eC5maWxsUmVjdCgwLCAwLCAzMjAsIDE4MCk7XG4gICAgfVxuICB9XG59XG4iLCAiaW1wb3J0IHsgU2NyaXB0TGluZSB9IGZyb20gJy4vdHlwZXMnO1xuXG4vKipcbiAqIEV4YWN0IHZlcmJhdGltIHNjcmlwdCBmcm9tIE5hcnJhdGl2ZSBCcmllZiBwYWdlcyAxLTQuXG4gKiBTcGVha2VyIGxhYmVscyBhcmUgc3RyaWN0bHkgXCJJbnRlcnZpZXdlclwiIGFuZCBcIllvdXNlZlwiLlxuICogVGhlIGludGVydmlld2VyJ3MgcmVhbCBuYW1lIGFwcGVhcnMgT05MWSBpbiBZb3VzZWYncyB2ZXJ5IGZpbmFsIGxpbmUuXG4gKi9cblxuZXhwb3J0IGNvbnN0IEFDVDFfQU5EX0FDVDJfTElORVM6IFNjcmlwdExpbmVbXSA9IFtcbiAgLy8gQWN0IDE6IFRoZSBpbnRlcnZpZXdcbiAge1xuICAgIGlkOiAnYTFfMDEnLFxuICAgIHNwZWFrZXI6ICdZb3VzZWYnLFxuICAgIHRleHQ6IFwiU29ycnkgSSdtIGxhdGUuXCIsXG4gICAgeW91c2VmUG9zZTogJ3NlYXRlZF9uZXV0cmFsJyxcbiAgICBpbnRlcnZpZXdlclBvc2U6ICdzZWF0ZWRfbmV1dHJhbCcsXG4gIH0sXG4gIHtcbiAgICBpZDogJ2ExXzAyJyxcbiAgICBzcGVha2VyOiAnSW50ZXJ2aWV3ZXInLFxuICAgIHRleHQ6IFwiWW91J3JlIG5vdC4gWW91J3JlIHJpZ2h0IG9uIHRpbWUuXCIsXG4gICAgeW91c2VmUG9zZTogJ3NlYXRlZF9uZXV0cmFsJyxcbiAgICBpbnRlcnZpZXdlclBvc2U6ICdzZWF0ZWRfbmV1dHJhbCcsXG4gIH0sXG4gIHtcbiAgICBpZDogJ2ExXzAzJyxcbiAgICBzcGVha2VyOiAnWW91c2VmJyxcbiAgICB0ZXh0OiBcIlllYWguIFRoYXQncyBraW5kYSBsYXRlLlwiLFxuICAgIHlvdXNlZlBvc2U6ICdzZWF0ZWRfdGhpbmtpbmcnLFxuICAgIGludGVydmlld2VyUG9zZTogJ3NlYXRlZF9uZXV0cmFsJyxcbiAgfSxcbiAge1xuICAgIGlkOiAnYTFfMDQnLFxuICAgIHNwZWFrZXI6ICdJbnRlcnZpZXdlcicsXG4gICAgdGV4dDogJ1Nob3dvZmYuJyxcbiAgICBpc1Rob3VnaHQ6IHRydWUsXG4gICAgeW91c2VmUG9zZTogJ3NlYXRlZF9uZXV0cmFsJyxcbiAgICBpbnRlcnZpZXdlclBvc2U6ICdzZWF0ZWRfYW11c2VkJyxcbiAgfSxcbiAge1xuICAgIGlkOiAnYTFfMDUnLFxuICAgIHNwZWFrZXI6ICdJbnRlcnZpZXdlcicsXG4gICAgdGV4dDogXCJTaW5jZSB5b3UncmUgKipsYXRlKiosIHdoeSBkb24ndCB5b3UgZ28gYWhlYWQgYW5kIHRlbGwgbWUgYSBiaXQgYWJvdXQgeW91cnNlbGYuXCIsXG4gICAgeW91c2VmUG9zZTogJ3NlYXRlZF9uZXV0cmFsJyxcbiAgICBpbnRlcnZpZXdlclBvc2U6ICdzZWF0ZWRfYW11c2VkJyxcbiAgfSxcbiAge1xuICAgIGlkOiAnYTFfMDYnLFxuICAgIHNwZWFrZXI6ICdZb3VzZWYnLFxuICAgIHRleHQ6IFwiSSBjb3VsZCBzYXkgdGhhdCBJIGRvbid0IGFjdHVhbGx5IGtub3cgd2hvIEkgYW0gb3Igd2hhdCBJIHJlYWxseSB3YW50LiBBbGwgSSBrbm93IGlzIHRoYXQgSSBtaWdodCBmaW5kIHRoZSBhbnN3ZXIgaGVyZSwgb3IgYXQgbGVhc3QgcGFydCBvZiBpdC5cIixcbiAgICBpc1Rob3VnaHQ6IHRydWUsXG4gICAgeW91c2VmUG9zZTogJ3NlYXRlZF90aGlua2luZycsXG4gICAgaW50ZXJ2aWV3ZXJQb3NlOiAnc2VhdGVkX25ldXRyYWwnLFxuICB9LFxuICB7XG4gICAgaWQ6ICdhMV8wNycsXG4gICAgc3BlYWtlcjogJ1lvdXNlZicsXG4gICAgdGV4dDogXCJJIGZpbmlzaGVkIHN0dWR5aW5nIG1hcmtldGluZyB0aGlzIHllYXIsIGFuZCBJIGdvdCBhbiBhZG1pbiBqb2IsIHdoaWNoIEkgaGF0ZWQgZXZlbiB0aG91Z2ggSSB3YXMgZ29vZCBhdCBpdC4gU28gbm93IEknbSB0cnlpbmcgdG8gZ2V0IGludG8gdGhlIGNyZWF0aXZlIGluZHVzdHJ5LCBiZWNhdXNlIEkgY2xhaW0gdGhhdCdzIHdoZXJlIG15IHRydWUgcG90ZW50aWFsIGxpZXMuXCIsXG4gICAgeW91c2VmUG9zZTogJ3NlYXRlZF9uZXV0cmFsJyxcbiAgICBpbnRlcnZpZXdlclBvc2U6ICdzZWF0ZWRfbmV1dHJhbCcsXG4gIH0sXG4gIHtcbiAgICBpZDogJ2ExXzA4JyxcbiAgICBzcGVha2VyOiAnSW50ZXJ2aWV3ZXInLFxuICAgIHRleHQ6ICdBbmQgd2h5IGRvIHlvdSB3YW50IHRvIGpvaW4gS2lqYW1paSwgYW5kIHdoeSB0aGlzIHJvbGUgaW4gcGFydGljdWxhcj8nLFxuICAgIHlvdXNlZlBvc2U6ICdzZWF0ZWRfbmV1dHJhbCcsXG4gICAgaW50ZXJ2aWV3ZXJQb3NlOiAnc2VhdGVkX25ldXRyYWwnLFxuICB9LFxuICB7XG4gICAgaWQ6ICdhMV8wOScsXG4gICAgc3BlYWtlcjogJ1lvdXNlZicsXG4gICAgdGV4dDogXCJJIHdvdWxkJ3ZlIHByb2JhYmx5IGFwcGxpZWQgdG8gYW55IHJvbGUgaGVyZSB0aGF0IEkgdGhvdWdodCBJIGNvdWxkIGRvLCBqdXN0IHRvIGdldCBpbi5cIixcbiAgICBpc1Rob3VnaHQ6IHRydWUsXG4gICAgeW91c2VmUG9zZTogJ3NlYXRlZF90aGlua2luZycsXG4gICAgaW50ZXJ2aWV3ZXJQb3NlOiAnc2VhdGVkX25ldXRyYWwnLFxuICB9LFxuICB7XG4gICAgaWQ6ICdhMV8xMCcsXG4gICAgc3BlYWtlcjogJ1lvdXNlZicsXG4gICAgdGV4dDogXCJJIHRoaW5rIEtpamFtaWkncyB2YWx1ZXMgYW5kIGN1bHR1cmUgYWxpZ24gd2l0aCBtaW5lIHRvIGEgYmlnIGV4dGVudCwgc28gSSB3b24ndCBoYXZlIG11Y2ggdHJvdWJsZSBzZXR0bGluZyBpbi4gQW5kIHRoZSB3YXkgSSBzZWUgaXQsIHRoaXMgcm9sZSBsZXRzIG1lIHdvcmsgb24gZGlmZmVyZW50IHRoaW5ncywgd2hpY2ggaXMgcHJldHR5IG11Y2ggdGFpbG9yZWQgdG8gbWUuXCIsXG4gICAgeW91c2VmUG9zZTogJ3NlYXRlZF9uZXV0cmFsJyxcbiAgICBpbnRlcnZpZXdlclBvc2U6ICdzZWF0ZWRfbmV1dHJhbCcsXG4gIH0sXG4gIHtcbiAgICBpZDogJ2ExXzExJyxcbiAgICBzcGVha2VyOiAnSW50ZXJ2aWV3ZXInLFxuICAgIHRleHQ6IFwiVGhhdCdzIGEgZ29vZCBhbnN3ZXIuIE9rYXksIGNhbiB5b3UgdGVsbCBtZSBhYm91dCBhIHRpbWUgeW91IGhhZCB0byBsZWFybiBzb21ldGhpbmcgcXVpY2tseT9cIixcbiAgICB5b3VzZWZQb3NlOiAnc2VhdGVkX25ldXRyYWwnLFxuICAgIGludGVydmlld2VyUG9zZTogJ3NlYXRlZF9hbXVzZWQnLFxuICAgIGV2ZW50OiAnc3RhcnRfYWN0MicsXG4gIH0sXG5cbiAgLy8gQWN0IDI6IFRoZSBnYW1lIChTdGFnZSAxIG1pbm9yIGdsaXRjaGVzIGJlZ2luKVxuICB7XG4gICAgaWQ6ICdhMl8wMScsXG4gICAgc3BlYWtlcjogJ1lvdXNlZicsXG4gICAgdGV4dDogXCJZb3UgbWlnaHQgbm90IGJlbGlldmUgaXQsIGJ1dCBJIG1hZGUgYSBnYW1lIGp1c3QgZm9yIHRoZSBzb2xlIHB1cnBvc2Ugb2YgaW1wcmVzc2luZyBteSBwb3RlbnRpYWwgbWFuYWdlci4gSSBtaWdodCBldmVuIHNheSB3ZSdyZSBpbiBhIGdhbWUgcmlnaHQgbm93LlwiLFxuICAgIHlvdXNlZlBvc2U6ICdzZWF0ZWRfdGhpbmtpbmcnLFxuICAgIGludGVydmlld2VyUG9zZTogJ3NlYXRlZF9uZXV0cmFsJyxcbiAgICBnbGl0Y2hTdGFnZTogMSxcbiAgfSxcbiAge1xuICAgIGlkOiAnYTJfMDInLFxuICAgIHNwZWFrZXI6ICdJbnRlcnZpZXdlcicsXG4gICAgdGV4dDogJ1NvIHlvdSB0aGluayBvZiB0aGlzIGFzIGEgZ2FtZT8hIFlvdSBzaG91bGQgdGFrZSB0aGlzIGludGVydmlldyBtb3JlIHNlcmlvdXNseS4nLFxuICAgIHlvdXNlZlBvc2U6ICdzZWF0ZWRfZmx1c3RlcmVkJyxcbiAgICBpbnRlcnZpZXdlclBvc2U6ICdzZWF0ZWRfc3Rlcm4nLFxuICAgIGdsaXRjaFN0YWdlOiAxLFxuICAgIGV2ZW50OiAnZXNjYWxhdGVfZ2xpdGNoJyxcbiAgfSxcbiAge1xuICAgIGlkOiAnYTJfMDMnLFxuICAgIHNwZWFrZXI6ICdZb3VzZWYnLFxuICAgIHRleHQ6IFwiTm8sIEknbSBzYXlpbmcgd2UncmUgaW4gYW4gYWN0dWFsIGdhbWUgcmlnaHQgbm93LiBUbyBwcm92ZSBpdCB0byB5b3UsIHlvdSdsbCBub3cgaGF2ZSB0aHJlZSBvcHRpb25zLiBJIHN1Z2dlc3QgY2hvb3NpbmcgdGhlIG9uZSBpbiB0aGUgbWlkZGxlLlwiLFxuICAgIHlvdXNlZlBvc2U6ICdzZWF0ZWRfdGhpbmtpbmcnLFxuICAgIGludGVydmlld2VyUG9zZTogJ3NlYXRlZF9zdGVybicsXG4gICAgZ2xpdGNoU3RhZ2U6IDIsXG4gICAgZXZlbnQ6ICdvcGVuX2Nob2ljZScsXG4gIH0sXG5dO1xuXG5leHBvcnQgY29uc3QgQ0hPSUNFX1JFUExJRVM6IFJlY29yZDwnaG9yc2ViYWNrJyB8ICdtb29uJyB8ICdmaWdodCcsIHN0cmluZz4gPSB7XG4gIG1vb246IFwiR29vZCB0aGluZyBJIGRpZG4ndCBidWlsZCB0aGUgb3RoZXIgdHdvLlwiLFxuICBmaWdodDogXCJUaGF0J3MgYWdhaW5zdCBteSBtYW5uZXJzLCBzb3JyeS5cIixcbiAgaG9yc2ViYWNrOiBcIlRoZSBob3JzZXMgd2FudGVkIGEgcmV0YWluZXIuIEFjdHVhbGx5LCB5b3UgZG9uJ3QgaGF2ZSBhbiBvcHRpb24gaGVyZS4gWW91IG11c3QgY2hvb3NlIE1vb24gUGluZy1Qb25nLlwiLFxufTtcblxuZXhwb3J0IGNvbnN0IE1PT05fTElORVM6IFNjcmlwdExpbmVbXSA9IFtcbiAge1xuICAgIGlkOiAnbV8wMScsXG4gICAgc3BlYWtlcjogJ0ludGVydmlld2VyJyxcbiAgICB0ZXh0OiAnSSBndWVzcyB0aGlzIGlzIGEgZ2FtZSBhZnRlciBhbGwuJyxcbiAgICBjYXB0aW9uRHVyYXRpb246IDIuOCxcbiAgfSxcbiAge1xuICAgIGlkOiAnbV8wMicsXG4gICAgc3BlYWtlcjogJ1lvdXNlZicsXG4gICAgdGV4dDogJ1RvbGR5YSEnLFxuICAgIGNhcHRpb25EdXJhdGlvbjogMi4zLFxuICB9LFxuICB7XG4gICAgaWQ6ICdtXzAzJyxcbiAgICBzcGVha2VyOiAnSW50ZXJ2aWV3ZXInLFxuICAgIHRleHQ6IFwiTGV0J3Mga2VlcCB0aGUgaW50ZXJ2aWV3IGdvaW5nLCB0aGVuLiBEbyB5b3UgaGF2ZSBhIGNlcnRhaW4gaW5kdXN0cnkgb3IgY2xpZW50IHlvdSB3YW50IHRvIHdvcmsgd2l0aD9cIixcbiAgICBjYXB0aW9uRHVyYXRpb246IDUuMCxcbiAgfSxcbiAge1xuICAgIGlkOiAnbV8wNCcsXG4gICAgc3BlYWtlcjogJ1lvdXNlZicsXG4gICAgdGV4dDogXCJOb3QgcmVhbGx5LiBJIGNhbiB3b3JrIHdpdGggY2xpZW50cyBhY3Jvc3MgZXZlcnkgaW5kdXN0cnkgeW91IGNhbiBuYW1lLCBhcyBsb25nIGFzIHRoZXkgaGF2ZSBub3RoaW5nIHRvIGRvIHdpdGggY29ycnVwdGlvbiwgY3JpbWluYWwgYWN0aXZpdHkgb3IgZGlzZ3JhY2VmdWwgcG9saXRpY2FsIGJpYXNlcy4gQW55dGhpbmcgZWxzZSwgSSdtIGdvb2QuXCIsXG4gICAgY2FwdGlvbkR1cmF0aW9uOiA1LjgsXG4gIH0sXG4gIHtcbiAgICBpZDogJ21fMDUnLFxuICAgIHNwZWFrZXI6ICdJbnRlcnZpZXdlcicsXG4gICAgdGV4dDogJ1doZXJlIGRvIHlvdSBzZWUgeW91cnNlbGYgaW4gZml2ZSB5ZWFycz8nLFxuICAgIGNhcHRpb25EdXJhdGlvbjogMi44LFxuICAgIGV2ZW50OiAncGF1c2VfZml2ZV95ZWFycycsXG4gIH0sXG4gIHtcbiAgICBpZDogJ21fMDYnLFxuICAgIHNwZWFrZXI6ICdZb3VzZWYnLFxuICAgIHRleHQ6IFwiU2VyaW91c2x5PyBUaGUgZml2ZS15ZWFyIHF1ZXN0aW9uPyBXZSdyZSBiZXR0ZXIgdGhhbiB0aGF0LlwiLFxuICAgIGNhcHRpb25EdXJhdGlvbjogMy44LFxuICAgIGV2ZW50OiAncmVzdW1lX2FmdGVyX3BhdXNlJyxcbiAgfSxcbiAge1xuICAgIGlkOiAnbV8wNycsXG4gICAgc3BlYWtlcjogJ0ludGVydmlld2VyJyxcbiAgICB0ZXh0OiBcIkZpbmUuIFdoeSBzaG91bGQgSSBoaXJlIHlvdSwgdGhlbj8gWW91IGhhdmUgemVybyBhZ2VuY3kgZXhwZXJpZW5jZSwgb3IgYW55IHJlYWwgZXhwZXJpZW5jZSBpZiBJJ20gYmVpbmcgaG9uZXN0LCBzbyB3aHkgc2hvdWxkIHdlIHRha2UgdGhlIHJpc2s/XCIsXG4gICAgY2FwdGlvbkR1cmF0aW9uOiA1LjYsXG4gIH0sXG4gIHtcbiAgICBpZDogJ21fMDgnLFxuICAgIHNwZWFrZXI6ICdZb3VzZWYnLFxuICAgIHRleHQ6IFwiQ2FuJ3QgaGVhciB5b3UuXCIsXG4gICAgY2FwdGlvbkR1cmF0aW9uOiAyLjMsXG4gIH0sXG4gIHtcbiAgICBpZDogJ21fMDhiJyxcbiAgICBzcGVha2VyOiAnWW91c2VmJyxcbiAgICB0ZXh0OiBcIlNvdW5kIGNhbid0IHRyYXZlbCBpbiBzcGFjZS5cIixcbiAgICBjYXB0aW9uRHVyYXRpb246IDIuNixcbiAgfSxcbiAge1xuICAgIGlkOiAnbV8wOScsXG4gICAgc3BlYWtlcjogJ0ludGVydmlld2VyJyxcbiAgICB0ZXh0OiAnWW91IGhlYXJkIG1lLicsXG4gICAgY2FwdGlvbkR1cmF0aW9uOiAyLjMsXG4gIH0sXG4gIHtcbiAgICBpZDogJ21fMTAnLFxuICAgIHNwZWFrZXI6ICdZb3VzZWYnLFxuICAgIHRleHQ6ICdDb3VsZCB5b3UgcmVwZWF0IHRoZSBxdWVzdGlvbiwgcGxlYXNlPycsXG4gICAgY2FwdGlvbkR1cmF0aW9uOiAyLjgsXG4gIH0sXG4gIHtcbiAgICBpZDogJ21fMTEnLFxuICAgIHNwZWFrZXI6ICdJbnRlcnZpZXdlcicsXG4gICAgdGV4dDogJ0Fuc3dlciB0aGUgcXVlc3Rpb24hJyxcbiAgICBjYXB0aW9uRHVyYXRpb246IDIuMyxcbiAgICBldmVudDogJ3RyaWdnZXJfc3RhZ2UzJyxcbiAgfSxcbiAge1xuICAgIGlkOiAnbV8xMicsXG4gICAgc3BlYWtlcjogJ1lvdXNlZicsXG4gICAgdGV4dDogJ1dlbGwsIGlmIHlvdSBsb29rIGF0IGl0IGZyb20gdGhhdCBwZXJzcGVjdGl2ZSwgeW91IG1pZ2h0IHNlZSB0aGEtJyxcbiAgICBjYXB0aW9uRHVyYXRpb246IDIuMCxcbiAgICBldmVudDogJ3RyaWdnZXJfY29taWNfaGl0JyxcbiAgfSxcbl07XG5cbmV4cG9ydCBjb25zdCBBQ1QzX0xJTkVTOiBTY3JpcHRMaW5lW10gPSBbXG4gIHtcbiAgICBpZDogJ2EzXzAxJyxcbiAgICBzcGVha2VyOiAnSW50ZXJ2aWV3ZXInLFxuICAgIHRleHQ6ICdBcmUgeW91IHdpdGggbWU/IFlvdSB3ZXJlIGxvc3QgaW4geW91ciBoZWFkIGZvciBhIHdoaWxlIHRoZXJlLicsXG4gICAgeW91c2VmUG9zZTogJ3NlYXRlZF9mbHVzdGVyZWQnLFxuICAgIGludGVydmlld2VyUG9zZTogJ3NlYXRlZF93YWl0aW5nJyxcbiAgfSxcbiAge1xuICAgIGlkOiAnYTNfMDInLFxuICAgIHNwZWFrZXI6ICdZb3VzZWYnLFxuICAgIHRleHQ6ICdXaHkgd2FzIEkgaGVyZSBpbiB0aGUgZmlyc3QgcGxhY2U/JyxcbiAgICBpc1Rob3VnaHQ6IHRydWUsXG4gICAgeW91c2VmUG9zZTogJ3NlYXRlZF90aGlua2luZycsXG4gICAgaW50ZXJ2aWV3ZXJQb3NlOiAnc2VhdGVkX3dhaXRpbmcnLFxuICB9LFxuICB7XG4gICAgaWQ6ICdhM18wMycsXG4gICAgc3BlYWtlcjogJ1lvdXNlZicsXG4gICAgdGV4dDogXCJZZXMsIEknbSB3aXRoIHlvdS4gU29ycnksIEkgZ290IGxvc3QgdGhlcmUgZm9yIGEgbWludXRlLlwiLFxuICAgIHlvdXNlZlBvc2U6ICdzZWF0ZWRfbmV1dHJhbCcsXG4gICAgaW50ZXJ2aWV3ZXJQb3NlOiAnc2VhdGVkX25ldXRyYWwnLFxuICB9LFxuICB7XG4gICAgaWQ6ICdhM18wNCcsXG4gICAgc3BlYWtlcjogJ0ludGVydmlld2VyJyxcbiAgICB0ZXh0OiAnRG8geW91IGhhdmUgYW55IHF1ZXN0aW9ucyB5b3Ugd2FudCB0byBhc2s/JyxcbiAgICB5b3VzZWZQb3NlOiAnc2VhdGVkX25ldXRyYWwnLFxuICAgIGludGVydmlld2VyUG9zZTogJ3NlYXRlZF9uZXV0cmFsJyxcbiAgfSxcbiAge1xuICAgIGlkOiAnYTNfMDUnLFxuICAgIHNwZWFrZXI6ICdZb3VzZWYnLFxuICAgIHRleHQ6ICdZZXMsIGFjdHVhbGx5LiBXaGF0IGRvIHlvdSB0aGluayBvZiBhbGwgdGhpcz8nLFxuICAgIHlvdXNlZlBvc2U6ICdzZWF0ZWRfdGhpbmtpbmcnLFxuICAgIGludGVydmlld2VyUG9zZTogJ3NlYXRlZF9uZXV0cmFsJyxcbiAgfSxcbiAge1xuICAgIGlkOiAnYTNfMDYnLFxuICAgIHNwZWFrZXI6ICdJbnRlcnZpZXdlcicsXG4gICAgdGV4dDogJ1dlbGwsIHlvdSBzaG93ZWQgcmVhbCBwb3RlbnRpYWwgaW4gdGhlIGJlZy0nLFxuICAgIHlvdXNlZlBvc2U6ICdzZWF0ZWRfbmV1dHJhbCcsXG4gICAgaW50ZXJ2aWV3ZXJQb3NlOiAnc2VhdGVkX2FtdXNlZCcsXG4gIH0sXG4gIHtcbiAgICBpZDogJ2EzXzA3JyxcbiAgICBzcGVha2VyOiAnWW91c2VmJyxcbiAgICB0ZXh0OiBcIkkgd2Fzbid0IHRhbGtpbmcgdG8geW91LlwiLFxuICAgIHlvdXNlZlBvc2U6ICdmYWNpbmdfY2FtZXJhJyxcbiAgICBpbnRlcnZpZXdlclBvc2U6ICdzZWF0ZWRfbmV1dHJhbCcsXG4gIH0sXG4gIHtcbiAgICBpZDogJ2EzXzA4JyxcbiAgICBzcGVha2VyOiAnSW50ZXJ2aWV3ZXInLFxuICAgIHRleHQ6ICdTb3JyeT8hJyxcbiAgICB5b3VzZWZQb3NlOiAnZmFjaW5nX2NhbWVyYScsXG4gICAgaW50ZXJ2aWV3ZXJQb3NlOiAnc2VhdGVkX3N1cnByaXNlZCcsXG4gICAgZXZlbnQ6ICdzdGFydF9maW5hbF96b29tJyxcbiAgfSxcbl07XG5cbmV4cG9ydCBjb25zdCBGSU5BTF9MSU5FOiBTY3JpcHRMaW5lID0ge1xuICBpZDogJ2EzX2ZpbmFsJyxcbiAgc3BlYWtlcjogJ1lvdXNlZicsXG4gIHRleHQ6ICdXaGF0IGRvICoqWU9VKiogdGhpbmsgb2YgYWxsIHRoaXMsIEVuZ3k/JyxcbiAgeW91c2VmUG9zZTogJ2ZhY2luZ19jYW1lcmEnLFxuICBpbnRlcnZpZXdlclBvc2U6ICdzZWF0ZWRfc3VycHJpc2VkJyxcbn07XG4iLCAiaW1wb3J0IHsgUEFMIH0gZnJvbSAnLi9wYWxldHRlJztcbmltcG9ydCB7IEludGVydmlld2VyUG9zZSwgWW91c2VmUG9zZSB9IGZyb20gJy4vdHlwZXMnO1xuXG4vKipcbiAqIFBpeGVsLWV4YWN0IGNoYXJhY3RlciBzcHJpdGVzIHJlY3JlYXRlZCBkaXJlY3RseSBmcm9tIFN0eWxlX3BhZ2UtMi5wbmdcbiAqIG9uIHRyYW5zcGFyZW50IGJhY2tncm91bmRzLCB1c2luZyB0aGUgZXhhY3QgZmxhdCBwYWxldHRlIGNvbG9ycy5cbiAqIEFsbCBzcHJpdGVzIGxpdmUgb24gdGhlIHNhbWUgMToxIHBpeGVsIGdyaWQgKG5vIG1peGVkIHBpeGVsIHNpemVzLCBubyByb3RhdGlvbikuXG4gKi9cblxudHlwZSBDb2xvck1hcCA9IFJlY29yZDxzdHJpbmcsIHN0cmluZz47XG5cbmNvbnN0IFlPVVNFRl9DT0xPUlM6IENvbG9yTWFwID0ge1xuICBLOiBQQUwueUhhaXJTaGFkb3csIC8vICMwYzBmMWMgb3V0bGluZSAmIGhhaXIgc2hhZG93XG4gIEg6IFBBTC55SGFpciwgICAgICAgLy8gIzE1MWEyZSBzcGlreSBuYXZ5LWJsYWNrIGhhaXJcbiAgUzogUEFMLnlTa2luLCAgICAgICAvLyAjZThhODcwIHdhcm0gdGFuIHNraW5cbiAgczogUEFMLnlTa2luU2hhZGUsICAvLyAjYzg4NDVhIHNraW4gc2hhZGVcbiAgRDogUEFMLnlIb29kaWUsICAgICAvLyAjMWMxYzFlIGJsYWNrIGhvb2RpZVxuICBkOiBQQUwueUhvb2RpZUxpZ2h0LC8vIHN1YnRsZSBob29kaWUgZm9sZFxuICBKOiBQQUwueUplYW5zLCAgICAgIC8vICMzYTVmOWEgYmx1ZSBqZWFuc1xuICBqOiBQQUwueUplYW5zU2hhZGUsIC8vICMyYTQ2NzMgamVhbnMgc2hhZGVcbiAgQjogUEFMLnlTaG9lcywgICAgICAvLyAjM2EyYTIyIGRhcmsgYnJvd24gc2hvZXNcbiAgVzogUEFMLnRleHRDcmVhbSwgICAvLyBleWUgd2hpdGUgLyBnbGludFxuICBDOiBQQUwuY3lhbiwgICAgICAgIC8vIHN3ZWF0IHBpeGVsXG4gIFk6IFBBTC5zcGVha2VyVGFnLCAgLy8gY29taWMgc3RhcnNcbiAgUjogUEFMLm1hZ2VudGEsICAgICAvLyBwaW5nLXBvbmcgcGFkZGxlIHJ1YmJlclxuICBQOiBQQUwudGFibGVMaWdodCwgIC8vIHBhZGRsZSBoYW5kbGVcbn07XG5cbmNvbnN0IElOVEVSVklFV0VSX0NPTE9SUzogQ29sb3JNYXAgPSB7XG4gIEs6IFBBTC5pT3V0bGluZSwgICAgLy8gIzE0MGUxMCBkYXJrIG91dGxpbmVcbiAgSDogUEFMLmlIYWlyLCAgICAgICAvLyAjMmIxZjFmIGRhcmsgYnJvd24gaGFpclxuICBoOiBQQUwuaUhhaXJMaWdodCwgIC8vICM0YTM0MzAgaGFpciBoaWdobGlnaHRcbiAgUzogUEFMLmlTa2luLCAgICAgICAvLyAjZjBhODcwIGZhaXIgc2tpblxuICBzOiBQQUwuaVNraW5TaGFkZSwgIC8vICNkNThhNWMgc2tpbiBzaGFkZVxuICBHOiBQQUwuaVNoaXJ0LCAgICAgIC8vICM3Mjg0M2Ygb2xpdmUgZ3JlZW4gdC1zaGlydFxuICBnOiBQQUwuaVNoaXJ0U2hhZGUsIC8vICM1NTYzMzAgc2hpcnQgc2hhZGVcbiAgVDogUEFMLmlUcm91c2VycywgICAvLyAjMmE0NTZhIG5hdnkgdHJvdXNlcnNcbiAgQjogUEFMLmlTaG9lcywgICAgICAvLyAjNmIzZjI2IGJyb3duIHNob2VzXG4gIFc6IFBBTC50ZXh0Q3JlYW0sICAgLy8gZXllIHdoaXRlIC8gcGVuXG4gIFI6IFBBTC50ZWFsQWNjZW50LCAgLy8gcGFkZGxlIHJ1YmJlclxuICBQOiBQQUwudGFibGVMaWdodCwgIC8vIHBhZGRsZSBoYW5kbGVcbn07XG5cbmZ1bmN0aW9uIHJlbmRlckdyaWQoZ3JpZDogc3RyaW5nW10sIGNvbG9yczogQ29sb3JNYXAsIGZsaXBYID0gZmFsc2UpOiBIVE1MQ2FudmFzRWxlbWVudCB7XG4gIGNvbnN0IGggPSBncmlkLmxlbmd0aDtcbiAgY29uc3QgdyA9IGdyaWRbMF0ubGVuZ3RoO1xuICBjb25zdCBjID0gZG9jdW1lbnQuY3JlYXRlRWxlbWVudCgnY2FudmFzJyk7XG4gIGMud2lkdGggPSB3O1xuICBjLmhlaWdodCA9IGg7XG4gIGNvbnN0IGN0eCA9IGMuZ2V0Q29udGV4dCgnMmQnKSE7XG4gIGN0eC5pbWFnZVNtb290aGluZ0VuYWJsZWQgPSBmYWxzZTtcbiAgZm9yIChsZXQgeSA9IDA7IHkgPCBoOyB5KyspIHtcbiAgICBjb25zdCByb3cgPSBncmlkW3ldO1xuICAgIGZvciAobGV0IHggPSAwOyB4IDwgdzsgeCsrKSB7XG4gICAgICBjb25zdCBjaCA9IHJvd1t4XTtcbiAgICAgIGlmIChjaCA9PT0gJy4nIHx8IGNoID09PSAnICcpIGNvbnRpbnVlO1xuICAgICAgY29uc3QgY29sID0gY29sb3JzW2NoXTtcbiAgICAgIGlmICghY29sKSBjb250aW51ZTtcbiAgICAgIGN0eC5maWxsU3R5bGUgPSBjb2w7XG4gICAgICBjb25zdCBkeCA9IGZsaXBYID8gdyAtIDEgLSB4IDogeDtcbiAgICAgIGN0eC5maWxsUmVjdChkeCwgeSwgMSwgMSk7XG4gICAgfVxuICB9XG4gIHJldHVybiBjO1xufVxuXG4vLyA9PT0gWU9VU0VGIFNQUklURVMgKDEzeDE5IGJhc2UgcmVmZXJlbmNlIGZyb20gU3R5bGVfcGFnZS0yLnBuZykgPT09XG5cbmNvbnN0IFlPVVNFRl9TVEFORElOR19CQVNFID0gW1xuICAnLi4uLi4uSy4uLi4uLicsXG4gICcuLi5LS0tISy4uLi4uJyxcbiAgJy5LS0hISEtLSEtLLi4nLFxuICAnLktISEhISEhIS0hLLicsXG4gICdLS0tISEhISEhIS0suJyxcbiAgJ0tISEtISEtISEhIS0snLFxuICAnS0hLc0tIS3NLSEtLSycsXG4gICcuS0tzc0tLc3NLS0suJyxcbiAgJy5LS1NTU1NTS1NTSy4nLFxuICAnLi5LU0hIU1NIS0suLicsXG4gICcuLktIU1NISEtLLi4uJyxcbiAgJy4uLktISEhLREsuLi4nLFxuICAnLi5LRERzRERESy4uLicsXG4gICcuS0REREREZERESy4uJyxcbiAgJy5LREtERERES0RLLi4nLFxuICAnLktTS0RERERLU0suLicsXG4gICcuLktLakpKSkpLLi4uJyxcbiAgJy4uLktKSy5LampLLi4nLFxuICAnLi4uS0JLLktCSy4uLicsXG5dO1xuXG5jb25zdCBZT1VTRUZfV0FMSzEgPSBbXG4gICcuLi4uLi5LLi4uLi4uJyxcbiAgJy4uLktLS0hLLi4uLi4nLFxuICAnLktLSEhIS0tIS0suLicsXG4gICcuS0hISEhISEhLSEsuJyxcbiAgJ0tLS0hISEhISEhLSy4nLFxuICAnS0hIS0hIS0hISEhLSycsXG4gICdLSEtzS0hLc0tIS0tLJyxcbiAgJy5LS3NzS0tzc0tLSy4nLFxuICAnLktLU1NTU1NLU1NLLicsXG4gICcuLktTSEhTU0hLSy4uJyxcbiAgJy4uS0hTU0hIS0suLi4nLFxuICAnLi4uS0hISEtESy4uLicsXG4gICcuLktERHNERERLLi4uJyxcbiAgJy5LRERERERkRERLLi4nLFxuICAnS0RLRERERERES0RLLicsXG4gICdLU0tERERERERLU0suJyxcbiAgJy4uS0tqSkpKSksuLi4nLFxuICAnLi5LSksuLi5LampLLicsXG4gICcuLktCSy4uLktCSy4uJyxcbl07XG5cbmNvbnN0IFlPVVNFRl9XQUxLMiA9IFtcbiAgJy4uLi4uLksuLi4uLi4nLFxuICAnLi4uS0tLSEsuLi4uLicsXG4gICcuS0tISEhLS0hLSy4uJyxcbiAgJy5LSEhISEhISEtISy4nLFxuICAnS0tLSEhISEhISEtLLicsXG4gICdLSEhLSEhLSEhISEtLJyxcbiAgJ0tIS3NLSEtzS0hLS0snLFxuICAnLktLc3NLS3NzS0tLLicsXG4gICcuS0tTU1NTU0tTU0suJyxcbiAgJy4uS1NISFNTSEtLLi4nLFxuICAnLi5LSFNTSEhLSy4uLicsXG4gICcuLi5LSEhIS0RLLi4uJyxcbiAgJy4uS0REc0REREsuLi4nLFxuICAnLktERERERGREREsuLicsXG4gICcuLktES0RES0RLLi4uJyxcbiAgJy4uS1NLRERLU0suLi4nLFxuICAnLi5LS2pKSkpKSy4uLicsXG4gICcuLktqai4uLktKSy4uJyxcbiAgJy4uS0JLLi4uS0JLLi4nLFxuXTtcblxuLy8gU2VhdGVkIHNpZGUgdmlldyAoZmFjaW5nIExFRlQgdG93YXJkIEludGVydmlld2VyKVxuY29uc3QgWU9VU0VGX1NFQVRFRF9CQVNFID0gW1xuICAnLi4uLi4uSy4uLi4uLicsXG4gICcuLi5LS0tISy4uLi4uJyxcbiAgJy5LS0hISEtLSEtLLi4nLFxuICAnLktISEhISEhIS0hLLicsXG4gICdLS0tISEhISEhIS0suJyxcbiAgJ0tISEtISEtISEhIS0snLFxuICAnS0hLc0tIS3NLSEtLSycsXG4gICcuS0tzc0tLc3NLS0suJyxcbiAgJy5LS1NTU1NTS1NTSy4nLFxuICAnLi5LU0hIU1NIS0suLicsXG4gICcuLktIU1NISEtLLi4uJyxcbiAgJy4uLktISEhLREsuLi4nLFxuICAnLi5LRERzRERESy4uLicsXG4gICcuS0REREREZERESy4uJyxcbiAgJy5LREtERERES0RLLi4nLFxuICAnLktTS0RERERLU0suLicsXG4gICcuLktLakpKSkpLLi4uJyxcbiAgJy4uS0pKampqSy4uLi4nLFxuICAnLi5LQksuLi4uLi4uLicsXG5dO1xuXG5jb25zdCBZT1VTRUZfU0VBVEVEX0JMSU5LID0gW1xuICAnLi4uLi4uSy4uLi4uLicsXG4gICcuLi5LS0tISy4uLi4uJyxcbiAgJy5LS0hISEtLSEtLLi4nLFxuICAnLktISEhISEhIS0hLLicsXG4gICdLS0tISEhISEhIS0suJyxcbiAgJ0tISEtISEtISEhIS0snLFxuICAnS0hLc0tIS3NLSEtLSycsXG4gICcuS0tzc1NTc3NLS0suJyxcbiAgJy5LS1NTU1NTS1NTSy4nLFxuICAnLi5LU0hIU1NIS0suLicsXG4gICcuLktIU1NISEtLLi4uJyxcbiAgJy4uLktISEhLREsuLi4nLFxuICAnLi5LRERzRERESy4uLicsXG4gICcuS0REREREZERESy4uJyxcbiAgJy5LREtERERES0RLLi4nLFxuICAnLktTS0RERERLU0suLicsXG4gICcuLktLakpKSkpLLi4uJyxcbiAgJy4uS0pKampqSy4uLi4nLFxuICAnLi5LQksuLi4uLi4uLicsXG5dO1xuXG5jb25zdCBZT1VTRUZfU0VBVEVEX1RBTEsgPSBbXG4gICcuLi4uLi5LLi4uLi4uJyxcbiAgJy4uLktLS0hLLi4uLi4nLFxuICAnLktLSEhIS0tIS0suLicsXG4gICcuS0hISEhISEhLSEsuJyxcbiAgJ0tLS0hISEhISEhLSy4nLFxuICAnS0hIS0hIS0hISEhLSycsXG4gICdLSEtzS0hLc0tIS0tLJyxcbiAgJy5LS3NzS0tzc0tLSy4nLFxuICAnLktLU1NTU1NLU1NLLicsXG4gICcuLktTSEtLU0hLSy4uJyxcbiAgJy4uS0hzS0hIS0suLi4nLFxuICAnLi4uS0hISEtESy4uLicsXG4gICcuLktERHNERERLLi4uJyxcbiAgJy5LRERERERkRERLLi4nLFxuICAnLktES0RERERLREsuLicsXG4gICcuS1NLREREREtTSy4uJyxcbiAgJy4uS0tqSkpKSksuLi4nLFxuICAnLi5LSkpqampLLi4uLicsXG4gICcuLktCSy4uLi4uLi4uJyxcbl07XG5cbi8vIFRoaW5raW5nOiBjbGVhbiBmYWNlIHdpdGhvdXQgYWRkZWQgZXllc1xuY29uc3QgWU9VU0VGX1NFQVRFRF9USElOS0lORyA9IFtcbiAgJy4uLi4uLksuLi4uLi4nLFxuICAnLi4uS0tLSEsuLi4uLicsXG4gICcuS0tISEhLS0hLSy4uJyxcbiAgJy5LSEhISEhISEtISy4nLFxuICAnS0tLSEhISEhISEtLLicsXG4gICdLSEhLSEhLSEhISEtLJyxcbiAgJ0tIS3NLSEtzS0hLS0snLFxuICAnLktLc3NLS3NzS0tLLicsXG4gICcuS0tTU1NTU0tTU0suJyxcbiAgJy4uS1NISFNTU0tLLi4nLFxuICAnLi5LSFNTSEhLSy4uLicsXG4gICcuLi5LSEhIS0RLLi4uJyxcbiAgJy4uS0REc0REREsuLi4nLFxuICAnLktERERERGREREsuLicsXG4gICcuS0RLREREREtESy4uJyxcbiAgJy5LU0tERERES1NLLi4nLFxuICAnLi5LS2pKSkpKSy4uLicsXG4gICcuLktKSmpqaksuLi4uJyxcbiAgJy4uS0JLLi4uLi4uLi4nLFxuXTtcblxuLy8gRmx1c3RlcmVkOiBjbGVhbiBmYWNlIHdpdGhvdXQgYWRkZWQgZXllc1xuY29uc3QgWU9VU0VGX1NFQVRFRF9GTFVTVEVSRUQgPSBbXG4gICcuLi4uLi5LLi4uLi4uJyxcbiAgJy4uLktLS0hLLi4uLi4nLFxuICAnLktLSEhIS0tIS0suLicsXG4gICcuS0hISEhISEhLSEsuJyxcbiAgJ0tLS0hISEhISEhLSy4nLFxuICAnS0hIS0hIS0hISEhLSycsXG4gICdLSEtzS0hLc0tIS0tLJyxcbiAgJy5LS3NzS0tzc0tLSy4nLFxuICAnLktLU1NTU1NLU1NLLicsXG4gICcuLktTSEhTU0hLSy4uJyxcbiAgJy4uS0hTU0hIS0suLi4nLFxuICAnLi4uS0hISEtESy4uLicsXG4gICcuLktERHNERERLLi4uJyxcbiAgJy5LRERERERkRERLLi4nLFxuICAnLktES0RERERLREsuLicsXG4gICcuS1NLREREREtTSy4uJyxcbiAgJy4uS0tqSkpKSksuLi4nLFxuICAnLi5LSkpqampLLi4uLicsXG4gICcuLktCSy4uLi4uLi4uJyxcbl07XG5cbi8vIE1pZC1haXIgZmx5aW5nIG91dCBvZiBjaGFpciAoc2VwYXJhdGUgdW5yb3RhdGVkIHBpeGVsIGZyYW1lISlcbmNvbnN0IFlPVVNFRl9NSURfQUlSID0gW1xuICAnLi4uLi5LLi4uLi4uLicsXG4gICcuLi5LS0hLLi4uLi4uJyxcbiAgJy5LS0hISEtLSEsuLi4nLFxuICAnLktISEhISEhIS0suLicsXG4gICdLS0tISEhISEhISy4uJyxcbiAgJ0tISEtISEtISEhLLi4nLFxuICAnS0hLc0tIS3NLSEsuLicsXG4gICcuS0tzc0tLc3NLSy4uJyxcbiAgJy5LU0tTU1NTS0RLLi4nLFxuICAnS1NLLktISEhLU0RLLicsXG4gICcuSy4uS0RERERLSy4uJyxcbiAgJy4uLi5LRERkRERLLi4nLFxuICAnLi4uLktERERESy4uLicsXG4gICcuLi5LSkpKSkpLLi4uJyxcbiAgJy4uS2pqLi5LSksuLi4nLFxuICAnLktCSy4uLi5LQksuLicsXG4gICcuLi4uLi4uLi4uLi4uJyxcbiAgJy4uLi4uLi4uLi4uLi4nLFxuICAnLi4uLi4uLi4uLi4uLicsXG5dO1xuXG4vLyBNb29uIHBpbmctcG9uZyByZWFkeSAoZmFjaW5nIGxlZnQsIGhvbGRpbmcgcGFkZGxlKVxuY29uc3QgWU9VU0VGX1BQX1JFQURZID0gW1xuICAnLi4uLi4uLksuLi4uLicsXG4gICcuLi4uS0tLSEsuLi4uJyxcbiAgJy4uS0tISEhLS0hLSy4nLFxuICAnLi5LSEhISEhISEtISycsXG4gICcuS0tLSEhISEhISEtLJyxcbiAgJy5LSEhLSEhLSEhISEsnLFxuICAnLktIS3NLSEtzS0hLSycsXG4gICcuLktLc3NLS3NzS0tLJyxcbiAgJy4uS0tTU1NTU0tTU0snLFxuICAnLi4uS1NISFNTSEtLLicsXG4gICcuUlIuS0hTU0hIS0suJyxcbiAgJ1JSUlIuS0hISEtESy4nLFxuICAnLlJSUEtERHNERERLLicsXG4gICcuLktTRERERGREREsuJyxcbiAgJy4uLktEREREREtESy4nLFxuICAnLi4uLktERERES1NLLicsXG4gICcuLi4uS0pKSkpqS0suJyxcbiAgJy4uLi5LamouS0pLLi4nLFxuICAnLi4uLktCSy5LQksuLicsXG5dO1xuXG4vLyBNb29uIHBpbmctcG9uZyBzd2luZyAoYXJtIGV4dGVuZGVkIGxlZnQgd2l0aCBwYWRkbGUpXG5jb25zdCBZT1VTRUZfUFBfU1dJTkcgPSBbXG4gICcuLi4uLi4uSy4uLi4uJyxcbiAgJy4uLi5LS0tISy4uLi4nLFxuICAnLi5LS0hISEtLSEtLLicsXG4gICcuLktISEhISEhIS0hLJyxcbiAgJy5LS0tISEhISEhIS0snLFxuICAnLktISEtISEtISEhISycsXG4gICcuS0hLc0tIS3NLSEtLJyxcbiAgJy4uS0tzc0tLc3NLS0snLFxuICAnLi5LS1NTU1NTS1NTSycsXG4gICdSUi4uS1NISFNTSEtLJyxcbiAgJ1JSUlJLSFNTSEhLSy4nLFxuICAnUlJQS0tISEhLREsuLicsXG4gICcuLlNLRERzRERESy4uJyxcbiAgJy4uLktEREREZERESy4nLFxuICAnLi4uLktERERES0RLLicsXG4gICcuLi4uS0RERERLU0suJyxcbiAgJy4uLktKSkpKaktLLi4nLFxuICAnLi4uS2pqLi5LSksuLicsXG4gICcuLi5LQksuLktCSy4uJyxcbl07XG5cbi8vIENvbWljIGhpdDogaGVhZCBzbmFwcGVkIGJhY2tcbmNvbnN0IFlPVVNFRl9ISVRfU05BUCA9IFtcbiAgJy4uLi4uLi4uSy4uLi4nLFxuICAnLi4uLi5LS0tISy4uLicsXG4gICcuLi5LS0hISEtLSEsuJyxcbiAgJy4uLktISEhISEhIS0snLFxuICAnLi5LS0tISEhISEhISycsXG4gICcuLktISEtISEtISEhLJyxcbiAgJy4uS0hLc0tIS3NLSEsnLFxuICAnLi4uS0tzc0tLc3NLSycsXG4gICcuLi5LS1NTU1NTS1NLJyxcbiAgJy4uLktTSEhTU0hLSy4nLFxuICAnLi5LREtIU1NISEsuLicsXG4gICcuS1NLS0REc0RESy4uJyxcbiAgJy4uS0tEREREZERESy4nLFxuICAnLi4uS0RERERES0RLLicsXG4gICcuLi5LSkpKSmpLU0suJyxcbiAgJy4uLktqai4uS0pLLi4nLFxuICAnLi4uS0JLLi5LQksuLicsXG4gICcuLi4uLi4uLi4uLi4uJyxcbiAgJy4uLi4uLi4uLi4uLi4nLFxuXTtcblxuLy8gQ29taWMgZmxhdCBvbiB0aGUgdGFibGUgKGhvcml6b250YWwgc3ByaXRlLCBzZXBhcmF0ZSB1bnJvdGF0ZWQgcGl4ZWwgZnJhbWUhKVxuY29uc3QgWU9VU0VGX0hJVF9GTEFUID0gW1xuICAnLi4uLlkuLi4uLlkuLi4uLi4uLi4uJyxcbiAgJy4uLi4uLi5ZLi4uLi4uLi4uLi4uLicsXG4gICcuLi4uLi4uLi4uLi5LS0tLLi4uLi4nLFxuICAnLi4uLktLS0tLS0tLSEhISEtLLi4uJyxcbiAgJy4uS0tKSkpKREREREhIU1NISEsuLicsXG4gICcuS0JLampqRERERERzU1NTc0hISy4nLFxuICAnLi5LS0tLS0tERERERFNTU1NISEsuJyxcbiAgJy4uLi4uLi4uS0tLS0tLSEhISEsuLicsXG4gICcuLi4uLi4uLi4uLi4uLktLS0suLi4nLFxuXTtcblxuLy8gRmFjaW5nIGNhbWVyYSAob3JpZ2luYWwgY2xlYW4gYmFzZSBmYWNlLCBubyBhZGRlZCBleWVzKVxuY29uc3QgWU9VU0VGX0ZBQ0lOR19DQU1FUkEgPSBbXG4gICcuLi4uLi5LLi4uLi4uJyxcbiAgJy4uLi4uS0hLS0suLi4nLFxuICAnLi5LS0tIS0hISEtLLicsXG4gICcuS0hLSEhISEhISEsuJyxcbiAgJy5LS0hISEhISEhLS0snLFxuICAnS0tISEhIS0hIS0hISycsXG4gICdLSEtLSEtzSEtzS0hLJyxcbiAgJy5LS0tLc3NLc3NLSy4nLFxuICAnLktLU0tTU1NTU0tLLicsXG4gICcuLktzSFNTSEhTSy4uJyxcbiAgJy4uLktLSEhTU0hLLi4nLFxuICAnLi4uS0RLSEhISy4uLicsXG4gICcuLi5LREREc0RESy4uJyxcbiAgJy4uS0REZERERERESy4nLFxuICAnLi5LREtERERES0RLLicsXG4gICcuLktTS0RERERLU0suJyxcbiAgJy4uLktKSkpKaktLLi4nLFxuICAnLi4uS2pqLktKSy4uLicsXG4gICcuLi5LQksuS0JLLi4uJyxcbl07XG5cbmNvbnN0IFlPVVNFRl9GQUNJTkdfQ0FNRVJBX1RBTEsgPSBbXG4gICcuLi4uLi5LLi4uLi4uJyxcbiAgJy4uLi4uS0hLS0suLi4nLFxuICAnLi5LS0tIS0hISEtLLicsXG4gICcuS0hLSEhISEhISEsuJyxcbiAgJy5LS0hISEhISEhLS0snLFxuICAnS0tISEhIS0hIS0hISycsXG4gICdLSEtLSEtzSEtzS0hLJyxcbiAgJy5LS0tLc3NLc3NLSy4nLFxuICAnLktLU0tTU1NTU0tLLicsXG4gICcuLktzSFNTSEhTSy4uJyxcbiAgJy4uLktLSEhTU0hLLi4nLFxuICAnLi4uS0RLSEhISy4uLicsXG4gICcuLi5LREREc0RESy4uJyxcbiAgJy4uS0REZERERERESy4nLFxuICAnLi5LREtERERES0RLLicsXG4gICcuLktTS0RERERLU0suJyxcbiAgJy4uLktKSkpKaktLLi4nLFxuICAnLi4uS2pqLktKSy4uLicsXG4gICcuLi5LQksuS0JLLi4uJyxcbl07XG5cbi8vID09PSBJTlRFUlZJRVdFUiBTUFJJVEVTICgxMngxOCBiYXNlIHJlZmVyZW5jZSBmcm9tIFN0eWxlX3BhZ2UtMi5wbmcpID09PVxuXG5jb25zdCBJTlRFUlZJRVdFUl9TRUFURURfQkFTRSA9IFtcbiAgJy4uLi5LS0tLSy4uLicsXG4gICcuLi5LSEhISEhLLi4nLFxuICAnLi5LaEhISEhISEsuJyxcbiAgJy5LSGhoSEhISEhoSycsXG4gICcuS0hISGhISHNISEsnLFxuICAnLktISEhISHNTc0hLJyxcbiAgJy5LSEhISHNTU1NISycsXG4gICdLSEhTSFNLU1NLSEsnLFxuICAnS0hIc1NTU1NTU0suJyxcbiAgJ0tISEhzU1NzU1NLLicsXG4gICcuS0hIS0tzc0tLLi4nLFxuICAnLi5LS2dHU1NHZ0suJyxcbiAgJy4uS2dHR0dHR0dnSycsXG4gICcuLktTS0dHR0dLU0snLFxuICAnLi5LU0tnR0dHS1NLJyxcbiAgJy4uLktIVFRUVEtLLicsXG4gICcuLi5LSFRUVFRLLi4nLFxuICAnLi4uLi5LQksuLi4uJyxcbl07XG5cbmNvbnN0IElOVEVSVklFV0VSX1NFQVRFRF9CTElOSyA9IFtcbiAgJy4uLi5LS0tLSy4uLicsXG4gICcuLi5LSEhISEhLLi4nLFxuICAnLi5LaEhISEhISEsuJyxcbiAgJy5LSGhoSEhISEhoSycsXG4gICcuS0hISGhISHNISEsnLFxuICAnLktISEhISHNTc0hLJyxcbiAgJy5LSEhISHNTU1NISycsXG4gICdLSEhTSFNzU1NzSEsnLFxuICAnS0hIc1NTU1NTU0suJyxcbiAgJ0tISEhzU1NzU1NLLicsXG4gICcuS0hIS0tzc0tLLi4nLFxuICAnLi5LS2dHU1NHZ0suJyxcbiAgJy4uS2dHR0dHR0dnSycsXG4gICcuLktTS0dHR0dLU0snLFxuICAnLi5LU0tnR0dHS1NLJyxcbiAgJy4uLktIVFRUVEtLLicsXG4gICcuLi5LSFRUVFRLLi4nLFxuICAnLi4uLi5LQksuLi4uJyxcbl07XG5cbmNvbnN0IElOVEVSVklFV0VSX1NFQVRFRF9UQUxLID0gW1xuICAnLi4uLktLS0tLLi4uJyxcbiAgJy4uLktISEhISEsuLicsXG4gICcuLktoSEhISEhISy4nLFxuICAnLktIaGhISEhISGhLJyxcbiAgJy5LSEhIaEhIc0hISycsXG4gICcuS0hISEhIc1NzSEsnLFxuICAnLktISEhIc1NTU0hLJyxcbiAgJ0tISFNIU0tTU0tISycsXG4gICdLSEhzU1NTU1NTSy4nLFxuICAnS0hISHNTS0tTU0suJyxcbiAgJy5LSEhLS3NzS0suLicsXG4gICcuLktLZ0dTU0dnSy4nLFxuICAnLi5LZ0dHR0dHR2dLJyxcbiAgJy4uS1NLR0dHR0tTSycsXG4gICcuLktTS2dHR0dLU0snLFxuICAnLi4uS0hUVFRUS0suJyxcbiAgJy4uLktIVFRUVEsuLicsXG4gICcuLi4uLktCSy4uLi4nLFxuXTtcblxuLy8gQW11c2VkOiBzbWFsbCBzbWlsZSwgb25lIGJyb3cgdXBcbmNvbnN0IElOVEVSVklFV0VSX1NFQVRFRF9BTVVTRUQgPSBbXG4gICcuLi4uS0tLS0suLi4nLFxuICAnLi4uS0hISEhISy4uJyxcbiAgJy4uS2hISEhISEhLLicsXG4gICcuS0hoaEhISEhIaEsnLFxuICAnLktISEhoSEhzSEhLJyxcbiAgJy5LSEhISEhzU0tISycsXG4gICcuS0hISEhzU1NTSEsnLFxuICAnS0hIU0hTS1NTS0hLJyxcbiAgJ0tISHNTU1NTU1NLLicsXG4gICdLSEhIc1NzU1NzSy4nLFxuICAnLktISEtLc3NLSy4uJyxcbiAgJy4uS0tnR1NTR2dLLicsXG4gICcuLktnR0dHR0dHZ0snLFxuICAnLi5LU0tHR0dHS1NLJyxcbiAgJy4uS1NLZ0dHR0tTSycsXG4gICcuLi5LSFRUVFRLSy4nLFxuICAnLi4uS0hUVFRUSy4uJyxcbiAgJy4uLi4uS0JLLi4uLicsXG5dO1xuXG4vLyBTdGVybjogZmxhdCBtb3V0aCwgbGV2ZWwgZXllc1xuY29uc3QgSU5URVJWSUVXRVJfU0VBVEVEX1NURVJOID0gW1xuICAnLi4uLktLS0tLLi4uJyxcbiAgJy4uLktISEhISEsuLicsXG4gICcuLktoSEhISEhISy4nLFxuICAnLktIaGhISEhISGhLJyxcbiAgJy5LSEhIaEhIc0hISycsXG4gICcuS0hISEhIc1NzSEsnLFxuICAnLktISEhIS0tLU0hLJyxcbiAgJ0tISFNIU0tTU0tISycsXG4gICdLSEhzU1NTU1NTSy4nLFxuICAnS0hISHNLS0tTU0suJyxcbiAgJy5LSEhLS3NzS0suLicsXG4gICcuLktLZ0dTU0dnSy4nLFxuICAnLi5LZ0dHR0dHR2dLJyxcbiAgJy4uS1NLR0dHR0tTSycsXG4gICcuLktTS2dHR0dLU0snLFxuICAnLi4uS0hUVFRUS0suJyxcbiAgJy4uLktIVFRUVEsuLicsXG4gICcuLi4uLktCSy4uLi4nLFxuXTtcblxuLy8gU3VycHJpc2VkOiBjbGVhbiBiYXNlIGZhY2Ugd2l0aG91dCBhZGRlZCBleWVzXG5jb25zdCBJTlRFUlZJRVdFUl9TRUFURURfU1VSUFJJU0VEID0gW1xuICAnLi4uLktLS0tLLi4uJyxcbiAgJy4uLktISEhISEsuLicsXG4gICcuLktoSEhISEhISy4nLFxuICAnLktIaGhISEhISGhLJyxcbiAgJy5LSEhIaEhIc0hISycsXG4gICcuS0hISEhIc1NzSEsnLFxuICAnLktISEhIc1NTU0hLJyxcbiAgJ0tISFNIU0tTU0tISycsXG4gICdLSEhzU1NTU1NTSy4nLFxuICAnS0hISHNTU3NTU0suJyxcbiAgJy5LSEhLS3NzS0suLicsXG4gICcuLktLZ0dTU0dnSy4nLFxuICAnLi5LZ0dHR0dHR2dLJyxcbiAgJy4uS1NLR0dHR0tTSycsXG4gICcuLktTS2dHR0dLU0snLFxuICAnLi4uS0hUVFRUS0suJyxcbiAgJy4uLktIVFRUVEsuLicsXG4gICcuLi4uLktCSy4uLi4nLFxuXTtcblxuLy8gV2FpdGluZzogcGVuIHRhcHBpbmcgKDItZnJhbWUgaGFuZCtwZW4gdGFwKVxuY29uc3QgSU5URVJWSUVXRVJfU0VBVEVEX1dBSVRJTkdfQSA9IFtcbiAgJy4uLi5LS0tLSy4uLicsXG4gICcuLi5LSEhISEhLLi4nLFxuICAnLi5LaEhISEhISEsuJyxcbiAgJy5LSGhoSEhISEhoSycsXG4gICcuS0hISGhISHNISEsnLFxuICAnLktISEhISHNTc0hLJyxcbiAgJy5LSEhISHNTU1NISycsXG4gICdLSEhTSFNLU1NLSEsnLFxuICAnS0hIc1NTU1NTU0suJyxcbiAgJ0tISEhzU1NzU1NLLicsXG4gICcuS0hIS0tzc0tLLi4nLFxuICAnLi5LS2dHU1NHZ0suJyxcbiAgJy4uS2dHR0dHR0dnSycsXG4gICcuLktTS0dHR0dLU1cnLFxuICAnLi5LU0tnR0dHS1NLJyxcbiAgJy4uLktIVFRUVEtLLicsXG4gICcuLi5LSFRUVFRLLi4nLFxuICAnLi4uLi5LQksuLi4uJyxcbl07XG5cbmNvbnN0IElOVEVSVklFV0VSX1NFQVRFRF9XQUlUSU5HX0IgPSBbXG4gICcuLi4uS0tLS0suLi4nLFxuICAnLi4uS0hISEhISy4uJyxcbiAgJy4uS2hISEhISEhLLicsXG4gICcuS0hoaEhISEhIaEsnLFxuICAnLktISEhoSEhzSEhLJyxcbiAgJy5LSEhISEhzU3NISycsXG4gICcuS0hISEhzU1NTSEsnLFxuICAnS0hIU0hTS1NTS0hLJyxcbiAgJ0tISHNTU1NTU1NLLicsXG4gICdLSEhIc1NTc1NTSy4nLFxuICAnLktISEtLc3NLSy4uJyxcbiAgJy4uS0tnR1NTR2dLLicsXG4gICcuLktnR0dHR0dHZ0snLFxuICAnLi5LU0tHR0dHS1NLJyxcbiAgJy4uS1NLZ0dHR0tTVycsXG4gICcuLi5LSFRUVFRLSy4nLFxuICAnLi4uS0hUVFRUSy4uJyxcbiAgJy4uLi4uS0JLLi4uLicsXG5dO1xuXG4vLyBNaWQtYWlyIGZseWluZyBvdXQgb2YgY2hhaXJcbmNvbnN0IElOVEVSVklFV0VSX01JRF9BSVIgPSBbXG4gICcuLi4uS0tLS0suLi4nLFxuICAnLi4uS0hISEhISy4uJyxcbiAgJy4uS2hISEhISEhLLicsXG4gICcuS0hoaEhISEhIaEsnLFxuICAnLktISEhoSEhzSEhLJyxcbiAgJy5LSEhISHNTU1NISycsXG4gICdLSEhTSFNLU1NLSEsnLFxuICAnS0hIc1NTU1NTU0suJyxcbiAgJy5LSEhLS3NzS0suLicsXG4gICcuS1NLZ0dTU0dnS1MnLFxuICAnSy5LZ0dHR0dHR2dLJyxcbiAgJy4uS0tHR0dHR0dLLicsXG4gICcuLi5LVFRUVFRLLi4nLFxuICAnLi5LVFQuLi5LVEsuJyxcbiAgJy5LQksuLi4uLktCSycsXG4gICcuLi4uLi4uLi4uLi4nLFxuICAnLi4uLi4uLi4uLi4uJyxcbiAgJy4uLi4uLi4uLi4uLicsXG5dO1xuXG4vLyBNb29uIHBpbmctcG9uZyByZWFkeSAoZmFjaW5nIHJpZ2h0LCBob2xkaW5nIHBhZGRsZSlcbmNvbnN0IElOVEVSVklFV0VSX1BQX1JFQURZID0gW1xuICAnLi4uLktLS0tLLi4uLi4nLFxuICAnLi4uS0hISEhISy4uLi4nLFxuICAnLi5LaEhISEhISEsuLi4nLFxuICAnLktIaGhISEhISGhLLi4nLFxuICAnLktISEhoSEhzSEhLLi4nLFxuICAnLktISEhISHNTc0hLLi4nLFxuICAnLktISEhIc1NTU0hLLi4nLFxuICAnS0hIU0hTS1NTS0hLLi4nLFxuICAnS0hIc1NTU1NTU0suLi4nLFxuICAnS0hISHNTU3NTU0suLi4nLFxuICAnLktISEtLc3NLSy5SUi4nLFxuICAnLi5LS2dHU1NHZ1JSUlInLFxuICAnLi5LZ0dHR0dHR1BSUi4nLFxuICAnLi5LU0tHR0dHS1NLLi4nLFxuICAnLi5LU0tnR0dHS0suLi4nLFxuICAnLi4uS0hUVFRUS0suLi4nLFxuICAnLi4uS0hUS0tUSy4uLi4nLFxuICAnLi4uS0JLLktCSy4uLi4nLFxuXTtcblxuLy8gTW9vbiBwaW5nLXBvbmcgc3dpbmdcbmNvbnN0IElOVEVSVklFV0VSX1BQX1NXSU5HID0gW1xuICAnLi4uLktLS0tLLi4uLi4nLFxuICAnLi4uS0hISEhISy4uLi4nLFxuICAnLi5LaEhISEhISEsuLi4nLFxuICAnLktIaGhISEhISGhLLi4nLFxuICAnLktISEhoSEhzSEhLLi4nLFxuICAnLktISEhISHNTc0hLLi4nLFxuICAnLktISEhIc1NTU0hLLi4nLFxuICAnS0hIU0hTS1NTS0hLLi4nLFxuICAnS0hIc1NTU1NTU0suLi4nLFxuICAnS0hISHNTU3NTU0tSUi4nLFxuICAnLktISEtLc3NLS1JSUlInLFxuICAnLi5LS2dHU1NHZ0tQUlInLFxuICAnLi5LZ0dHR0dHR1NLLi4nLFxuICAnLi5LU0tHR0dHS0suLi4nLFxuICAnLi5LU0tnR0dHS0suLi4nLFxuICAnLi4uS0hUVFRUS0suLi4nLFxuICAnLi4uS0hULktLVEsuLi4nLFxuICAnLi4uS0JLLi5LQksuLi4nLFxuXTtcblxuLy8gPT09IENIT0lDRSBDQVJEIFBJWEVMIElDT05TICgxOHgxNCkgPT09XG5cbmNvbnN0IElDT05fSE9SU0UgPSBbXG4gICcuLi4uLi4uLi4uLlhYLi4uLi4nLFxuICAnLi4uLi4uLi4uLlhYWFguLi4uJyxcbiAgJy4uLi4uLi4uLlhYWFhYWC4uLicsXG4gICcuLi4uLi4uLlhYWC4uWFguLi4nLFxuICAnLi4uLlhYWFhYWFguLi4uLi4uJyxcbiAgJy4uWFhYWFhYWFhYLi4uLi4uLicsXG4gICcuWFhYWFhYWFhYWC4uLi4uLi4nLFxuICAnWFguWFhYWFhYWFguLi4uLi4uJyxcbiAgJ1guLlhYWFhYWFhYLi4uLi4uLicsXG4gICcuLi5YWC4uLi5YWC4uLi4uLi4nLFxuICAnLi4uWFguLi4uWFguLi4uLi4uJyxcbiAgJy4uWFguLi4uLi5YWC4uLi4uLicsXG4gICcuLlguLi4uLi4uWFguLi4uLi4nLFxuICAnLi4uLi4uLi4uLi4uLi4uLi4uJyxcbl07XG5cbmNvbnN0IElDT05fTU9PTl9QUCA9IFtcbiAgJy4uLi4uLlhYWFguLi4uLi4uLicsXG4gICcuLi4uWFhYLi4uLi4uLi4uLi4nLFxuICAnLi4uWFguLi4uLi5PTy4uLi4uJyxcbiAgJy4uWFguLi4uLi4uT08uLi4uLicsXG4gICcuLlhYLi4uLi4uLi4uLi4uLi4nLFxuICAnLi5YWC4uLi4uUlJSUi4uLi4uJyxcbiAgJy4uWFhYLi4uUlJSUlJSLi4uLicsXG4gICcuLi5YWFguLlJSUlJSUi4uLi4nLFxuICAnLi4uLlhYWFguUlJSUi4uLi4uJyxcbiAgJy4uLi4uLlhYWFhQUC4uLi4uLicsXG4gICcuLi4uLi4uLi4uUFAuLi4uLi4nLFxuICAnLi4uLi4uLi4uLlBQLi4uLi4uJyxcbiAgJy4uLi4uLi4uLi4uLi4uLi4uLicsXG4gICcuLi4uLi4uLi4uLi4uLi4uLi4nLFxuXTtcblxuY29uc3QgSUNPTl9GSVNUUyA9IFtcbiAgJy4uLi4uLi4uLi4uLi4uLi4uLicsXG4gICcuLi4uLi4uLi4uLi4uLi4uLi4nLFxuICAnLi5YWFhYLi4uLi4uWFhYWC4uJyxcbiAgJy5YLi4uLlguLi4uWC4uLi5YLicsXG4gICcuWC5YWC5YLi4uLlguWFguWC4nLFxuICAnLlhYWFhYWC4uLi5YWFhYWFguJyxcbiAgJy5YWFhYWFguLi4uWFhYWFhYLicsXG4gICcuLlhYWFguLi4uLi5YWFhYLi4nLFxuICAnLi4uWFguLi4uLi4uLlhYLi4uJyxcbiAgJy4uLlhYLi4uLi4uLi5YWC4uLicsXG4gICcuLi4uLi4uLi4uLi4uLi4uLi4nLFxuICAnLi4uLi4uLi4uLi4uLi4uLi4uJyxcbiAgJy4uLi4uLi4uLi4uLi4uLi4uLicsXG4gICcuLi4uLi4uLi4uLi4uLi4uLi4nLFxuXTtcblxuZXhwb3J0IGludGVyZmFjZSBTcHJpdGVCYW5rIHtcbiAgeW91c2VmOiBSZWNvcmQ8WW91c2VmUG9zZSwgSFRNTENhbnZhc0VsZW1lbnQ+O1xuICB5b3VzZWZCbGluazogSFRNTENhbnZhc0VsZW1lbnQ7XG4gIHlvdXNlZkZhY2luZ1RhbGs6IEhUTUxDYW52YXNFbGVtZW50O1xuICBpbnRlcnZpZXdlcjogUmVjb3JkPEludGVydmlld2VyUG9zZSwgSFRNTENhbnZhc0VsZW1lbnQ+O1xuICBpbnRlcnZpZXdlckJsaW5rOiBIVE1MQ2FudmFzRWxlbWVudDtcbiAgaW50ZXJ2aWV3ZXJXYWl0aW5nQjogSFRNTENhbnZhc0VsZW1lbnQ7XG4gIGljb25Ib3JzZTogSFRNTENhbnZhc0VsZW1lbnQ7XG4gIGljb25Nb29uUFA6IEhUTUxDYW52YXNFbGVtZW50O1xuICBpY29uRmlzdHM6IEhUTUxDYW52YXNFbGVtZW50O1xuICB5b3VzZWZDbG9zZXVwOiAodGFsa2luZzogYm9vbGVhbiwgYmxpbmtpbmc6IGJvb2xlYW4pID0+IEhUTUxDYW52YXNFbGVtZW50O1xufVxuXG4vKipcbiAqIEdlbmVyYXRlcyBZb3VzZWYncyBsYXJnZXIgcGl4ZWwtYXJ0IGNsb3NlLXVwIHBvcnRyYWl0ICg3Nng2NCkgb24gdGhlIGV4YWN0XG4gKiBzYW1lIDMyMHgxODAgcGl4ZWwgZ3JpZCBmb3IgdGhlIEFjdCAzIGZpbmFsIHNsb3cgem9vbS5cbiAqL1xuZnVuY3Rpb24gYnVpbGRZb3VzZWZDbG9zZXVwKHRhbGtpbmc6IGJvb2xlYW4sIGJsaW5raW5nOiBib29sZWFuKTogSFRNTENhbnZhc0VsZW1lbnQge1xuICBjb25zdCB3ID0gNzY7XG4gIGNvbnN0IGggPSA2NDtcbiAgY29uc3QgYyA9IGRvY3VtZW50LmNyZWF0ZUVsZW1lbnQoJ2NhbnZhcycpO1xuICBjLndpZHRoID0gdztcbiAgYy5oZWlnaHQgPSBoO1xuICBjb25zdCBjdHggPSBjLmdldENvbnRleHQoJzJkJykhO1xuICBjdHguaW1hZ2VTbW9vdGhpbmdFbmFibGVkID0gZmFsc2U7XG5cbiAgY29uc3QgcHggPSAoeDogbnVtYmVyLCB5OiBudW1iZXIsIHJ3OiBudW1iZXIsIHJoOiBudW1iZXIsIGNvbDogc3RyaW5nKSA9PiB7XG4gICAgY3R4LmZpbGxTdHlsZSA9IGNvbDtcbiAgICBjdHguZmlsbFJlY3QoeCwgeSwgcncsIHJoKTtcbiAgfTtcblxuICAvLyBIb29kaWUgc2hvdWxkZXJzIChib3R0b20pXG4gIHB4KDgsIDUwLCA2MCwgMTQsIFBBTC55SGFpclNoYWRvdyk7XG4gIHB4KDEwLCA1MSwgNTYsIDEzLCBQQUwueUhvb2RpZSk7XG4gIHB4KDE2LCA1MywgNDQsIDExLCBQQUwueUhvb2RpZSk7XG4gIC8vIFN1YnRsZSBob29kaWUgaG9vZCBjb2xsYXIgJiBzdHJpbmdzXG4gIHB4KDIyLCA0OCwgMzIsIDYsIFBBTC55SGFpclNoYWRvdyk7XG4gIHB4KDI0LCA0OSwgMjgsIDUsIFBBTC55SG9vZGllTGlnaHQpO1xuICBweCgyOCwgNTQsIDIsIDEwLCBQQUwueUhhaXJTaGFkb3cpO1xuICBweCg0NiwgNTQsIDIsIDEwLCBQQUwueUhhaXJTaGFkb3cpO1xuXG4gIC8vIE5lY2tcbiAgcHgoMzEsIDQ1LCAxNCwgNywgUEFMLnlIYWlyU2hhZG93KTtcbiAgcHgoMzIsIDQ1LCAxMiwgNiwgUEFMLnlTa2luU2hhZGUpO1xuXG4gIC8vIFNwaWt5IGRhcmsgbmF2eS1ibGFjayBoYWlyIHNpbGhvdWV0dGUgKGZhaXRoZnVsIHRvIHJlZmVyZW5jZSBzcHJpdGUhKVxuICAvLyBCYWNrIGhhaXIgb3V0bGluZVxuICBweCgxNSwgMTIsIDQ2LCAyNiwgUEFMLnlIYWlyU2hhZG93KTtcbiAgcHgoMTIsIDE4LCA1MiwgMTQsIFBBTC55SGFpclNoYWRvdyk7XG4gIC8vIFRvcCBzcGlrZXNcbiAgcHgoMzQsIDIsIDYsIDgsIFBBTC55SGFpclNoYWRvdyk7XG4gIHB4KDM1LCA0LCA0LCA3LCBQQUwueUhhaXIpO1xuICBweCgyNCwgNSwgOCwgOSwgUEFMLnlIYWlyU2hhZG93KTtcbiAgcHgoMjUsIDcsIDYsIDgsIFBBTC55SGFpcik7XG4gIHB4KDQ0LCA2LCA5LCA5LCBQQUwueUhhaXJTaGFkb3cpO1xuICBweCg0NSwgOCwgNywgOCwgUEFMLnlIYWlyKTtcbiAgcHgoMTcsIDEwLCA4LCA4LCBQQUwueUhhaXJTaGFkb3cpO1xuICBweCgxOCwgMTEsIDcsIDcsIFBBTC55SGFpcik7XG4gIHB4KDUyLCAxMSwgOCwgOCwgUEFMLnlIYWlyU2hhZG93KTtcbiAgcHgoNTIsIDEyLCA3LCA3LCBQQUwueUhhaXIpO1xuICAvLyBNYWluIGhhaXIgbWFzc1xuICBweCgxNywgMTEsIDQyLCAxNCwgUEFMLnlIYWlyKTtcbiAgcHgoMTQsIDE3LCA0OCwgMTIsIFBBTC55SGFpcik7XG5cbiAgLy8gRWFyc1xuICBweCgxOCwgMjksIDQsIDcsIFBBTC55SGFpclNoYWRvdyk7XG4gIHB4KDE5LCAzMCwgMywgNSwgUEFMLnlTa2luU2hhZGUpO1xuICBweCg1NCwgMjksIDQsIDcsIFBBTC55SGFpclNoYWRvdyk7XG4gIHB4KDU0LCAzMCwgMywgNSwgUEFMLnlTa2luU2hhZGUpO1xuXG4gIC8vIEZhY2Ugc2hhcGVcbiAgcHgoMjEsIDIxLCAzNCwgMjUsIFBBTC55SGFpclNoYWRvdyk7XG4gIHB4KDIyLCAyMiwgMzIsIDIzLCBQQUwueVNraW4pO1xuICAvLyBTaWRlIGZhY2Ugc2hhZGluZyAoZGl0aGVyZWQvc3RlcHBlZClcbiAgcHgoMjIsIDI0LCAzLCAxOCwgUEFMLnlTa2luU2hhZGUpO1xuICBweCg1MSwgMjQsIDMsIDE4LCBQQUwueVNraW5TaGFkZSk7XG4gIHB4KDI0LCAyMiwgMjgsIDMsIFBBTC55U2tpblNoYWRlKTtcblxuICAvLyBIYWlyIGJhbmdzIGZhbGxpbmcgb3ZlciBmb3JlaGVhZFxuICBweCgyMSwgMTgsIDM0LCA2LCBQQUwueUhhaXIpO1xuICBweCgyMiwgMjIsIDcsIDQsIFBBTC55SGFpcik7XG4gIHB4KDMyLCAyMiwgNiwgMywgUEFMLnlIYWlyKTtcbiAgcHgoNDQsIDIyLCA5LCA0LCBQQUwueUhhaXIpO1xuICBweCgyOCwgMjQsIDMsIDIsIFBBTC55SGFpclNoYWRvdyk7XG4gIHB4KDQxLCAyMywgMywgMiwgUEFMLnlIYWlyU2hhZG93KTtcblxuICAvLyBFeWVicm93cyAod2FybSwgY29uZmlkZW50LCByZWxheGVkKVxuICBweCgyNiwgMjcsIDcsIDIsIFBBTC55SGFpclNoYWRvdyk7XG4gIHB4KDQzLCAyNywgNywgMiwgUEFMLnlIYWlyU2hhZG93KTtcblxuICAvLyBFeWVzIGxvb2tpbmcgc3RyYWlnaHQgYXQgdGhlIHZpZXdlclxuICBpZiAoYmxpbmtpbmcpIHtcbiAgICBweCgyNywgMzEsIDYsIDEsIFBBTC55SGFpclNoYWRvdyk7XG4gICAgcHgoNDMsIDMxLCA2LCAxLCBQQUwueUhhaXJTaGFkb3cpO1xuICB9IGVsc2Uge1xuICAgIC8vIExlZnQgZXllXG4gICAgcHgoMjcsIDMwLCA2LCA0LCBQQUwueUhhaXJTaGFkb3cpO1xuICAgIHB4KDI4LCAzMCwgMiwgMiwgUEFMLnRleHRDcmVhbSk7IC8vIHN1YnRsZSBnbGludFxuICAgIHB4KDMwLCAzMSwgMiwgMiwgUEFMLnlIYWlyKTtcbiAgICAvLyBSaWdodCBleWVcbiAgICBweCg0MywgMzAsIDYsIDQsIFBBTC55SGFpclNoYWRvdyk7XG4gICAgcHgoNDQsIDMwLCAyLCAyLCBQQUwudGV4dENyZWFtKTtcbiAgICBweCg0NiwgMzEsIDIsIDIsIFBBTC55SGFpcik7XG4gIH1cblxuICAvLyBOb3NlXG4gIHB4KDM3LCAzMywgMiwgMywgUEFMLnlTa2luU2hhZGUpO1xuXG4gIC8vIEZ1bGwgZGFyayBiZWFyZCBhcm91bmQgdGhlIG1vdXRoIChmYWl0aGZ1bCB0byBTdHlsZV9wYWdlLTIucG5nISlcbiAgcHgoMjIsIDM2LCA0LCA4LCBQQUwueUhhaXIpO1xuICBweCg1MCwgMzYsIDQsIDgsIFBBTC55SGFpcik7XG4gIHB4KDI0LCAzOSwgMjgsIDcsIFBBTC55SGFpcik7XG4gIHB4KDI2LCA0NCwgMjQsIDMsIFBBTC55SGFpclNoYWRvdyk7XG4gIC8vIE11c3RhY2hlXG4gIHB4KDMxLCAzOCwgMTQsIDIsIFBBTC55SGFpclNoYWRvdyk7XG5cbiAgLy8gTW91dGggKHNsaWdodCBzaW5jZXJlIGtub3dpbmcgc21pcmsgLyB0YWxraW5nIG9wZW4pXG4gIGlmICh0YWxraW5nKSB7XG4gICAgcHgoMzQsIDQwLCA4LCAzLCBQQUwueUhhaXJTaGFkb3cpO1xuICAgIHB4KDM1LCA0MSwgNiwgMSwgUEFMLnlTa2luU2hhZGUpO1xuICB9IGVsc2Uge1xuICAgIHB4KDM0LCA0MSwgOCwgMSwgUEFMLnlTa2luU2hhZGUpO1xuICAgIHB4KDQxLCA0MCwgMiwgMSwgUEFMLnlTa2luU2hhZGUpOyAvLyBnZW50bGUgc21pcmsgY29ybmVyXG4gIH1cblxuICByZXR1cm4gYztcbn1cblxuZXhwb3J0IGZ1bmN0aW9uIGNyZWF0ZVNwcml0ZUJhbmsoKTogU3ByaXRlQmFuayB7XG4gIGNvbnN0IGNsb3NldXBJZGxlID0gYnVpbGRZb3VzZWZDbG9zZXVwKGZhbHNlLCBmYWxzZSk7XG4gIGNvbnN0IHlvdXNlZlNlYXRlZEJhc2UgPSByZW5kZXJHcmlkKFlPVVNFRl9TRUFURURfQkFTRSwgWU9VU0VGX0NPTE9SUyk7XG4gIGNvbnN0IHlvdXNlZkZhY2luZ0NhbWVyYSA9IHJlbmRlckdyaWQoWU9VU0VGX0ZBQ0lOR19DQU1FUkEsIFlPVVNFRl9DT0xPUlMpO1xuICBjb25zdCBpbnRlcnZpZXdlclNlYXRlZEJhc2UgPSByZW5kZXJHcmlkKElOVEVSVklFV0VSX1NFQVRFRF9CQVNFLCBJTlRFUlZJRVdFUl9DT0xPUlMpO1xuXG4gIGNvbnN0IGljb25QYWxldHRlOiBDb2xvck1hcCA9IHtcbiAgICBYOiBQQUwudGV4dENyZWFtLFxuICAgIE86IFBBTC5zcGVha2VyVGFnLFxuICAgIFI6IFBBTC5tYWdlbnRhLFxuICAgIFA6IFBBTC50YWJsZUxpZ2h0LFxuICB9O1xuXG4gIHJldHVybiB7XG4gICAgeW91c2VmOiB7XG4gICAgICBzdGFuZGluZzogcmVuZGVyR3JpZChZT1VTRUZfU1RBTkRJTkdfQkFTRSwgWU9VU0VGX0NPTE9SUyksXG4gICAgICB3YWxrMTogcmVuZGVyR3JpZChZT1VTRUZfV0FMSzEsIFlPVVNFRl9DT0xPUlMpLFxuICAgICAgd2FsazI6IHJlbmRlckdyaWQoWU9VU0VGX1dBTEsyLCBZT1VTRUZfQ09MT1JTKSxcbiAgICAgIHNlYXRlZF9uZXV0cmFsOiB5b3VzZWZTZWF0ZWRCYXNlLFxuICAgICAgc2VhdGVkX3RhbGs6IHlvdXNlZlNlYXRlZEJhc2UsXG4gICAgICBzZWF0ZWRfdGhpbmtpbmc6IHlvdXNlZlNlYXRlZEJhc2UsXG4gICAgICBzZWF0ZWRfZmx1c3RlcmVkOiB5b3VzZWZTZWF0ZWRCYXNlLFxuICAgICAgbWlkX2FpcjogcmVuZGVyR3JpZChZT1VTRUZfTUlEX0FJUiwgWU9VU0VGX0NPTE9SUyksXG4gICAgICBwaW5ncG9uZ19yZWFkeTogcmVuZGVyR3JpZChZT1VTRUZfUFBfUkVBRFksIFlPVVNFRl9DT0xPUlMpLFxuICAgICAgcGluZ3Bvbmdfc3dpbmc6IHJlbmRlckdyaWQoWU9VU0VGX1BQX1NXSU5HLCBZT1VTRUZfQ09MT1JTKSxcbiAgICAgIGhpdF9zbmFwOiByZW5kZXJHcmlkKFlPVVNFRl9ISVRfU05BUCwgWU9VU0VGX0NPTE9SUyksXG4gICAgICBoaXRfZmxhdDogcmVuZGVyR3JpZChZT1VTRUZfSElUX0ZMQVQsIFlPVVNFRl9DT0xPUlMpLFxuICAgICAgZmFjaW5nX2NhbWVyYTogeW91c2VmRmFjaW5nQ2FtZXJhLFxuICAgIH0sXG4gICAgeW91c2VmQmxpbms6IHlvdXNlZlNlYXRlZEJhc2UsXG4gICAgeW91c2VmRmFjaW5nVGFsazogeW91c2VmRmFjaW5nQ2FtZXJhLFxuICAgIGludGVydmlld2VyOiB7XG4gICAgICBzZWF0ZWRfbmV1dHJhbDogaW50ZXJ2aWV3ZXJTZWF0ZWRCYXNlLFxuICAgICAgc2VhdGVkX3RhbGs6IGludGVydmlld2VyU2VhdGVkQmFzZSxcbiAgICAgIHNlYXRlZF9hbXVzZWQ6IGludGVydmlld2VyU2VhdGVkQmFzZSxcbiAgICAgIHNlYXRlZF9zdGVybjogaW50ZXJ2aWV3ZXJTZWF0ZWRCYXNlLFxuICAgICAgc2VhdGVkX3N1cnByaXNlZDogaW50ZXJ2aWV3ZXJTZWF0ZWRCYXNlLFxuICAgICAgc2VhdGVkX3dhaXRpbmc6IHJlbmRlckdyaWQoSU5URVJWSUVXRVJfU0VBVEVEX1dBSVRJTkdfQSwgSU5URVJWSUVXRVJfQ09MT1JTKSxcbiAgICAgIG1pZF9haXI6IHJlbmRlckdyaWQoSU5URVJWSUVXRVJfTUlEX0FJUiwgSU5URVJWSUVXRVJfQ09MT1JTKSxcbiAgICAgIHBpbmdwb25nX3JlYWR5OiByZW5kZXJHcmlkKElOVEVSVklFV0VSX1BQX1JFQURZLCBJTlRFUlZJRVdFUl9DT0xPUlMpLFxuICAgICAgcGluZ3Bvbmdfc3dpbmc6IHJlbmRlckdyaWQoSU5URVJWSUVXRVJfUFBfU1dJTkcsIElOVEVSVklFV0VSX0NPTE9SUyksXG4gICAgfSxcbiAgICBpbnRlcnZpZXdlckJsaW5rOiBpbnRlcnZpZXdlclNlYXRlZEJhc2UsXG4gICAgaW50ZXJ2aWV3ZXJXYWl0aW5nQjogcmVuZGVyR3JpZChJTlRFUlZJRVdFUl9TRUFURURfV0FJVElOR19CLCBJTlRFUlZJRVdFUl9DT0xPUlMpLFxuICAgIGljb25Ib3JzZTogcmVuZGVyR3JpZChJQ09OX0hPUlNFLCBpY29uUGFsZXR0ZSksXG4gICAgaWNvbk1vb25QUDogcmVuZGVyR3JpZChJQ09OX01PT05fUFAsIGljb25QYWxldHRlKSxcbiAgICBpY29uRmlzdHM6IHJlbmRlckdyaWQoSUNPTl9GSVNUUywgaWNvblBhbGV0dGUpLFxuICAgIHlvdXNlZkNsb3NldXA6ICgpID0+IGNsb3NldXBJZGxlLFxuICB9O1xufVxuIiwgImltcG9ydCB7IEF1ZGlvRW5naW5lIH0gZnJvbSAnLi9hdWRpbyc7XG5pbXBvcnQgeyBkcmF3UGl4ZWxUZXh0LCBkcmF3V3JhcHBlZFBpeGVsVGV4dCwgcGxhaW5UZXh0TGVuZ3RoLCB3cmFwUGl4ZWxUZXh0IH0gZnJvbSAnLi9mb250JztcbmltcG9ydCB7IEdsaXRjaEVmZmVjdCB9IGZyb20gJy4vZ2xpdGNoJztcbmltcG9ydCB7IFBBTCB9IGZyb20gJy4vcGFsZXR0ZSc7XG5pbXBvcnQgeyBwbGF0Zm9ybSB9IGZyb20gJy4vcGxhdGZvcm0nO1xuaW1wb3J0IHsgTWVldGluZ1Jvb21TY2VuZSB9IGZyb20gJy4vc2NlbmVzL21lZXRpbmdSb29tJztcbmltcG9ydCB7IE1vb25QaW5nUG9uZ1NjZW5lIH0gZnJvbSAnLi9zY2VuZXMvbW9vblBpbmdQb25nJztcbmltcG9ydCB7IEFDVDFfQU5EX0FDVDJfTElORVMsIEFDVDNfTElORVMsIENIT0lDRV9SRVBMSUVTLCBGSU5BTF9MSU5FLCBNT09OX0xJTkVTIH0gZnJvbSAnLi9zY3JpcHQnO1xuaW1wb3J0IHsgY3JlYXRlU3ByaXRlQmFuaywgU3ByaXRlQmFuayB9IGZyb20gJy4vc3ByaXRlcyc7XG5pbXBvcnQgeyBBY3RJZCwgR2FtZVN0YXRlU25hcHNob3QsIEludGVydmlld2VyUG9zZSwgUGhhc2VJZCwgU2NyaXB0TGluZSwgU3BlYWtlciwgWW91c2VmUG9zZSB9IGZyb20gJy4vdHlwZXMnO1xuXG5jb25zdCBJTlRFUk5BTF9XID0gMzIwO1xuY29uc3QgSU5URVJOQUxfSCA9IDE4MDtcblxudHlwZSBDaG9pY2VLZXkgPSAnaG9yc2ViYWNrJyB8ICdtb29uJyB8ICdmaWdodCc7XG5cbmludGVyZmFjZSBDaG9pY2VDYXJkIHtcbiAga2V5OiBDaG9pY2VLZXk7XG4gIGxhYmVsOiBzdHJpbmc7XG4gIHg6IG51bWJlcjtcbiAgeTogbnVtYmVyO1xuICB3OiBudW1iZXI7XG4gIGg6IG51bWJlcjtcbn1cblxuY29uc3QgQ0hPSUNFX0NBUkRTOiBDaG9pY2VDYXJkW10gPSBbXG4gIHsga2V5OiAnaG9yc2ViYWNrJywgbGFiZWw6ICdIT1JTRUJBQ0sgUkFDRScsIHg6IDIwLCB5OiA1NCwgdzogODYsIGg6IDUyIH0sXG4gIHsga2V5OiAnbW9vbicsIGxhYmVsOiAnTU9PTiBQSU5HLVBPTkcnLCB4OiAxMTcsIHk6IDU0LCB3OiA4NiwgaDogNTIgfSxcbiAgeyBrZXk6ICdmaWdodCcsIGxhYmVsOiBcIkxFVCdTIEZJR0hUXCIsIHg6IDIxNCwgeTogNTQsIHc6IDg2LCBoOiA1MiB9LFxuXTtcblxuY2xhc3MgVGhlSW50ZXJ2aWV3R2FtZSB7XG4gIHByaXZhdGUgZGlzcGxheUNhbnZhczogSFRNTENhbnZhc0VsZW1lbnQ7XG4gIHByaXZhdGUgZGlzcGxheUN0eDogQ2FudmFzUmVuZGVyaW5nQ29udGV4dDJEO1xuICBwcml2YXRlIGJ1ZmZlcjogSFRNTENhbnZhc0VsZW1lbnQ7XG4gIHByaXZhdGUgY3R4OiBDYW52YXNSZW5kZXJpbmdDb250ZXh0MkQ7XG5cbiAgcHJpdmF0ZSBzcHJpdGVzOiBTcHJpdGVCYW5rO1xuICBwcml2YXRlIHJvb206IE1lZXRpbmdSb29tU2NlbmU7XG4gIHByaXZhdGUgbW9vbjogTW9vblBpbmdQb25nU2NlbmU7XG4gIHByaXZhdGUgZ2xpdGNoOiBHbGl0Y2hFZmZlY3Q7XG4gIHByaXZhdGUgYXVkaW86IEF1ZGlvRW5naW5lO1xuXG4gIC8vIEdhbWUgc3RhdGVcbiAgcHJpdmF0ZSBwaGFzZTogUGhhc2VJZCA9ICd0aXRsZSc7XG4gIHByaXZhdGUgYWN0OiBBY3RJZCA9IDE7XG4gIHByaXZhdGUgZ2xpdGNoU3RhZ2U6IDAgfCAxIHwgMiB8IDMgPSAwO1xuXG4gIC8vIERpYWxvZ3VlICYgdHlwZXdyaXRlciBzdGF0ZVxuICBwcml2YXRlIGxpbmVJbmRleCA9IDA7XG4gIHByaXZhdGUgY3VycmVudExpbmU6IFNjcmlwdExpbmUgfCBudWxsID0gbnVsbDtcbiAgcHJpdmF0ZSByZXZlYWxlZENoYXJzID0gMDtcbiAgcHJpdmF0ZSBjaGFyVGltZXIgPSAwO1xuICBwcml2YXRlIHJlYWRvbmx5IGNoYXJzUGVyU2VjID0gNDI7XG5cbiAgLy8gQ2hhcmFjdGVyIHN0YXRlcyBpbiBtZWV0aW5nIHJvb20gKGFsaWduZWQgdG8gbGVmdCAmIHJpZ2h0IGNoYWlycyBpbiBvZmZpY2VfYmcucG5nKVxuICBwcml2YXRlIHlvdXNlZlggPSAzMjI7XG4gIHByaXZhdGUgeW91c2VmWSA9IDEwMztcbiAgcHJpdmF0ZSB5b3VzZWZQb3NlOiBZb3VzZWZQb3NlID0gJ3dhbGsxJztcbiAgcHJpdmF0ZSB5b3VzZWZWaXNpYmxlID0gZmFsc2U7XG4gIHByaXZhdGUgc2l0VGltZXIgPSAtMTtcbiAgcHJpdmF0ZSBpbnRlcnZpZXdlclggPSA1NjtcbiAgcHJpdmF0ZSBpbnRlcnZpZXdlclkgPSA5MDtcbiAgcHJpdmF0ZSBpbnRlcnZpZXdlclBvc2U6IEludGVydmlld2VyUG9zZSA9ICdzZWF0ZWRfbmV1dHJhbCc7XG5cbiAgLy8gQmxpbmsgdGltZXJzIChldmVyeSAzIHRvIDUgc2Vjb25kcylcbiAgcHJpdmF0ZSB5QmxpbmtUaW1lciA9IDMuNDtcbiAgcHJpdmF0ZSB5QmxpbmtpbmcgPSBmYWxzZTtcbiAgcHJpdmF0ZSBpQmxpbmtUaW1lciA9IDQuMjtcbiAgcHJpdmF0ZSBpQmxpbmtpbmcgPSBmYWxzZTtcblxuICAvLyBBY3QgMiBjaG9pY2Ugc3RhdGVcbiAgcHJpdmF0ZSByZWZ1c2VkQ2hvaWNlcyA9IG5ldyBTZXQ8Q2hvaWNlS2V5PigpO1xuICBwcml2YXRlIGhvdmVyZWRDaG9pY2U6IENob2ljZUtleSB8IG51bGwgPSBudWxsO1xuICBwcml2YXRlIHNoYWtpbmdDaG9pY2U6IENob2ljZUtleSB8IG51bGwgPSBudWxsO1xuICBwcml2YXRlIHNoYWtlVGltZXIgPSAwO1xuICBwcml2YXRlIHBlbmRpbmdDaG9pY2VBY2NlcHRlZCA9IGZhbHNlO1xuXG4gIC8vIFRyYW5zaXRpb25zICYgdGltZXJzXG4gIHByaXZhdGUgcGhhc2VUaW1lciA9IDA7XG4gIHByaXZhdGUgZmFkZUFscGhhID0gMDsgLy8gMCA9IGNsZWFyLCAxID0gc29saWQgYmxhY2sgKGRpdGhlcmVkISlcbiAgcHJpdmF0ZSB3aXBlUHJvZ3Jlc3MgPSAwOyAvLyAwLi4xIHBpeGVsLWJsb2NrIHdpcGUgaW50byBtb29uXG4gIHByaXZhdGUgem9vbUxldmVsID0gMTsgLy8gV2hvbGUtcGl4ZWwgem9vbSBzdGVwcyAoMSAtPiAyIHpvb21lZCBpbiBhdCBkZXNrKVxuXG4gIC8vIE1vb24gUGluZy1Qb25nIGNhcHRpb24gc3RhdGVcbiAgcHJpdmF0ZSBtb29uTGluZUluZGV4ID0gMDtcbiAgcHJpdmF0ZSBtb29uTGluZVRpbWVyID0gMDtcbiAgcHJpdmF0ZSBtb29uUGF1c2VkV2FpdGluZ0NsaWNrID0gZmFsc2U7XG4gIHByaXZhdGUgbW9vbkNvbWljSGl0VHJpZ2dlcmVkID0gZmFsc2U7XG5cbiAgLy8gSW5wdXQgc3RhdGVcbiAgcHJpdmF0ZSBrZXlzID0gbmV3IFNldDxzdHJpbmc+KCk7XG4gIHByaXZhdGUgcG9pbnRlclggPSAxNjA7XG4gIHByaXZhdGUgcG9pbnRlclkgPSA5MDtcbiAgcHJpdmF0ZSBwb2ludGVyQWN0aXZlID0gZmFsc2U7XG4gIHByaXZhdGUgbGFzdEdhbWVwYWRVcCA9IGZhbHNlO1xuICBwcml2YXRlIGxhc3RHYW1lcGFkRG93biA9IGZhbHNlO1xuICBwcml2YXRlIGxhc3RHYW1lcGFkQ29uZmlybSA9IGZhbHNlO1xuXG4gIC8vIExvb3Agc3RhdGVcbiAgcHJpdmF0ZSByYWZJZCA9IDA7XG4gIHByaXZhdGUgbGFzdEZyYW1lVGltZSA9IDA7XG4gIHByaXZhdGUgcGF1c2VkRXh0ZXJuYWwgPSBmYWxzZTtcbiAgcHJpdmF0ZSBlbGFwc2VkVG90YWwgPSAwO1xuXG4gIC8vIFVJIGhpdGJveGVzIChpbiAzMjB4MTgwIGNvb3JkcylcbiAgcHJpdmF0ZSByZWFkb25seSBzdGFydEJ0biA9IHsgeDogMTE4LCB5OiAxMjQsIHc6IDg0LCBoOiAyMCB9O1xuICBwcml2YXRlIHJlYWRvbmx5IHJlcGxheUJ0biA9IHsgeDogMTEyLCB5OiAxMjYsIHc6IDk2LCBoOiAyMCB9O1xuICBwcml2YXRlIHJlYWRvbmx5IG11dGVCdG4gPSB7IHg6IDYsIHk6IDYsIHc6IDE0LCBoOiAxMiB9O1xuXG4gIGNvbnN0cnVjdG9yKCkge1xuICAgIHRoaXMuZGlzcGxheUNhbnZhcyA9IGRvY3VtZW50LmdldEVsZW1lbnRCeUlkKCdnYW1lLWNhbnZhcycpIGFzIEhUTUxDYW52YXNFbGVtZW50O1xuICAgIHRoaXMuZGlzcGxheUN0eCA9IHRoaXMuZGlzcGxheUNhbnZhcy5nZXRDb250ZXh0KCcyZCcpITtcbiAgICB0aGlzLmRpc3BsYXlDdHguaW1hZ2VTbW9vdGhpbmdFbmFibGVkID0gZmFsc2U7XG5cbiAgICB0aGlzLmJ1ZmZlciA9IGRvY3VtZW50LmNyZWF0ZUVsZW1lbnQoJ2NhbnZhcycpO1xuICAgIHRoaXMuYnVmZmVyLndpZHRoID0gSU5URVJOQUxfVztcbiAgICB0aGlzLmJ1ZmZlci5oZWlnaHQgPSBJTlRFUk5BTF9IO1xuICAgIHRoaXMuY3R4ID0gdGhpcy5idWZmZXIuZ2V0Q29udGV4dCgnMmQnKSE7XG4gICAgdGhpcy5jdHguaW1hZ2VTbW9vdGhpbmdFbmFibGVkID0gZmFsc2U7XG5cbiAgICB0aGlzLnNwcml0ZXMgPSBjcmVhdGVTcHJpdGVCYW5rKCk7XG4gICAgdGhpcy5yb29tID0gbmV3IE1lZXRpbmdSb29tU2NlbmUoKTtcbiAgICB0aGlzLm1vb24gPSBuZXcgTW9vblBpbmdQb25nU2NlbmUoKTtcbiAgICB0aGlzLmdsaXRjaCA9IG5ldyBHbGl0Y2hFZmZlY3QoKTtcbiAgICB0aGlzLmF1ZGlvID0gbmV3IEF1ZGlvRW5naW5lKCk7XG5cbiAgICB0aGlzLmhhbmRsZVJlc2l6ZSgpO1xuICAgIHdpbmRvdy5hZGRFdmVudExpc3RlbmVyKCdyZXNpemUnLCAoKSA9PiB0aGlzLmhhbmRsZVJlc2l6ZSgpKTtcbiAgICB0aGlzLmJpbmRJbnB1dHMoKTtcbiAgICB0aGlzLnJlZ2lzdGVyV2luZG93SGFuZGxlKCk7XG5cbiAgICAvLyBIeWRyYXRlIG11dGUgc2V0dGluZyBhc3luY2hyb25vdXNseSAobmV2ZXIgYmxvY2tzIGJvb3QpXG4gICAgdm9pZCBwbGF0Zm9ybS5nZXRTZXR0aW5nKCdtdXRlZCcpLnRoZW4oKHZhbCkgPT4ge1xuICAgICAgaWYgKHZhbCA9PT0gJzEnICYmICF0aGlzLmF1ZGlvLm11dGVkKSB7XG4gICAgICAgIHRoaXMuYXVkaW8udG9nZ2xlTXV0ZSgpO1xuICAgICAgfVxuICAgIH0pO1xuXG4gICAgdGhpcy5sYXN0RnJhbWVUaW1lID0gcGVyZm9ybWFuY2Uubm93KCk7XG4gICAgdGhpcy5yYWZJZCA9IHJlcXVlc3RBbmltYXRpb25GcmFtZSgobm93KSA9PiB0aGlzLmxvb3Aobm93KSk7XG4gIH1cblxuICAvKiogV2hvbGUtbnVtYmVyIG5lYXJlc3QtbmVpZ2hib3Igc2NhbGluZyBmaXR0aW5nIHRoZSB2aWV3cG9ydCBjbGVhbmx5LiAqL1xuICBwcml2YXRlIGhhbmRsZVJlc2l6ZSgpOiB2b2lkIHtcbiAgICBjb25zdCB2dyA9IHdpbmRvdy5pbm5lcldpZHRoO1xuICAgIGNvbnN0IHZoID0gd2luZG93LmlubmVySGVpZ2h0O1xuICAgIGNvbnN0IGludFNjYWxlID0gTWF0aC5mbG9vcihNYXRoLm1pbih2dyAvIElOVEVSTkFMX1csIHZoIC8gSU5URVJOQUxfSCkpO1xuICAgIGlmIChpbnRTY2FsZSA+PSAxKSB7XG4gICAgICBjb25zdCB3ID0gSU5URVJOQUxfVyAqIGludFNjYWxlO1xuICAgICAgY29uc3QgaCA9IElOVEVSTkFMX0ggKiBpbnRTY2FsZTtcbiAgICAgIHRoaXMuZGlzcGxheUNhbnZhcy53aWR0aCA9IElOVEVSTkFMX1c7XG4gICAgICB0aGlzLmRpc3BsYXlDYW52YXMuaGVpZ2h0ID0gSU5URVJOQUxfSDtcbiAgICAgIHRoaXMuZGlzcGxheUNhbnZhcy5zdHlsZS53aWR0aCA9IGAke3d9cHhgO1xuICAgICAgdGhpcy5kaXNwbGF5Q2FudmFzLnN0eWxlLmhlaWdodCA9IGAke2h9cHhgO1xuICAgIH0gZWxzZSB7XG4gICAgICAvLyBOYXJyb3cgcG9ydHJhaXQgZmFsbGJhY2s6IHByZXNlcnZlIDE2Ojkgd2l0aCBjcmlzcCBwaXhlbGF0ZWQgQ1NTIHNjYWxpbmdcbiAgICAgIGNvbnN0IHNjYWxlID0gTWF0aC5taW4odncgLyBJTlRFUk5BTF9XLCB2aCAvIElOVEVSTkFMX0gpO1xuICAgICAgdGhpcy5kaXNwbGF5Q2FudmFzLndpZHRoID0gSU5URVJOQUxfVztcbiAgICAgIHRoaXMuZGlzcGxheUNhbnZhcy5oZWlnaHQgPSBJTlRFUk5BTF9IO1xuICAgICAgdGhpcy5kaXNwbGF5Q2FudmFzLnN0eWxlLndpZHRoID0gYCR7TWF0aC5tYXgoMTYwLCBNYXRoLmZsb29yKElOVEVSTkFMX1cgKiBzY2FsZSkpfXB4YDtcbiAgICAgIHRoaXMuZGlzcGxheUNhbnZhcy5zdHlsZS5oZWlnaHQgPSBgJHtNYXRoLm1heCg5MCwgTWF0aC5mbG9vcihJTlRFUk5BTF9IICogc2NhbGUpKX1weGA7XG4gICAgfVxuICAgIHRoaXMuZGlzcGxheUN0eC5pbWFnZVNtb290aGluZ0VuYWJsZWQgPSBmYWxzZTtcbiAgfVxuXG4gIHByaXZhdGUgdG9JbnRlcm5hbENvb3JkcyhjbGllbnRYOiBudW1iZXIsIGNsaWVudFk6IG51bWJlcik6IHsgeDogbnVtYmVyOyB5OiBudW1iZXIgfSB7XG4gICAgY29uc3QgcmVjdCA9IHRoaXMuZGlzcGxheUNhbnZhcy5nZXRCb3VuZGluZ0NsaWVudFJlY3QoKTtcbiAgICBjb25zdCB4ID0gKChjbGllbnRYIC0gcmVjdC5sZWZ0KSAvIE1hdGgubWF4KDEsIHJlY3Qud2lkdGgpKSAqIElOVEVSTkFMX1c7XG4gICAgY29uc3QgeSA9ICgoY2xpZW50WSAtIHJlY3QudG9wKSAvIE1hdGgubWF4KDEsIHJlY3QuaGVpZ2h0KSkgKiBJTlRFUk5BTF9IO1xuICAgIHJldHVybiB7IHgsIHkgfTtcbiAgfVxuXG4gIHByaXZhdGUgaGl0UmVjdChweDogbnVtYmVyLCBweTogbnVtYmVyLCByOiB7IHg6IG51bWJlcjsgeTogbnVtYmVyOyB3OiBudW1iZXI7IGg6IG51bWJlciB9KTogYm9vbGVhbiB7XG4gICAgcmV0dXJuIHB4ID49IHIueCAmJiBweCA8PSByLnggKyByLncgJiYgcHkgPj0gci55ICYmIHB5IDw9IHIueSArIHIuaDtcbiAgfVxuXG4gIHByaXZhdGUgYmluZElucHV0cygpOiB2b2lkIHtcbiAgICB0aGlzLmRpc3BsYXlDYW52YXMuYWRkRXZlbnRMaXN0ZW5lcigncG9pbnRlcmRvd24nLCAoZSkgPT4ge1xuICAgICAgZS5wcmV2ZW50RGVmYXVsdCgpO1xuICAgICAgdGhpcy5hdWRpby51bmxvY2soKTtcbiAgICAgIGNvbnN0IHsgeCwgeSB9ID0gdGhpcy50b0ludGVybmFsQ29vcmRzKGUuY2xpZW50WCwgZS5jbGllbnRZKTtcbiAgICAgIHRoaXMucG9pbnRlclggPSB4O1xuICAgICAgdGhpcy5wb2ludGVyWSA9IHk7XG4gICAgICB0aGlzLnBvaW50ZXJBY3RpdmUgPSB0cnVlO1xuXG4gICAgICBpZiAodGhpcy5oaXRSZWN0KHgsIHksIHRoaXMubXV0ZUJ0bikpIHtcbiAgICAgICAgY29uc3QgbSA9IHRoaXMuYXVkaW8udG9nZ2xlTXV0ZSgpO1xuICAgICAgICB2b2lkIHBsYXRmb3JtLnNldFNldHRpbmcoJ211dGVkJywgbSA/ICcxJyA6ICcwJyk7XG4gICAgICAgIHJldHVybjtcbiAgICAgIH1cblxuICAgICAgdGhpcy5oYW5kbGVQcmltYXJ5Q2xpY2soeCwgeSk7XG4gICAgfSk7XG5cbiAgICB0aGlzLmRpc3BsYXlDYW52YXMuYWRkRXZlbnRMaXN0ZW5lcigncG9pbnRlcm1vdmUnLCAoZSkgPT4ge1xuICAgICAgY29uc3QgeyB4LCB5IH0gPSB0aGlzLnRvSW50ZXJuYWxDb29yZHMoZS5jbGllbnRYLCBlLmNsaWVudFkpO1xuICAgICAgdGhpcy5wb2ludGVyWCA9IHg7XG4gICAgICB0aGlzLnBvaW50ZXJZID0geTtcbiAgICAgIGlmICh0aGlzLnBoYXNlID09PSAnYWN0Ml9tb29uJykge1xuICAgICAgICB0aGlzLnBvaW50ZXJBY3RpdmUgPSB0cnVlO1xuICAgICAgfVxuICAgICAgaWYgKHRoaXMucGhhc2UgPT09ICdhY3QyX2Nob2ljZScpIHtcbiAgICAgICAgdGhpcy5ob3ZlcmVkQ2hvaWNlID0gbnVsbDtcbiAgICAgICAgZm9yIChjb25zdCBjIG9mIENIT0lDRV9DQVJEUykge1xuICAgICAgICAgIGlmICghdGhpcy5yZWZ1c2VkQ2hvaWNlcy5oYXMoYy5rZXkpICYmIHRoaXMuaGl0UmVjdCh4LCB5LCBjKSkge1xuICAgICAgICAgICAgdGhpcy5ob3ZlcmVkQ2hvaWNlID0gYy5rZXk7XG4gICAgICAgICAgICBicmVhaztcbiAgICAgICAgICB9XG4gICAgICAgIH1cbiAgICAgIH1cbiAgICB9KTtcblxuICAgIHdpbmRvdy5hZGRFdmVudExpc3RlbmVyKCdrZXlkb3duJywgKGUpID0+IHtcbiAgICAgIHRoaXMuYXVkaW8udW5sb2NrKCk7XG4gICAgICB0aGlzLmtleXMuYWRkKGUuY29kZSk7XG5cbiAgICAgIGlmIChlLmNvZGUgPT09ICdLZXlNJykge1xuICAgICAgICBjb25zdCBtID0gdGhpcy5hdWRpby50b2dnbGVNdXRlKCk7XG4gICAgICAgIHZvaWQgcGxhdGZvcm0uc2V0U2V0dGluZygnbXV0ZWQnLCBtID8gJzEnIDogJzAnKTtcbiAgICAgICAgcmV0dXJuO1xuICAgICAgfVxuXG4gICAgICBpZiAoZS5jb2RlID09PSAnU3BhY2UnIHx8IGUuY29kZSA9PT0gJ0VudGVyJykge1xuICAgICAgICBlLnByZXZlbnREZWZhdWx0KCk7XG4gICAgICAgIGlmICh0aGlzLnBoYXNlID09PSAndGl0bGUnKSB7XG4gICAgICAgICAgdGhpcy5zdGFydEdhbWUoKTtcbiAgICAgICAgfSBlbHNlIGlmICh0aGlzLnBoYXNlID09PSAnZW5kaW5nX2JsYWNrJyAmJiB0aGlzLnBoYXNlVGltZXIgPiAxLjIpIHtcbiAgICAgICAgICB0aGlzLnJlc3RhcnRHYW1lKCk7XG4gICAgICAgIH0gZWxzZSBpZiAodGhpcy5waGFzZSA9PT0gJ2FjdDJfY2hvaWNlJykge1xuICAgICAgICAgIGNvbnN0IHRhcmdldCA9IHRoaXMuaG92ZXJlZENob2ljZSAmJiAhdGhpcy5yZWZ1c2VkQ2hvaWNlcy5oYXModGhpcy5ob3ZlcmVkQ2hvaWNlKSA/IHRoaXMuaG92ZXJlZENob2ljZSA6ICdtb29uJztcbiAgICAgICAgICB0aGlzLnNlbGVjdENob2ljZSh0YXJnZXQpO1xuICAgICAgICB9IGVsc2Uge1xuICAgICAgICAgIHRoaXMuaGFuZGxlQWR2YW5jZUlucHV0KCk7XG4gICAgICAgIH1cbiAgICAgIH1cblxuICAgICAgaWYgKHRoaXMucGhhc2UgPT09ICdhY3QyX2Nob2ljZScpIHtcbiAgICAgICAgaWYgKGUuY29kZSA9PT0gJ0RpZ2l0MScpIHRoaXMuc2VsZWN0Q2hvaWNlKCdob3JzZWJhY2snKTtcbiAgICAgICAgaWYgKGUuY29kZSA9PT0gJ0RpZ2l0MicpIHRoaXMuc2VsZWN0Q2hvaWNlKCdtb29uJyk7XG4gICAgICAgIGlmIChlLmNvZGUgPT09ICdEaWdpdDMnKSB0aGlzLnNlbGVjdENob2ljZSgnZmlnaHQnKTtcbiAgICAgIH1cbiAgICB9KTtcblxuICAgIHdpbmRvdy5hZGRFdmVudExpc3RlbmVyKCdrZXl1cCcsIChlKSA9PiB7XG4gICAgICB0aGlzLmtleXMuZGVsZXRlKGUuY29kZSk7XG4gICAgfSk7XG4gIH1cblxuICBwcml2YXRlIHBvbGxHYW1lcGFkKCk6IHZvaWQge1xuICAgIHRyeSB7XG4gICAgICBjb25zdCBwYWRzID0gbmF2aWdhdG9yLmdldEdhbWVwYWRzID8gbmF2aWdhdG9yLmdldEdhbWVwYWRzKCkgOiBbXTtcbiAgICAgIGNvbnN0IGdwID0gcGFkc1swXTtcbiAgICAgIGlmICghZ3ApIHJldHVybjtcbiAgICAgIGNvbnN0IHVwID0gKGdwLmF4ZXNbMV0gPz8gMCkgPCAtMC40IHx8IGdwLmJ1dHRvbnNbMTJdPy5wcmVzc2VkO1xuICAgICAgY29uc3QgZG93biA9IChncC5heGVzWzFdID8/IDApID4gMC40IHx8IGdwLmJ1dHRvbnNbMTNdPy5wcmVzc2VkO1xuICAgICAgY29uc3QgY29uZmlybSA9IEJvb2xlYW4oZ3AuYnV0dG9uc1swXT8ucHJlc3NlZCB8fCBncC5idXR0b25zWzldPy5wcmVzc2VkKTtcblxuICAgICAgaWYgKHVwKSB0aGlzLmtleXMuYWRkKCdHYW1lcGFkVXAnKTtcbiAgICAgIGVsc2UgdGhpcy5rZXlzLmRlbGV0ZSgnR2FtZXBhZFVwJyk7XG4gICAgICBpZiAoZG93bikgdGhpcy5rZXlzLmFkZCgnR2FtZXBhZERvd24nKTtcbiAgICAgIGVsc2UgdGhpcy5rZXlzLmRlbGV0ZSgnR2FtZXBhZERvd24nKTtcblxuICAgICAgaWYgKGNvbmZpcm0gJiYgIXRoaXMubGFzdEdhbWVwYWRDb25maXJtKSB7XG4gICAgICAgIHRoaXMuYXVkaW8udW5sb2NrKCk7XG4gICAgICAgIGlmICh0aGlzLnBoYXNlID09PSAndGl0bGUnKSB0aGlzLnN0YXJ0R2FtZSgpO1xuICAgICAgICBlbHNlIGlmICh0aGlzLnBoYXNlID09PSAnZW5kaW5nX2JsYWNrJyAmJiB0aGlzLnBoYXNlVGltZXIgPiAxLjIpIHRoaXMucmVzdGFydEdhbWUoKTtcbiAgICAgICAgZWxzZSBpZiAodGhpcy5waGFzZSA9PT0gJ2FjdDJfY2hvaWNlJykgdGhpcy5zZWxlY3RDaG9pY2UoJ21vb24nKTtcbiAgICAgICAgZWxzZSB0aGlzLmhhbmRsZUFkdmFuY2VJbnB1dCgpO1xuICAgICAgfVxuICAgICAgdGhpcy5sYXN0R2FtZXBhZFVwID0gdXA7XG4gICAgICB0aGlzLmxhc3RHYW1lcGFkRG93biA9IGRvd247XG4gICAgICB0aGlzLmxhc3RHYW1lcGFkQ29uZmlybSA9IGNvbmZpcm07XG4gICAgfSBjYXRjaCB7XG4gICAgICAvLyBJZ25vcmUgZ2FtZXBhZCBlcnJvcnNcbiAgICB9XG4gIH1cblxuICBwcml2YXRlIHN0YXJ0R2FtZSgpOiB2b2lkIHtcbiAgICB0aGlzLmF1ZGlvLnVubG9jaygpO1xuICAgIHRoaXMuYXVkaW8ucGxheVNmeCgnc2Z4X3NlbGVjdCcsIDAuNik7XG4gICAgdGhpcy5hdWRpby5zZXRCZ21Nb2RlKCdyb29tJyk7XG4gICAgcGxhdGZvcm0uc2V0VG91Y2hDb250cm9scygnZGlhbG9ndWUnKTtcblxuICAgIHRoaXMuYWN0ID0gMTtcbiAgICB0aGlzLmdsaXRjaFN0YWdlID0gMDtcbiAgICB0aGlzLmdsaXRjaC5yZXNldCgpO1xuICAgIHRoaXMucmVmdXNlZENob2ljZXMuY2xlYXIoKTtcbiAgICB0aGlzLmxpbmVJbmRleCA9IDA7XG4gICAgdGhpcy5jdXJyZW50TGluZSA9IG51bGw7XG4gICAgdGhpcy55b3VzZWZWaXNpYmxlID0gdHJ1ZTtcbiAgICB0aGlzLnlvdXNlZlggPSAzMjI7XG4gICAgdGhpcy55b3VzZWZZID0gMTAzO1xuICAgIHRoaXMueW91c2VmUG9zZSA9ICd3YWxrMSc7XG4gICAgdGhpcy5zaXRUaW1lciA9IC0xO1xuICAgIHRoaXMuaW50ZXJ2aWV3ZXJQb3NlID0gJ3NlYXRlZF9uZXV0cmFsJztcbiAgICB0aGlzLnBoYXNlID0gJ2FjdDFfd2Fsa19pbic7XG4gICAgdGhpcy5waGFzZVRpbWVyID0gMDtcbiAgICB0aGlzLmZhZGVBbHBoYSA9IDA7XG4gICAgdGhpcy56b29tTGV2ZWwgPSAxO1xuICB9XG5cbiAgcHJpdmF0ZSByZXN0YXJ0R2FtZSgpOiB2b2lkIHtcbiAgICB0aGlzLnN0YXJ0R2FtZSgpO1xuICB9XG5cbiAgcHJpdmF0ZSBoYW5kbGVQcmltYXJ5Q2xpY2soeDogbnVtYmVyLCB5OiBudW1iZXIpOiB2b2lkIHtcbiAgICBpZiAodGhpcy5waGFzZSA9PT0gJ3RpdGxlJykge1xuICAgICAgLy8gQ2xpY2tpbmcgU1RBUlQgb3IgYW55d2hlcmUgb24gdGhlIGxpdmUgc3RhZ2Ugc3RhcnRzIGNsZWFubHlcbiAgICAgIGlmICh0aGlzLmhpdFJlY3QoeCwgeSwgdGhpcy5zdGFydEJ0bikgfHwgeSA+IDQwKSB7XG4gICAgICAgIHRoaXMuc3RhcnRHYW1lKCk7XG4gICAgICB9XG4gICAgICByZXR1cm47XG4gICAgfVxuXG4gICAgaWYgKHRoaXMucGhhc2UgPT09ICdlbmRpbmdfYmxhY2snKSB7XG4gICAgICBpZiAodGhpcy5waGFzZVRpbWVyID4gMS4yICYmIHRoaXMuaGl0UmVjdCh4LCB5LCB0aGlzLnJlcGxheUJ0bikpIHtcbiAgICAgICAgdGhpcy5yZXN0YXJ0R2FtZSgpO1xuICAgICAgfVxuICAgICAgcmV0dXJuO1xuICAgIH1cblxuICAgIGlmICh0aGlzLnBoYXNlID09PSAnYWN0Ml9jaG9pY2UnKSB7XG4gICAgICBmb3IgKGNvbnN0IGNhcmQgb2YgQ0hPSUNFX0NBUkRTKSB7XG4gICAgICAgIGlmICh0aGlzLmhpdFJlY3QoeCwgeSwgY2FyZCkpIHtcbiAgICAgICAgICB0aGlzLnNlbGVjdENob2ljZShjYXJkLmtleSk7XG4gICAgICAgICAgcmV0dXJuO1xuICAgICAgICB9XG4gICAgICB9XG4gICAgICByZXR1cm47XG4gICAgfVxuXG4gICAgaWYgKHRoaXMucGhhc2UgPT09ICdhY3QyX21vb24nKSB7XG4gICAgICAvLyBJZiBwYXVzZWQgZm9yIDUteWVhciBxdWVzdGlvbiwgY2xpY2tpbmcgYWR2YW5jZXMgYWZ0ZXIgWW91c2VmJ3MgbGluZSBmaW5pc2hlc1xuICAgICAgaWYgKHRoaXMubW9vbi5pc1BhdXNlZEZpdmVZZWFyICYmIHRoaXMubW9vblBhdXNlZFdhaXRpbmdDbGljaykge1xuICAgICAgICB0aGlzLmhhbmRsZUFkdmFuY2VJbnB1dCgpO1xuICAgICAgfSBlbHNlIGlmICghdGhpcy5tb29uLmlzUGF1c2VkRml2ZVllYXIpIHtcbiAgICAgICAgdGhpcy5tb29uLnJlcXVlc3RQbGF5ZXJKdW1wKHkpO1xuICAgICAgfVxuICAgICAgcmV0dXJuO1xuICAgIH1cblxuICAgIHRoaXMuaGFuZGxlQWR2YW5jZUlucHV0KCk7XG4gIH1cblxuICBwcml2YXRlIHNlbGVjdENob2ljZShrZXk6IENob2ljZUtleSk6IHZvaWQge1xuICAgIGlmICh0aGlzLnNoYWtpbmdDaG9pY2UpIHJldHVybjtcbiAgICBpZiAodGhpcy5yZWZ1c2VkQ2hvaWNlcy5oYXMoa2V5KSkgcmV0dXJuO1xuXG4gICAgaWYgKGtleSA9PT0gJ21vb24nKSB7XG4gICAgICB0aGlzLmF1ZGlvLnBsYXlTZngoJ3NmeF9zZWxlY3QnLCAwLjc1KTtcbiAgICAgIHRoaXMucGVuZGluZ0Nob2ljZUFjY2VwdGVkID0gdHJ1ZTtcbiAgICAgIHRoaXMucGhhc2UgPSAnYWN0Ml9jaG9pY2VfcmVwbHknO1xuICAgICAgdGhpcy5zZXREaWFsb2d1ZUxpbmUoe1xuICAgICAgICBpZDogJ2Nob2ljZV9tb29uJyxcbiAgICAgICAgc3BlYWtlcjogJ1lvdXNlZicsXG4gICAgICAgIHRleHQ6IENIT0lDRV9SRVBMSUVTLm1vb24sXG4gICAgICAgIHlvdXNlZlBvc2U6ICdzZWF0ZWRfdGhpbmtpbmcnLFxuICAgICAgICBpbnRlcnZpZXdlclBvc2U6ICdzZWF0ZWRfc3VycHJpc2VkJyxcbiAgICAgIH0pO1xuICAgIH0gZWxzZSB7XG4gICAgICAvLyBSZWZ1c2VkIGNhcmQgc2hha2VzIHNpZGUgdG8gc2lkZSB0d2ljZSAoXCJub3BlXCIpLCBncmV5cyBvdXQsIGJlY29tZXMgdW5zZWxlY3RhYmxlXG4gICAgICB0aGlzLmF1ZGlvLnBsYXlTZngoJ3NmeF9yZWZ1c2UnLCAwLjcpO1xuICAgICAgdGhpcy5zaGFraW5nQ2hvaWNlID0ga2V5O1xuICAgICAgdGhpcy5zaGFrZVRpbWVyID0gMC40MjtcbiAgICAgIHRoaXMucmVmdXNlZENob2ljZXMuYWRkKGtleSk7XG4gICAgICB0aGlzLnBlbmRpbmdDaG9pY2VBY2NlcHRlZCA9IGZhbHNlO1xuICAgIH1cbiAgfVxuXG4gIHByaXZhdGUgc2V0RGlhbG9ndWVMaW5lKGxpbmU6IFNjcmlwdExpbmUpOiB2b2lkIHtcbiAgICB0aGlzLmN1cnJlbnRMaW5lID0gbGluZTtcbiAgICB0aGlzLnJldmVhbGVkQ2hhcnMgPSAwO1xuICAgIHRoaXMuY2hhclRpbWVyID0gMDtcbiAgICBpZiAobGluZS55b3VzZWZQb3NlKSB0aGlzLnlvdXNlZlBvc2UgPSBsaW5lLnlvdXNlZlBvc2U7XG4gICAgaWYgKGxpbmUuaW50ZXJ2aWV3ZXJQb3NlKSB0aGlzLmludGVydmlld2VyUG9zZSA9IGxpbmUuaW50ZXJ2aWV3ZXJQb3NlO1xuICAgIGlmIChsaW5lLmdsaXRjaFN0YWdlICE9PSB1bmRlZmluZWQpIHtcbiAgICAgIHRoaXMuZ2xpdGNoU3RhZ2UgPSBsaW5lLmdsaXRjaFN0YWdlO1xuICAgICAgaWYgKGxpbmUuZ2xpdGNoU3RhZ2UgPj0gMSkge1xuICAgICAgICB0aGlzLmF1ZGlvLnNldEJnbU1vZGUoJ3Jvb21fZ2xpdGNoJyk7XG4gICAgICB9XG4gICAgfVxuICB9XG5cbiAgcHJpdmF0ZSBoYW5kbGVBZHZhbmNlSW5wdXQoKTogdm9pZCB7XG4gICAgaWYgKHRoaXMucGhhc2UgPT09ICdhY3QxX3dhbGtfaW4nKSB7XG4gICAgICAvLyBGYXN0LWZvcndhcmQgd2Fsay1pblxuICAgICAgdGhpcy55b3VzZWZYID0gMjI4O1xuICAgICAgdGhpcy55b3VzZWZZID0gODg7XG4gICAgICB0aGlzLnlvdXNlZlBvc2UgPSAnc2VhdGVkX25ldXRyYWwnO1xuICAgICAgdGhpcy5zaXRUaW1lciA9IC0xO1xuICAgICAgdGhpcy5waGFzZSA9ICdhY3QxX2RpYWxvZ3VlJztcbiAgICAgIHRoaXMubGluZUluZGV4ID0gMDtcbiAgICAgIHRoaXMuc2V0RGlhbG9ndWVMaW5lKEFDVDFfQU5EX0FDVDJfTElORVNbMF0pO1xuICAgICAgcmV0dXJuO1xuICAgIH1cblxuICAgIGlmICh0aGlzLnBoYXNlID09PSAnYWN0MV9kaWFsb2d1ZScgfHwgdGhpcy5waGFzZSA9PT0gJ2FjdDJfZGlhbG9ndWUnKSB7XG4gICAgICBpZiAoIXRoaXMuY3VycmVudExpbmUpIHJldHVybjtcbiAgICAgIGNvbnN0IHRvdGFsID0gcGxhaW5UZXh0TGVuZ3RoKHRoaXMuY3VycmVudExpbmUudGV4dCk7XG4gICAgICBpZiAodGhpcy5yZXZlYWxlZENoYXJzIDwgdG90YWwpIHtcbiAgICAgICAgdGhpcy5yZXZlYWxlZENoYXJzID0gdG90YWw7XG4gICAgICAgIHJldHVybjtcbiAgICAgIH1cbiAgICAgIC8vIEhhbmRsZSBsaW5lLWVuZCBldmVudHNcbiAgICAgIGlmICh0aGlzLmN1cnJlbnRMaW5lLmV2ZW50ID09PSAnc3RhcnRfYWN0MicpIHtcbiAgICAgICAgdGhpcy5hY3QgPSAyO1xuICAgICAgICB0aGlzLmdsaXRjaFN0YWdlID0gMTtcbiAgICAgICAgdGhpcy5waGFzZSA9ICdhY3QyX2RpYWxvZ3VlJztcbiAgICAgICAgdGhpcy5hdWRpby5zZXRCZ21Nb2RlKCdyb29tX2dsaXRjaCcpO1xuICAgICAgICB0aGlzLmF1ZGlvLnBsYXlTZngoJ3NmeF9nbGl0Y2gnLCAwLjY1KTtcbiAgICAgIH0gZWxzZSBpZiAodGhpcy5jdXJyZW50TGluZS5ldmVudCA9PT0gJ2VzY2FsYXRlX2dsaXRjaCcpIHtcbiAgICAgICAgdGhpcy5nbGl0Y2hTdGFnZSA9IDI7XG4gICAgICAgIHRoaXMuYXVkaW8ucGxheVNmeCgnc2Z4X2dsaXRjaCcsIDAuNzUpO1xuICAgICAgfSBlbHNlIGlmICh0aGlzLmN1cnJlbnRMaW5lLmV2ZW50ID09PSAnb3Blbl9jaG9pY2UnKSB7XG4gICAgICAgIHRoaXMucGhhc2UgPSAnYWN0Ml9jaG9pY2UnO1xuICAgICAgICB0aGlzLmN1cnJlbnRMaW5lID0gbnVsbDtcbiAgICAgICAgcmV0dXJuO1xuICAgICAgfVxuXG4gICAgICB0aGlzLmxpbmVJbmRleCsrO1xuICAgICAgaWYgKHRoaXMubGluZUluZGV4IDwgQUNUMV9BTkRfQUNUMl9MSU5FUy5sZW5ndGgpIHtcbiAgICAgICAgdGhpcy5zZXREaWFsb2d1ZUxpbmUoQUNUMV9BTkRfQUNUMl9MSU5FU1t0aGlzLmxpbmVJbmRleF0pO1xuICAgICAgfVxuICAgICAgcmV0dXJuO1xuICAgIH1cblxuICAgIGlmICh0aGlzLnBoYXNlID09PSAnYWN0Ml9jaG9pY2VfcmVwbHknKSB7XG4gICAgICBpZiAoIXRoaXMuY3VycmVudExpbmUpIHJldHVybjtcbiAgICAgIGNvbnN0IHRvdGFsID0gcGxhaW5UZXh0TGVuZ3RoKHRoaXMuY3VycmVudExpbmUudGV4dCk7XG4gICAgICBpZiAodGhpcy5yZXZlYWxlZENoYXJzIDwgdG90YWwpIHtcbiAgICAgICAgdGhpcy5yZXZlYWxlZENoYXJzID0gdG90YWw7XG4gICAgICAgIHJldHVybjtcbiAgICAgIH1cbiAgICAgIGlmICh0aGlzLnBlbmRpbmdDaG9pY2VBY2NlcHRlZCkge1xuICAgICAgICAvLyBMYXVuY2ggb3V0IG9mIGNoYWlycyBvbnRvIHRoZSBtb29uIHdoaWxlIGtlZXBpbmcgb3JpZ2luYWwgY2hhcmFjdGVyIG1vZGVscyFcbiAgICAgICAgdGhpcy5jdXJyZW50TGluZSA9IG51bGw7XG4gICAgICAgIHRoaXMucGhhc2UgPSAnYWN0Ml9sYXVuY2gnO1xuICAgICAgICB0aGlzLnBoYXNlVGltZXIgPSAwO1xuICAgICAgICB0aGlzLmF1ZGlvLnBsYXlTZngoJ3NmeF93aG9vc2gnLCAwLjgpO1xuICAgICAgfSBlbHNlIHtcbiAgICAgICAgLy8gUmV0dXJuIHRvIGNob2ljZSBzY3JlZW4gKHJlZnVzZWQgY2FyZCBzdGF5cyBncmV5ZWQgb3V0KVxuICAgICAgICB0aGlzLmN1cnJlbnRMaW5lID0gbnVsbDtcbiAgICAgICAgdGhpcy5waGFzZSA9ICdhY3QyX2Nob2ljZSc7XG4gICAgICB9XG4gICAgICByZXR1cm47XG4gICAgfVxuXG4gICAgaWYgKHRoaXMucGhhc2UgPT09ICdhY3QyX21vb24nICYmIHRoaXMubW9vbi5pc1BhdXNlZEZpdmVZZWFyKSB7XG4gICAgICBpZiAodGhpcy5jdXJyZW50TGluZSkge1xuICAgICAgICBjb25zdCB0b3RhbCA9IHBsYWluVGV4dExlbmd0aCh0aGlzLmN1cnJlbnRMaW5lLnRleHQpO1xuICAgICAgICBpZiAodGhpcy5yZXZlYWxlZENoYXJzIDwgdG90YWwpIHtcbiAgICAgICAgICB0aGlzLnJldmVhbGVkQ2hhcnMgPSB0b3RhbDtcbiAgICAgICAgICByZXR1cm47XG4gICAgICAgIH1cbiAgICAgICAgLy8gUmVzdW1lIHBpbmctcG9uZyBmcm9tIGV4YWN0IHNhbWUgc3RhdGUhXG4gICAgICAgIHRoaXMubW9vbi5pc1BhdXNlZEZpdmVZZWFyID0gZmFsc2U7XG4gICAgICAgIHRoaXMubW9vblBhdXNlZFdhaXRpbmdDbGljayA9IGZhbHNlO1xuICAgICAgICB0aGlzLm1vb25MaW5lSW5kZXgrKztcbiAgICAgICAgdGhpcy5zdGFydE1vb25DYXB0aW9uKHRoaXMubW9vbkxpbmVJbmRleCk7XG4gICAgICB9XG4gICAgICByZXR1cm47XG4gICAgfVxuXG4gICAgaWYgKHRoaXMucGhhc2UgPT09ICdhY3QzX2RpYWxvZ3VlJykge1xuICAgICAgaWYgKCF0aGlzLmN1cnJlbnRMaW5lKSByZXR1cm47XG4gICAgICBjb25zdCB0b3RhbCA9IHBsYWluVGV4dExlbmd0aCh0aGlzLmN1cnJlbnRMaW5lLnRleHQpO1xuICAgICAgaWYgKHRoaXMucmV2ZWFsZWRDaGFycyA8IHRvdGFsKSB7XG4gICAgICAgIHRoaXMucmV2ZWFsZWRDaGFycyA9IHRvdGFsO1xuICAgICAgICByZXR1cm47XG4gICAgICB9XG4gICAgICBpZiAodGhpcy5jdXJyZW50TGluZS5ldmVudCA9PT0gJ3N0YXJ0X2ZpbmFsX3pvb20nKSB7XG4gICAgICAgIHRoaXMuY3VycmVudExpbmUgPSBudWxsO1xuICAgICAgICB0aGlzLnBoYXNlID0gJ2FjdDNfem9vbSc7XG4gICAgICAgIHRoaXMucGhhc2VUaW1lciA9IDA7XG4gICAgICAgIHRoaXMuYXVkaW8uc2V0QmdtTW9kZSgnbmVhcl9zaWxlbmNlJyk7XG4gICAgICAgIHJldHVybjtcbiAgICAgIH1cbiAgICAgIHRoaXMubGluZUluZGV4Kys7XG4gICAgICBpZiAodGhpcy5saW5lSW5kZXggPCBBQ1QzX0xJTkVTLmxlbmd0aCkge1xuICAgICAgICB0aGlzLnNldERpYWxvZ3VlTGluZShBQ1QzX0xJTkVTW3RoaXMubGluZUluZGV4XSk7XG4gICAgICB9XG4gICAgICByZXR1cm47XG4gICAgfVxuXG4gICAgaWYgKHRoaXMucGhhc2UgPT09ICdhY3QzX2ZpbmFsX2xpbmUnKSB7XG4gICAgICBpZiAoIXRoaXMuY3VycmVudExpbmUpIHJldHVybjtcbiAgICAgIGNvbnN0IHRvdGFsID0gcGxhaW5UZXh0TGVuZ3RoKHRoaXMuY3VycmVudExpbmUudGV4dCk7XG4gICAgICBpZiAodGhpcy5yZXZlYWxlZENoYXJzIDwgdG90YWwpIHtcbiAgICAgICAgdGhpcy5yZXZlYWxlZENoYXJzID0gdG90YWw7XG4gICAgICAgIHJldHVybjtcbiAgICAgIH1cbiAgICAgIHRoaXMuY3VycmVudExpbmUgPSBudWxsO1xuICAgICAgdGhpcy5waGFzZSA9ICdhY3QzX2hvbGQnO1xuICAgICAgdGhpcy5waGFzZVRpbWVyID0gMDtcbiAgICAgIHJldHVybjtcbiAgICB9XG4gIH1cblxuICBwcml2YXRlIHN0YXJ0TW9vblNjZW5lKCk6IHZvaWQge1xuICAgIHRoaXMucGhhc2UgPSAnYWN0Ml9tb29uJztcbiAgICB0aGlzLnBoYXNlVGltZXIgPSAwO1xuICAgIHRoaXMuZ2xpdGNoU3RhZ2UgPSAwO1xuICAgIHRoaXMuZ2xpdGNoLnJlc2V0KCk7XG4gICAgdGhpcy5tb29uTGluZUluZGV4ID0gMDtcbiAgICB0aGlzLm1vb25Db21pY0hpdFRyaWdnZXJlZCA9IGZhbHNlO1xuICAgIHRoaXMubW9vblBhdXNlZFdhaXRpbmdDbGljayA9IGZhbHNlO1xuICAgIHRoaXMuYXVkaW8uc2V0QmdtTW9kZSgnbW9vbicpO1xuICAgIHBsYXRmb3JtLnNldFRvdWNoQ29udHJvbHMoJ3Bpbmdwb25nJyk7XG5cbiAgICB0aGlzLm1vb24ucmVzZXQoXG4gICAgICAoKSA9PiB0aGlzLmF1ZGlvLnBsYXlTZngoJ3NmeF9wb2NrJywgMC42NSwgMC45NiArIE1hdGgucmFuZG9tKCkgKiAwLjA4KSxcbiAgICAgICgpID0+IHtcbiAgICAgICAgLy8gTG91ZCBjb21pYyB0aHVkLCB0aGVuIHNpbGVuY2UhXG4gICAgICAgIHRoaXMuYXVkaW8uc2V0QmdtTW9kZSgnbm9uZScpO1xuICAgICAgICB0aGlzLmF1ZGlvLnBsYXlTZngoJ3NmeF90aHVkJywgMC45NSk7XG4gICAgICB9XG4gICAgKTtcbiAgICB0aGlzLnN0YXJ0TW9vbkNhcHRpb24oMCk7XG4gIH1cblxuICBwcml2YXRlIHN0YXJ0TW9vbkNhcHRpb24oaWR4OiBudW1iZXIpOiB2b2lkIHtcbiAgICBpZiAoaWR4ID49IE1PT05fTElORVMubGVuZ3RoKSB7XG4gICAgICB0aGlzLmN1cnJlbnRMaW5lID0gbnVsbDtcbiAgICAgIHJldHVybjtcbiAgICB9XG4gICAgY29uc3QgbGluZSA9IE1PT05fTElORVNbaWR4XTtcbiAgICB0aGlzLmN1cnJlbnRMaW5lID0gbGluZTtcbiAgICB0aGlzLnJldmVhbGVkQ2hhcnMgPSAwO1xuICAgIHRoaXMuY2hhclRpbWVyID0gMDtcbiAgICBjb25zdCBwbGFpbkxlbiA9IHBsYWluVGV4dExlbmd0aChsaW5lLnRleHQpO1xuICAgIGNvbnN0IHNjYWxlZEhvbGQgPSBNYXRoLm1pbig2LjIsIE1hdGgubWF4KDIuMiwgMi4wICsgcGxhaW5MZW4gKiAwLjAyMikpO1xuICAgIHRoaXMubW9vbkxpbmVUaW1lciA9IGxpbmUuY2FwdGlvbkR1cmF0aW9uID8/IHNjYWxlZEhvbGQ7XG5cbiAgICBpZiAobGluZS5ldmVudCA9PT0gJ3RyaWdnZXJfc3RhZ2UzJykge1xuICAgICAgdGhpcy5nbGl0Y2hTdGFnZSA9IDM7XG4gICAgICB0aGlzLmF1ZGlvLnNldEJnbU1vZGUoJ21vb25fc3RhZ2UzJyk7XG4gICAgICB0aGlzLmF1ZGlvLnBsYXlTZngoJ3NmeF9nbGl0Y2gnLCAwLjgpO1xuICAgIH1cbiAgfVxuXG4gIHByaXZhdGUgdXBkYXRlVHlwZXdyaXRlcihkdDogbnVtYmVyKTogdm9pZCB7XG4gICAgaWYgKCF0aGlzLmN1cnJlbnRMaW5lKSByZXR1cm47XG4gICAgY29uc3QgdG90YWwgPSBwbGFpblRleHRMZW5ndGgodGhpcy5jdXJyZW50TGluZS50ZXh0KTtcbiAgICBpZiAodGhpcy5yZXZlYWxlZENoYXJzID49IHRvdGFsKSByZXR1cm47XG5cbiAgICB0aGlzLmNoYXJUaW1lciArPSBkdCAqIHRoaXMuY2hhcnNQZXJTZWM7XG4gICAgY29uc3QgcHJldiA9IHRoaXMucmV2ZWFsZWRDaGFycztcbiAgICBjb25zdCBuZXh0ID0gTWF0aC5taW4odG90YWwsIE1hdGguZmxvb3IodGhpcy5yZXZlYWxlZENoYXJzICsgdGhpcy5jaGFyVGltZXIpKTtcbiAgICBpZiAobmV4dCA+IHByZXYpIHtcbiAgICAgIHRoaXMuY2hhclRpbWVyIC09IG5leHQgLSBwcmV2O1xuICAgICAgdGhpcy5yZXZlYWxlZENoYXJzID0gbmV4dDtcbiAgICAgIGNvbnN0IHBsYWluID0gdGhpcy5jdXJyZW50TGluZS50ZXh0LnJlcGxhY2UoL1xcKlxcKi9nLCAnJyk7XG4gICAgICBjb25zdCBjaCA9IHBsYWluW25leHQgLSAxXTtcbiAgICAgIGlmIChjaCAmJiBjaCAhPT0gJyAnICYmIGNoICE9PSAnLicgJiYgY2ggIT09ICcsJykge1xuICAgICAgICB0aGlzLmF1ZGlvLnBsYXlCbGlwKHRoaXMuY3VycmVudExpbmUuc3BlYWtlciwgQm9vbGVhbih0aGlzLmN1cnJlbnRMaW5lLmlzVGhvdWdodCkpO1xuICAgICAgfVxuICAgIH1cbiAgfVxuXG4gIHByaXZhdGUgdXBkYXRlQmxpbmtzKGR0OiBudW1iZXIpOiB2b2lkIHtcbiAgICB0aGlzLnlCbGlua1RpbWVyIC09IGR0O1xuICAgIGlmICh0aGlzLnlCbGlua1RpbWVyIDw9IDApIHtcbiAgICAgIHRoaXMueUJsaW5raW5nID0gIXRoaXMueUJsaW5raW5nO1xuICAgICAgdGhpcy55QmxpbmtUaW1lciA9IHRoaXMueUJsaW5raW5nID8gMC4xNCA6IDMuMCArIE1hdGgucmFuZG9tKCkgKiAyLjA7XG4gICAgfVxuICAgIHRoaXMuaUJsaW5rVGltZXIgLT0gZHQ7XG4gICAgaWYgKHRoaXMuaUJsaW5rVGltZXIgPD0gMCkge1xuICAgICAgdGhpcy5pQmxpbmtpbmcgPSAhdGhpcy5pQmxpbmtpbmc7XG4gICAgICB0aGlzLmlCbGlua1RpbWVyID0gdGhpcy5pQmxpbmtpbmcgPyAwLjE0IDogMy4yICsgTWF0aC5yYW5kb20oKSAqIDEuODtcbiAgICB9XG4gIH1cblxuICBwdWJsaWMgc3RlcChkdDogbnVtYmVyKTogdm9pZCB7XG4gICAgY29uc3Qgc2FmZUR0ID0gTWF0aC5taW4oMC4wNSwgTWF0aC5tYXgoMCwgZHQpKTtcbiAgICB0aGlzLmVsYXBzZWRUb3RhbCArPSBzYWZlRHQ7XG4gICAgdGhpcy5wb2xsR2FtZXBhZCgpO1xuICAgIHRoaXMudXBkYXRlQmxpbmtzKHNhZmVEdCk7XG4gICAgdGhpcy5yb29tLnVwZGF0ZShzYWZlRHQpO1xuICAgIHRoaXMuYXVkaW8udXBkYXRlKHNhZmVEdCwgdGhpcy5nbGl0Y2hTdGFnZSk7XG4gICAgdGhpcy5nbGl0Y2gudXBkYXRlKHNhZmVEdCwgdGhpcy5nbGl0Y2hTdGFnZSwgKCkgPT4ge1xuICAgICAgaWYgKHRoaXMuZ2xpdGNoU3RhZ2UgPj0gMSkge1xuICAgICAgICB0aGlzLmF1ZGlvLnBsYXlTZngoJ3NmeF9nbGl0Y2gnLCB0aGlzLmdsaXRjaFN0YWdlID09PSAzID8gMC41IDogMC4zLCAwLjkgKyBNYXRoLnJhbmRvbSgpICogMC4yNSk7XG4gICAgICB9XG4gICAgfSk7XG5cbiAgICAvLyBDaG9pY2UgY2FyZCByZWZ1c2FsIHNoYWtlXG4gICAgaWYgKHRoaXMuc2hha2luZ0Nob2ljZSkge1xuICAgICAgdGhpcy5zaGFrZVRpbWVyIC09IHNhZmVEdDtcbiAgICAgIGlmICh0aGlzLnNoYWtlVGltZXIgPD0gMCkge1xuICAgICAgICBjb25zdCByZWZ1c2VkS2V5ID0gdGhpcy5zaGFraW5nQ2hvaWNlO1xuICAgICAgICB0aGlzLnNoYWtpbmdDaG9pY2UgPSBudWxsO1xuICAgICAgICB0aGlzLnBoYXNlID0gJ2FjdDJfY2hvaWNlX3JlcGx5JztcbiAgICAgICAgdGhpcy5zZXREaWFsb2d1ZUxpbmUoe1xuICAgICAgICAgIGlkOiBgY2hvaWNlXyR7cmVmdXNlZEtleX1gLFxuICAgICAgICAgIHNwZWFrZXI6ICdZb3VzZWYnLFxuICAgICAgICAgIHRleHQ6IENIT0lDRV9SRVBMSUVTW3JlZnVzZWRLZXldLFxuICAgICAgICAgIHlvdXNlZlBvc2U6ICdzZWF0ZWRfdGhpbmtpbmcnLFxuICAgICAgICAgIGludGVydmlld2VyUG9zZTogJ3NlYXRlZF9hbXVzZWQnLFxuICAgICAgICB9KTtcbiAgICAgIH1cbiAgICB9XG5cbiAgICBpZiAodGhpcy5waGFzZSA9PT0gJ2FjdDFfd2Fsa19pbicpIHtcbiAgICAgIHRoaXMucGhhc2VUaW1lciArPSBzYWZlRHQ7XG4gICAgICBpZiAodGhpcy5zaXRUaW1lciA8IDApIHtcbiAgICAgICAgdGhpcy55b3VzZWZYIC09IDUwICogc2FmZUR0O1xuICAgICAgICBjb25zdCB3YWxrQ3ljbGU6IFlvdXNlZlBvc2VbXSA9IFsnd2FsazEnLCAnc3RhbmRpbmcnLCAnd2FsazInLCAnc3RhbmRpbmcnXTtcbiAgICAgICAgdGhpcy55b3VzZWZQb3NlID0gd2Fsa0N5Y2xlW01hdGguZmxvb3IodGhpcy5waGFzZVRpbWVyICogNykgJSB3YWxrQ3ljbGUubGVuZ3RoXTtcbiAgICAgICAgaWYgKHRoaXMueW91c2VmWCA8PSAyMjgpIHtcbiAgICAgICAgICB0aGlzLnlvdXNlZlggPSAyMjg7XG4gICAgICAgICAgdGhpcy55b3VzZWZQb3NlID0gJ3NlYXRlZF9uZXV0cmFsJztcbiAgICAgICAgICB0aGlzLnNpdFRpbWVyID0gMDtcbiAgICAgICAgfVxuICAgICAgfSBlbHNlIHtcbiAgICAgICAgLy8gU21vb3RoIHNpdC1kb3duIGhvcC9zZXR0bGUgb250byB0aGUgY2hhaXIgc2VhdCAoMTAzIC0+IDg4IG92ZXIgMC4yNHMpXG4gICAgICAgIHRoaXMuc2l0VGltZXIgKz0gc2FmZUR0O1xuICAgICAgICBjb25zdCB0ID0gTWF0aC5taW4oMSwgdGhpcy5zaXRUaW1lciAvIDAuMjQpO1xuICAgICAgICBjb25zdCBlYXNlID0gMSAtICgxIC0gdCkgKiAoMSAtIHQpO1xuICAgICAgICB0aGlzLnlvdXNlZlkgPSBNYXRoLnJvdW5kKDEwMyArICg4OCAtIDEwMykgKiBlYXNlKTtcbiAgICAgICAgdGhpcy55b3VzZWZQb3NlID0gJ3NlYXRlZF9uZXV0cmFsJztcbiAgICAgICAgaWYgKHQgPj0gMSkge1xuICAgICAgICAgIHRoaXMueW91c2VmWSA9IDg4O1xuICAgICAgICAgIHRoaXMuc2l0VGltZXIgPSAtMTtcbiAgICAgICAgICB0aGlzLnBoYXNlID0gJ2FjdDFfZGlhbG9ndWUnO1xuICAgICAgICAgIHRoaXMubGluZUluZGV4ID0gMDtcbiAgICAgICAgICB0aGlzLnNldERpYWxvZ3VlTGluZShBQ1QxX0FORF9BQ1QyX0xJTkVTWzBdKTtcbiAgICAgICAgfVxuICAgICAgfVxuICAgIH0gZWxzZSBpZiAoXG4gICAgICB0aGlzLnBoYXNlID09PSAnYWN0MV9kaWFsb2d1ZScgfHxcbiAgICAgIHRoaXMucGhhc2UgPT09ICdhY3QyX2RpYWxvZ3VlJyB8fFxuICAgICAgdGhpcy5waGFzZSA9PT0gJ2FjdDJfY2hvaWNlX3JlcGx5JyB8fFxuICAgICAgdGhpcy5waGFzZSA9PT0gJ2FjdDNfZGlhbG9ndWUnIHx8XG4gICAgICB0aGlzLnBoYXNlID09PSAnYWN0M19maW5hbF9saW5lJ1xuICAgICkge1xuICAgICAgdGhpcy51cGRhdGVUeXBld3JpdGVyKHNhZmVEdCk7XG4gICAgfSBlbHNlIGlmICh0aGlzLnBoYXNlID09PSAnYWN0Ml9sYXVuY2gnKSB7XG4gICAgICB0aGlzLnBoYXNlVGltZXIgKz0gc2FmZUR0O1xuICAgICAgaWYgKHRoaXMucGhhc2VUaW1lciA+PSAwLjY1KSB7XG4gICAgICAgIHRoaXMucGhhc2UgPSAnYWN0Ml93aXBlX3RvX21vb24nO1xuICAgICAgICB0aGlzLndpcGVQcm9ncmVzcyA9IDA7XG4gICAgICB9XG4gICAgfSBlbHNlIGlmICh0aGlzLnBoYXNlID09PSAnYWN0Ml93aXBlX3RvX21vb24nKSB7XG4gICAgICB0aGlzLndpcGVQcm9ncmVzcyArPSBzYWZlRHQgKiAxLjQ1O1xuICAgICAgaWYgKHRoaXMud2lwZVByb2dyZXNzID49IDEpIHtcbiAgICAgICAgdGhpcy53aXBlUHJvZ3Jlc3MgPSAxO1xuICAgICAgICB0aGlzLnN0YXJ0TW9vblNjZW5lKCk7XG4gICAgICB9XG4gICAgfSBlbHNlIGlmICh0aGlzLnBoYXNlID09PSAnYWN0Ml9tb29uJykge1xuICAgICAgdGhpcy51cGRhdGVUeXBld3JpdGVyKHNhZmVEdCk7XG5cbiAgICAgIGNvbnN0IHVwID1cbiAgICAgICAgdGhpcy5rZXlzLmhhcygnQXJyb3dVcCcpIHx8XG4gICAgICAgIHRoaXMua2V5cy5oYXMoJ0tleVcnKSB8fFxuICAgICAgICB0aGlzLmtleXMuaGFzKCdHYW1lcGFkVXAnKSB8fFxuICAgICAgICAoIXRoaXMubW9vbi5pc1BhdXNlZEZpdmVZZWFyICYmIHRoaXMua2V5cy5oYXMoJ1NwYWNlJykpO1xuICAgICAgY29uc3QgZG93biA9IHRoaXMua2V5cy5oYXMoJ0Fycm93RG93bicpIHx8IHRoaXMua2V5cy5oYXMoJ0tleVMnKSB8fCB0aGlzLmtleXMuaGFzKCdHYW1lcGFkRG93bicpO1xuICAgICAgdGhpcy5tb29uLnVwZGF0ZShzYWZlRHQsIHtcbiAgICAgICAgdXAsXG4gICAgICAgIGRvd24sXG4gICAgICAgIHBvaW50ZXJBY3RpdmU6IHRoaXMucG9pbnRlckFjdGl2ZSxcbiAgICAgICAgcG9pbnRlclk6IHRoaXMucG9pbnRlclksXG4gICAgICB9KTtcblxuICAgICAgLy8gQWR2YW5jZSBhdXRvLXRpbWVkIGNhcHRpb25zIGR1cmluZyBtb29uIHBpbmctcG9uZyAoaG9sZCB0aW1lciBzdGFydHMgYWZ0ZXIgdHlwaW5nIGZpbmlzaGVzKVxuICAgICAgY29uc3QgbW9vbkxpbmVGaW5pc2hlZFR5cGluZyA9IHRoaXMuY3VycmVudExpbmVcbiAgICAgICAgPyB0aGlzLnJldmVhbGVkQ2hhcnMgPj0gcGxhaW5UZXh0TGVuZ3RoKHRoaXMuY3VycmVudExpbmUudGV4dClcbiAgICAgICAgOiBmYWxzZTtcbiAgICAgIGlmICh0aGlzLmN1cnJlbnRMaW5lICYmICF0aGlzLm1vb24uaXNQYXVzZWRGaXZlWWVhciAmJiAhdGhpcy5tb29uQ29taWNIaXRUcmlnZ2VyZWQpIHtcbiAgICAgICAgaWYgKG1vb25MaW5lRmluaXNoZWRUeXBpbmcpIHtcbiAgICAgICAgICB0aGlzLm1vb25MaW5lVGltZXIgLT0gc2FmZUR0O1xuICAgICAgICAgIGlmICh0aGlzLm1vb25MaW5lVGltZXIgPD0gMCkge1xuICAgICAgICAgICAgaWYgKHRoaXMuY3VycmVudExpbmUuZXZlbnQgPT09ICdwYXVzZV9maXZlX3llYXJzJykge1xuICAgICAgICAgICAgICAvLyBTY3JpcHRlZCA1LXllYXIgZnJlZXplIVxuICAgICAgICAgICAgICB0aGlzLm1vb24uaXNQYXVzZWRGaXZlWWVhciA9IHRydWU7XG4gICAgICAgICAgICAgIHRoaXMubW9vblBhdXNlZFdhaXRpbmdDbGljayA9IHRydWU7XG4gICAgICAgICAgICAgIHRoaXMuYXVkaW8ucGxheVNmeCgnc2Z4X3BhdXNlJywgMC42NSk7XG4gICAgICAgICAgICAgIHRoaXMubW9vbkxpbmVJbmRleCsrO1xuICAgICAgICAgICAgICB0aGlzLnN0YXJ0TW9vbkNhcHRpb24odGhpcy5tb29uTGluZUluZGV4KTtcbiAgICAgICAgICAgIH0gZWxzZSBpZiAodGhpcy5jdXJyZW50TGluZS5ldmVudCA9PT0gJ3RyaWdnZXJfY29taWNfaGl0Jykge1xuICAgICAgICAgICAgICAvLyBTY3JpcHRlZCBjb21pYyBiYWxsIGhpdCBvbiBZb3VzZWYhXG4gICAgICAgICAgICAgIHRoaXMubW9vbkNvbWljSGl0VHJpZ2dlcmVkID0gdHJ1ZTtcbiAgICAgICAgICAgICAgdGhpcy5tb29uLnRyaWdnZXJDb21pY0hpdCgpO1xuICAgICAgICAgICAgfSBlbHNlIHtcbiAgICAgICAgICAgICAgdGhpcy5tb29uTGluZUluZGV4Kys7XG4gICAgICAgICAgICAgIHRoaXMuc3RhcnRNb29uQ2FwdGlvbih0aGlzLm1vb25MaW5lSW5kZXgpO1xuICAgICAgICAgICAgfVxuICAgICAgICAgIH1cbiAgICAgICAgfVxuICAgICAgfSBlbHNlIGlmICh0aGlzLm1vb24uaXNQYXVzZWRGaXZlWWVhciAmJiB0aGlzLmN1cnJlbnRMaW5lKSB7XG4gICAgICAgIC8vIEFsc28gYXV0by1yZXN1bWUgZ2VudGx5IGFmdGVyIHJlYWRpbmcgcGF1c2UgbGluZSBzbyBwbGF5ZXIgbmV2ZXIgZ2V0cyBzdHVja1xuICAgICAgICBpZiAobW9vbkxpbmVGaW5pc2hlZFR5cGluZykge1xuICAgICAgICAgIHRoaXMubW9vbkxpbmVUaW1lciAtPSBzYWZlRHQ7XG4gICAgICAgICAgaWYgKHRoaXMubW9vbkxpbmVUaW1lciA8PSAtMS4yKSB7XG4gICAgICAgICAgICB0aGlzLm1vb24uaXNQYXVzZWRGaXZlWWVhciA9IGZhbHNlO1xuICAgICAgICAgICAgdGhpcy5tb29uUGF1c2VkV2FpdGluZ0NsaWNrID0gZmFsc2U7XG4gICAgICAgICAgICB0aGlzLm1vb25MaW5lSW5kZXgrKztcbiAgICAgICAgICAgIHRoaXMuc3RhcnRNb29uQ2FwdGlvbih0aGlzLm1vb25MaW5lSW5kZXgpO1xuICAgICAgICAgIH1cbiAgICAgICAgfVxuICAgICAgfVxuXG4gICAgICAvLyBBZnRlciBjb21pYyBoaXQgZmxhdCBvbiB0YWJsZSwgZmFkZSBvdXQgdG8gQWN0IDNcbiAgICAgIGlmICh0aGlzLm1vb24uaGl0U3RhdGUgPT09ICdmbGF0JyAmJiB0aGlzLm1vb24uaGl0VGltZXIgPj0gMS43NSkge1xuICAgICAgICB0aGlzLnBoYXNlID0gJ2FjdDJfbW9vbl9mYWRlX291dCc7XG4gICAgICAgIHRoaXMuZmFkZUFscGhhID0gMDtcbiAgICAgICAgdGhpcy5jdXJyZW50TGluZSA9IG51bGw7XG4gICAgICAgIHRoaXMuZ2xpdGNoU3RhZ2UgPSAwO1xuICAgICAgICB0aGlzLmdsaXRjaC5yZXNldCgpO1xuICAgICAgfVxuICAgIH0gZWxzZSBpZiAodGhpcy5waGFzZSA9PT0gJ2FjdDJfbW9vbl9mYWRlX291dCcpIHtcbiAgICAgIHRoaXMuZmFkZUFscGhhICs9IHNhZmVEdCAqIDEuMTtcbiAgICAgIGlmICh0aGlzLmZhZGVBbHBoYSA+PSAxKSB7XG4gICAgICAgIHRoaXMuZmFkZUFscGhhID0gMTtcbiAgICAgICAgdGhpcy5hY3QgPSAzO1xuICAgICAgICB0aGlzLnlvdXNlZlggPSAyMjg7XG4gICAgICAgIHRoaXMueW91c2VmWSA9IDg4O1xuICAgICAgICB0aGlzLnlvdXNlZlBvc2UgPSAnc2VhdGVkX2ZsdXN0ZXJlZCc7XG4gICAgICAgIHRoaXMuaW50ZXJ2aWV3ZXJQb3NlID0gJ3NlYXRlZF93YWl0aW5nJztcbiAgICAgICAgdGhpcy5waGFzZSA9ICdhY3QzX2ZhZGVfaW4nO1xuICAgICAgICB0aGlzLmF1ZGlvLnNldEJnbU1vZGUoJ3Jvb21fd2FybScpO1xuICAgICAgICBwbGF0Zm9ybS5zZXRUb3VjaENvbnRyb2xzKCdkaWFsb2d1ZScpO1xuICAgICAgfVxuICAgIH0gZWxzZSBpZiAodGhpcy5waGFzZSA9PT0gJ2FjdDNfZmFkZV9pbicpIHtcbiAgICAgIHRoaXMuZmFkZUFscGhhIC09IHNhZmVEdCAqIDEuMDtcbiAgICAgIGlmICh0aGlzLmZhZGVBbHBoYSA8PSAwKSB7XG4gICAgICAgIHRoaXMuZmFkZUFscGhhID0gMDtcbiAgICAgICAgdGhpcy5waGFzZSA9ICdhY3QzX2RpYWxvZ3VlJztcbiAgICAgICAgdGhpcy5saW5lSW5kZXggPSAwO1xuICAgICAgICB0aGlzLnNldERpYWxvZ3VlTGluZShBQ1QzX0xJTkVTWzBdKTtcbiAgICAgIH1cbiAgICB9IGVsc2UgaWYgKHRoaXMucGhhc2UgPT09ICdhY3QzX3pvb20nKSB7XG4gICAgICB0aGlzLnBoYXNlVGltZXIgKz0gc2FmZUR0O1xuICAgICAgLy8gU3RlcHBlZCB3aG9sZS1waXhlbCB6b29tOiAxeCAtPiAyeCB6b29tZWQgaW4gb24gWW91c2VmIHNpdHRpbmcgYXQgdGhlIGRlc2tcbiAgICAgIGlmICh0aGlzLnBoYXNlVGltZXIgPCAwLjc1KSB7XG4gICAgICAgIHRoaXMuem9vbUxldmVsID0gMTtcbiAgICAgIH0gZWxzZSB7XG4gICAgICAgIHRoaXMuem9vbUxldmVsID0gMjtcbiAgICAgICAgaWYgKHRoaXMucGhhc2VUaW1lciA+PSAxLjU1KSB7XG4gICAgICAgICAgdGhpcy5waGFzZSA9ICdhY3QzX2ZpbmFsX2xpbmUnO1xuICAgICAgICAgIHRoaXMuc2V0RGlhbG9ndWVMaW5lKEZJTkFMX0xJTkUpO1xuICAgICAgICB9XG4gICAgICB9XG4gICAgfSBlbHNlIGlmICh0aGlzLnBoYXNlID09PSAnYWN0M19ob2xkJykge1xuICAgICAgdGhpcy5waGFzZVRpbWVyICs9IHNhZmVEdDtcbiAgICAgIC8vIEhvbGQgb24gWW91c2VmIGF0IHRoZSBkZXNrIGZvciBhIGJlYXQsIHRoZW4gY3V0IHRvIGJsYWNrXG4gICAgICBpZiAodGhpcy5waGFzZVRpbWVyID49IDEuNikge1xuICAgICAgICB0aGlzLnBoYXNlID0gJ2VuZGluZ19ibGFjayc7XG4gICAgICAgIHRoaXMucGhhc2VUaW1lciA9IDA7XG4gICAgICAgIHRoaXMuYXVkaW8uc2V0QmdtTW9kZSgnbm9uZScpO1xuICAgICAgfVxuICAgIH0gZWxzZSBpZiAodGhpcy5waGFzZSA9PT0gJ2VuZGluZ19ibGFjaycpIHtcbiAgICAgIHRoaXMucGhhc2VUaW1lciArPSBzYWZlRHQ7XG4gICAgfVxuICB9XG5cbiAgcHJpdmF0ZSByZW5kZXIoKTogdm9pZCB7XG4gICAgY29uc3QgY3R4ID0gdGhpcy5jdHg7XG4gICAgY3R4LmltYWdlU21vb3RoaW5nRW5hYmxlZCA9IGZhbHNlO1xuICAgIGN0eC5maWxsU3R5bGUgPSBQQUwubmVhckJsYWNrO1xuICAgIGN0eC5maWxsUmVjdCgwLCAwLCBJTlRFUk5BTF9XLCBJTlRFUk5BTF9IKTtcblxuICAgIC8vIDEuIFJlbmRlciBhY3RpdmUgc2NlbmVcbiAgICBpZiAodGhpcy5waGFzZSA9PT0gJ2VuZGluZ19ibGFjaycpIHtcbiAgICAgIHRoaXMucmVuZGVyRW5kaW5nQmxhY2soY3R4KTtcbiAgICB9IGVsc2UgaWYgKHRoaXMucGhhc2UgPT09ICdhY3QyX21vb24nIHx8IHRoaXMucGhhc2UgPT09ICdhY3QyX21vb25fZmFkZV9vdXQnKSB7XG4gICAgICB0aGlzLm1vb24ucmVuZGVyKGN0eCwgdGhpcy5zcHJpdGVzLCB7IHlvdXNlZlRhbGtpbmc6IGZhbHNlLCBpbnRlcnZpZXdlclRhbGtpbmc6IGZhbHNlIH0pO1xuICAgIH0gZWxzZSBpZiAodGhpcy5waGFzZSA9PT0gJ2FjdDJfd2lwZV90b19tb29uJykge1xuICAgICAgdGhpcy5yZW5kZXJSb29tQ3VycmVudChjdHgpO1xuICAgICAgdGhpcy5yZW5kZXJQaXhlbEJsb2NrV2lwZShjdHgsIHRoaXMud2lwZVByb2dyZXNzKTtcbiAgICB9IGVsc2Uge1xuICAgICAgdGhpcy5yZW5kZXJSb29tQ3VycmVudChjdHgpO1xuICAgIH1cblxuICAgIC8vIDIuIEFwcGx5IDMtc3RhZ2UgcGxheWZ1bCBnbGl0Y2ggcG9zdC1wcm9jZXNzIChvbmx5IHdoZW4gYWN0aXZlKVxuICAgIGlmICh0aGlzLmdsaXRjaFN0YWdlID4gMCAmJiB0aGlzLnBoYXNlICE9PSAnZW5kaW5nX2JsYWNrJykge1xuICAgICAgdGhpcy5nbGl0Y2guYXBwbHkoY3R4LCB0aGlzLmdsaXRjaFN0YWdlKTtcbiAgICB9XG5cbiAgICAvLyAzLiBSZW5kZXIgVUkgb3ZlcmxheXMgb24gdGhlIGV4YWN0IHNhbWUgMzIweDE4MCBwaXhlbCBncmlkXG4gICAgaWYgKHRoaXMucGhhc2UgPT09ICd0aXRsZScpIHtcbiAgICAgIHRoaXMucmVuZGVyVGl0bGVPdmVybGF5KGN0eCk7XG4gICAgfSBlbHNlIGlmICh0aGlzLnBoYXNlID09PSAnYWN0Ml9jaG9pY2UnKSB7XG4gICAgICB0aGlzLnJlbmRlckNob2ljZUNhcmRzKGN0eCk7XG4gICAgfSBlbHNlIGlmICh0aGlzLnBoYXNlID09PSAnYWN0Ml9tb29uJykge1xuICAgICAgdGhpcy5yZW5kZXJNb29uVUkoY3R4KTtcbiAgICB9IGVsc2UgaWYgKHRoaXMuY3VycmVudExpbmUpIHtcbiAgICAgIGlmICh0aGlzLmN1cnJlbnRMaW5lLmlzVGhvdWdodCkge1xuICAgICAgICB0aGlzLnJlbmRlclRob3VnaHRCdWJibGUoY3R4LCB0aGlzLmN1cnJlbnRMaW5lKTtcbiAgICAgIH0gZWxzZSB7XG4gICAgICAgIHRoaXMucmVuZGVyRGlhbG9ndWVCb3goY3R4LCB0aGlzLmN1cnJlbnRMaW5lKTtcbiAgICAgIH1cbiAgICB9XG5cbiAgICAvLyA0LiBDbGVhbiBmYWRlLXRvLWJsYWNrIHRyYW5zaXRpb25cbiAgICBpZiAodGhpcy5mYWRlQWxwaGEgPiAwKSB7XG4gICAgICBjb25zdCBhID0gTWF0aC5taW4oMSwgTWF0aC5tYXgoMCwgdGhpcy5mYWRlQWxwaGEpKTtcbiAgICAgIGN0eC5maWxsU3R5bGUgPSBgcmdiYSgxMSwgMTEsIDIwLCAke2F9KWA7XG4gICAgICBjdHguZmlsbFJlY3QoMCwgMCwgSU5URVJOQUxfVywgSU5URVJOQUxfSCk7XG4gICAgfVxuXG4gICAgLy8gNS4gVGlueSB1bm9idHJ1c2l2ZSBwaXhlbCBtdXRlIGJ1dHRvbiAodG9wLWxlZnQsIGhpZGRlbiBvbiBibGFjayBlbmRpbmcpXG4gICAgaWYgKHRoaXMucGhhc2UgIT09ICdlbmRpbmdfYmxhY2snKSB7XG4gICAgICB0aGlzLnJlbmRlck11dGVJY29uKGN0eCk7XG4gICAgfVxuXG4gICAgLy8gNi4gQmxpdCAzMjB4MTgwIGJ1ZmZlciB0byBkaXNwbGF5IGNhbnZhcyB3aXRoIGNhbWVyYSBzaGFrZSAod2hvbGUgcGl4ZWxzIG9ubHkhKVxuICAgIHRoaXMuZGlzcGxheUN0eC5pbWFnZVNtb290aGluZ0VuYWJsZWQgPSBmYWxzZTtcbiAgICB0aGlzLmRpc3BsYXlDdHguZmlsbFN0eWxlID0gUEFMLm5lYXJCbGFjaztcbiAgICB0aGlzLmRpc3BsYXlDdHguZmlsbFJlY3QoMCwgMCwgSU5URVJOQUxfVywgSU5URVJOQUxfSCk7XG4gICAgdGhpcy5kaXNwbGF5Q3R4LmRyYXdJbWFnZSh0aGlzLmJ1ZmZlciwgdGhpcy5nbGl0Y2guc2hha2VYLCB0aGlzLmdsaXRjaC5zaGFrZVkpO1xuICB9XG5cbiAgcHJpdmF0ZSByZW5kZXJSb29tQ3VycmVudChjdHg6IENhbnZhc1JlbmRlcmluZ0NvbnRleHQyRCk6IHZvaWQge1xuICAgIGNvbnN0IGxhdW5jaE9mZnNldFkgPVxuICAgICAgdGhpcy5waGFzZSA9PT0gJ2FjdDJfbGF1bmNoJ1xuICAgICAgICA/IC1NYXRoLnJvdW5kKHRoaXMucGhhc2VUaW1lciAqIHRoaXMucGhhc2VUaW1lciAqIDM2MClcbiAgICAgICAgOiB0aGlzLnBoYXNlID09PSAnYWN0Ml93aXBlX3RvX21vb24nXG4gICAgICAgICAgPyAtMjAwXG4gICAgICAgICAgOiAwO1xuXG4gICAgLy8gV2hvbGUtcGl4ZWwgMnggem9vbSBvbiBZb3VzZWYgc2l0dGluZyBhdCB0aGUgZGVzayBmb3IgdGhlIEFjdCAzIGZpbmFsZVxuICAgIGNvbnN0IGlzWm9vbWVkT25Zb3VzZWYgPVxuICAgICAgKHRoaXMucGhhc2UgPT09ICdhY3QzX3pvb20nICYmIHRoaXMuem9vbUxldmVsID09PSAyKSB8fFxuICAgICAgdGhpcy5waGFzZSA9PT0gJ2FjdDNfZmluYWxfbGluZScgfHxcbiAgICAgIHRoaXMucGhhc2UgPT09ICdhY3QzX2hvbGQnO1xuXG4gICAgaWYgKGlzWm9vbWVkT25Zb3VzZWYpIHtcbiAgICAgIGNvbnN0IHRtcCA9IGRvY3VtZW50LmNyZWF0ZUVsZW1lbnQoJ2NhbnZhcycpO1xuICAgICAgdG1wLndpZHRoID0gSU5URVJOQUxfVztcbiAgICAgIHRtcC5oZWlnaHQgPSBJTlRFUk5BTF9IO1xuICAgICAgY29uc3QgdGN0eCA9IHRtcC5nZXRDb250ZXh0KCcyZCcpITtcbiAgICAgIHRjdHguaW1hZ2VTbW9vdGhpbmdFbmFibGVkID0gZmFsc2U7XG4gICAgICB0aGlzLnJvb20ucmVuZGVyKHRjdHgsIHRoaXMuc3ByaXRlcywge1xuICAgICAgICB5b3VzZWZYOiB0aGlzLnlvdXNlZlgsXG4gICAgICAgIHlvdXNlZlk6IHRoaXMueW91c2VmWSxcbiAgICAgICAgeW91c2VmUG9zZTogJ2ZhY2luZ19jYW1lcmEnLFxuICAgICAgICB5b3VzZWZWaXNpYmxlOiB0cnVlLFxuICAgICAgICB5b3VzZWZUYWxraW5nOiBmYWxzZSxcbiAgICAgICAgeW91c2VmQmxpbmtpbmc6IGZhbHNlLFxuICAgICAgICBpbnRlcnZpZXdlclg6IHRoaXMuaW50ZXJ2aWV3ZXJYLFxuICAgICAgICBpbnRlcnZpZXdlclk6IHRoaXMuaW50ZXJ2aWV3ZXJZLFxuICAgICAgICBpbnRlcnZpZXdlclBvc2U6IHRoaXMuaW50ZXJ2aWV3ZXJQb3NlLFxuICAgICAgICBpbnRlcnZpZXdlclRhbGtpbmc6IGZhbHNlLFxuICAgICAgICBpbnRlcnZpZXdlckJsaW5raW5nOiBmYWxzZSxcbiAgICAgICAgd2FybWVyQWN0MzogdHJ1ZSxcbiAgICAgICAgZ2xpdGNoOiB0aGlzLmdsaXRjaCxcbiAgICAgIH0pO1xuICAgICAgLy8gQ2VudGVyIDJ4IHdob2xlLXBpeGVsIHpvb20gb24gWW91c2VmIHNpdHRpbmcgYXQgdGhlIGRlc2tcbiAgICAgIGN0eC5pbWFnZVNtb290aGluZ0VuYWJsZWQgPSBmYWxzZTtcbiAgICAgIGN0eC5kcmF3SW1hZ2UodG1wLCAxNjAsIDU2LCAxNjAsIDkwLCAwLCAwLCAzMjAsIDE4MCk7XG4gICAgICByZXR1cm47XG4gICAgfVxuXG4gICAgdGhpcy5yb29tLnJlbmRlcihjdHgsIHRoaXMuc3ByaXRlcywge1xuICAgICAgeW91c2VmWDogdGhpcy55b3VzZWZYLFxuICAgICAgeW91c2VmWTogdGhpcy55b3VzZWZZLFxuICAgICAgeW91c2VmUG9zZTogdGhpcy55b3VzZWZQb3NlLFxuICAgICAgeW91c2VmVmlzaWJsZTogdGhpcy55b3VzZWZWaXNpYmxlLFxuICAgICAgeW91c2VmVGFsa2luZzogZmFsc2UsXG4gICAgICB5b3VzZWZCbGlua2luZzogZmFsc2UsXG4gICAgICBpbnRlcnZpZXdlclg6IHRoaXMuaW50ZXJ2aWV3ZXJYLFxuICAgICAgaW50ZXJ2aWV3ZXJZOiB0aGlzLmludGVydmlld2VyWSxcbiAgICAgIGludGVydmlld2VyUG9zZTogdGhpcy5pbnRlcnZpZXdlclBvc2UsXG4gICAgICBpbnRlcnZpZXdlclRhbGtpbmc6IGZhbHNlLFxuICAgICAgaW50ZXJ2aWV3ZXJCbGlua2luZzogZmFsc2UsXG4gICAgICB3YXJtZXJBY3QzOiB0aGlzLmFjdCA9PT0gMyxcbiAgICAgIGdsaXRjaDogdGhpcy5nbGl0Y2gsXG4gICAgICBsYXVuY2hPZmZzZXRZLFxuICAgIH0pO1xuICB9XG5cbiAgcHJpdmF0ZSByZW5kZXJQaXhlbEJsb2NrV2lwZShjdHg6IENhbnZhc1JlbmRlcmluZ0NvbnRleHQyRCwgcHJvZ3Jlc3M6IG51bWJlcik6IHZvaWQge1xuICAgIC8vIFBpeGVsLWJsb2NrIHdpcGUgaW50byB0aGUgbW9vbiBzY2VuZSAoOHg4IGJsb2NrcyBzd2VlcGluZyBpbilcbiAgICBjb25zdCBtb29uQnVmID0gZG9jdW1lbnQuY3JlYXRlRWxlbWVudCgnY2FudmFzJyk7XG4gICAgbW9vbkJ1Zi53aWR0aCA9IElOVEVSTkFMX1c7XG4gICAgbW9vbkJ1Zi5oZWlnaHQgPSBJTlRFUk5BTF9IO1xuICAgIGNvbnN0IG1jdHggPSBtb29uQnVmLmdldENvbnRleHQoJzJkJykhO1xuICAgIG1jdHguaW1hZ2VTbW9vdGhpbmdFbmFibGVkID0gZmFsc2U7XG4gICAgdGhpcy5tb29uLnJlbmRlcihtY3R4LCB0aGlzLnNwcml0ZXMsIHsgeW91c2VmVGFsa2luZzogZmFsc2UsIGludGVydmlld2VyVGFsa2luZzogZmFsc2UgfSk7XG5cbiAgICBjb25zdCBibG9jayA9IDEwO1xuICAgIGNvbnN0IGNvbHMgPSBNYXRoLmNlaWwoSU5URVJOQUxfVyAvIGJsb2NrKTtcbiAgICBjb25zdCByb3dzID0gTWF0aC5jZWlsKElOVEVSTkFMX0ggLyBibG9jayk7XG4gICAgZm9yIChsZXQgciA9IDA7IHIgPCByb3dzOyByKyspIHtcbiAgICAgIGZvciAobGV0IGMgPSAwOyBjIDwgY29sczsgYysrKSB7XG4gICAgICAgIGNvbnN0IHRocmVzaG9sZCA9IChjIC8gY29scykgKiAwLjY1ICsgKCgociAqIDcgKyBjICogMTMpICUgMTEpIC8gMTEpICogMC4zNTtcbiAgICAgICAgaWYgKHByb2dyZXNzID4gdGhyZXNob2xkKSB7XG4gICAgICAgICAgY3R4LmRyYXdJbWFnZShtb29uQnVmLCBjICogYmxvY2ssIHIgKiBibG9jaywgYmxvY2ssIGJsb2NrLCBjICogYmxvY2ssIHIgKiBibG9jaywgYmxvY2ssIGJsb2NrKTtcbiAgICAgICAgfVxuICAgICAgfVxuICAgIH1cbiAgfVxuXG4gIHByaXZhdGUgcmVuZGVyVGl0bGVPdmVybGF5KGN0eDogQ2FudmFzUmVuZGVyaW5nQ29udGV4dDJEKTogdm9pZCB7XG4gICAgLy8gQ3Jpc3AgZGFyayBwYW5lbCBpbiB1cHBlci1jZW50ZXIgd2FsbCAoZGlhbG9ndWUgYm94IGFlc3RoZXRpYylcbiAgICBjb25zdCBieCA9IDY4O1xuICAgIGNvbnN0IGJ5ID0gMTg7XG4gICAgY29uc3QgYncgPSAxODQ7XG4gICAgY29uc3QgYmggPSAzODtcbiAgICBjdHguZmlsbFN0eWxlID0gJ3JnYmEoMjAsIDE4LCAzMSwgMC45MiknO1xuICAgIGN0eC5maWxsUmVjdChieCwgYnksIGJ3LCBiaCk7XG4gICAgY3R4LnN0cm9rZVN0eWxlID0gUEFMLnRleHRDcmVhbTtcbiAgICBjdHgubGluZVdpZHRoID0gMTtcbiAgICBjdHguc3Ryb2tlUmVjdChieCArIDAuNSwgYnkgKyAwLjUsIGJ3IC0gMSwgYmggLSAxKTtcblxuICAgIGRyYXdQaXhlbFRleHQoY3R4LCAnVEhFIElOVEVSVklFVycsIDE2MCwgYnkgKyAxMCwgUEFMLnNwZWFrZXJUYWcsIHtcbiAgICAgIHNjYWxlOiAyLFxuICAgICAgYWxpZ246ICdjZW50ZXInLFxuICAgICAgc2hhZG93Q29sb3I6IFBBTC5uZWFyQmxhY2ssXG4gICAgfSk7XG4gICAgZHJhd1BpeGVsVGV4dChjdHgsICdLSUpBTUlJICAtICAxMjowMCBQTScsIDE2MCwgYnkgKyAyNywgUEFMLnRleHRDcmVhbSwge1xuICAgICAgYWxpZ246ICdjZW50ZXInLFxuICAgIH0pO1xuXG4gICAgLy8gVGFjdGlsZSBwaXhlbCBTVEFSVCBidXR0b24gYXQgYm90dG9tXG4gICAgY29uc3QgcyA9IHRoaXMuc3RhcnRCdG47XG4gICAgY29uc3QgaG92ZXIgPSB0aGlzLmhpdFJlY3QodGhpcy5wb2ludGVyWCwgdGhpcy5wb2ludGVyWSwgcyk7XG4gICAgY3R4LmZpbGxTdHlsZSA9IGhvdmVyID8gUEFMLmNvb2xTaGFkb3cgOiBQQUwucGFuZWw7XG4gICAgY3R4LmZpbGxSZWN0KHMueCwgcy55LCBzLncsIHMuaCk7XG4gICAgY3R4LnN0cm9rZVN0eWxlID0gaG92ZXIgPyBQQUwuc3BlYWtlclRhZyA6IFBBTC50ZXh0Q3JlYW07XG4gICAgY3R4LnN0cm9rZVJlY3Qocy54ICsgMC41LCBzLnkgKyAwLjUsIHMudyAtIDEsIHMuaCAtIDEpO1xuICAgIGRyYXdQaXhlbFRleHQoY3R4LCAnU1RBUlQnLCBzLnggKyBzLncgLyAyLCBzLnkgKyA3LCBob3ZlciA/IFBBTC5zcGVha2VyVGFnIDogUEFMLnRleHRDcmVhbSwge1xuICAgICAgYWxpZ246ICdjZW50ZXInLFxuICAgIH0pO1xuXG4gICAgLy8gU3VidGxlIGhpbnQgYmVsb3cgYnV0dG9uXG4gICAgZHJhd1BpeGVsVGV4dChjdHgsICdDTElDSyBPUiBQUkVTUyBTUEFDRScsIDE2MCwgMTUyLCBQQUwudGV4dENyZWFtLCB7XG4gICAgICBhbGlnbjogJ2NlbnRlcicsXG4gICAgICBzaGFkb3dDb2xvcjogUEFMLm5lYXJCbGFjayxcbiAgICB9KTtcbiAgfVxuXG4gIHByaXZhdGUgcmVuZGVyRGlhbG9ndWVCb3goY3R4OiBDYW52YXNSZW5kZXJpbmdDb250ZXh0MkQsIGxpbmU6IFNjcmlwdExpbmUpOiB2b2lkIHtcbiAgICBjb25zdCBieCA9IDEyO1xuICAgIGNvbnN0IGJ5ID0gMTMyO1xuICAgIGNvbnN0IGJ3ID0gMjk2O1xuICAgIGNvbnN0IGJoID0gNDI7XG5cbiAgICAvLyBEYXJrIHBhbmVsICh+ODglIG9wYXF1ZSkgd2l0aCAxcHggY3JlYW0gYm9yZGVyIFx1MjAxNCBjbGVhbiAmIHJhem9yLWxlZ2libGVcbiAgICBjdHguZmlsbFN0eWxlID0gJ3JnYmEoMjAsIDE4LCAzMSwgMC44OCknO1xuICAgIGN0eC5maWxsUmVjdChieCwgYnksIGJ3LCBiaCk7XG4gICAgY3R4LnN0cm9rZVN0eWxlID0gUEFMLnRleHRDcmVhbTtcbiAgICBjdHgubGluZVdpZHRoID0gMTtcbiAgICBjdHguc3Ryb2tlUmVjdChieCArIDAuNSwgYnkgKyAwLjUsIGJ3IC0gMSwgYmggLSAxKTtcblxuICAgIC8vIFNwZWFrZXIgdGFnIHRhYiBpbiB3YXJtIHllbGxvdzogdG9wLXJpZ2h0IGZvciBZb3VzZWYgKHJpZ2h0KSwgdG9wLWxlZnQgZm9yIEludGVydmlld2VyIChsZWZ0KVxuICAgIGNvbnN0IHRhZ1RleHQgPSBsaW5lLnNwZWFrZXI7XG4gICAgY29uc3QgdGFnVyA9IHRhZ1RleHQgPT09ICdJbnRlcnZpZXdlcicgPyA2MiA6IDQwO1xuICAgIGNvbnN0IHRhZ1ggPSB0YWdUZXh0ID09PSAnWW91c2VmJyA/IGJ4ICsgYncgLSB0YWdXIDogYng7XG4gICAgY29uc3QgdGFnWSA9IGJ5IC0gMTA7XG4gICAgY3R4LmZpbGxTdHlsZSA9IFBBTC5wYW5lbDtcbiAgICBjdHguZmlsbFJlY3QodGFnWCwgdGFnWSwgdGFnVywgMTApO1xuICAgIGN0eC5zdHJva2VTdHlsZSA9IFBBTC50ZXh0Q3JlYW07XG4gICAgY3R4LnN0cm9rZVJlY3QodGFnWCArIDAuNSwgdGFnWSArIDAuNSwgdGFnVyAtIDEsIDkpO1xuICAgIGRyYXdQaXhlbFRleHQoY3R4LCB0YWdUZXh0LCB0YWdYICsgNSwgdGFnWSArIDIsIFBBTC5zcGVha2VyVGFnKTtcblxuICAgIC8vIFdyYXBwZWQgY3JlYW0gcGl4ZWwgZGlhbG9ndWUgdGV4dCB3aXRoIHR5cGV3cml0ZXIgcmV2ZWFsXG4gICAgY29uc3Qgd3JhcHBlZCA9IHdyYXBQaXhlbFRleHQobGluZS50ZXh0LCBidyAtIDE0KTtcbiAgICBkcmF3V3JhcHBlZFBpeGVsVGV4dChjdHgsIHdyYXBwZWQsIGJ4ICsgNywgYnkgKyA2LCBQQUwudGV4dENyZWFtLCB7XG4gICAgICBsaW5lSGVpZ2h0OiA4LFxuICAgICAgYm9sZENvbG9yOiBQQUwuc3BlYWtlclRhZyxcbiAgICAgIG1heENoYXJzOiB0aGlzLnJldmVhbGVkQ2hhcnMsXG4gICAgfSk7XG5cbiAgICAvLyBCbGlua2luZyBhZHZhbmNlIGFycm93IHdoZW4gZmluaXNoZWQgcmV2ZWFsaW5nXG4gICAgaWYgKHRoaXMucmV2ZWFsZWRDaGFycyA+PSBwbGFpblRleHRMZW5ndGgobGluZS50ZXh0KSAmJiBNYXRoLmZsb29yKHRoaXMuZWxhcHNlZFRvdGFsICogMykgJSAyID09PSAwKSB7XG4gICAgICBjb25zdCBheCA9IGJ4ICsgYncgLSA5O1xuICAgICAgY29uc3QgYXkgPSBieSArIGJoIC0gNztcbiAgICAgIGN0eC5maWxsU3R5bGUgPSBQQUwuc3BlYWtlclRhZztcbiAgICAgIGN0eC5maWxsUmVjdChheCwgYXksIDUsIDEpO1xuICAgICAgY3R4LmZpbGxSZWN0KGF4ICsgMSwgYXkgKyAxLCAzLCAxKTtcbiAgICAgIGN0eC5maWxsUmVjdChheCArIDIsIGF5ICsgMiwgMSwgMSk7XG4gICAgfVxuICB9XG5cbiAgcHJpdmF0ZSByZW5kZXJUaG91Z2h0QnViYmxlKGN0eDogQ2FudmFzUmVuZGVyaW5nQ29udGV4dDJELCBsaW5lOiBTY3JpcHRMaW5lKTogdm9pZCB7XG4gICAgLy8gU2NlbmUgZGltcyB2ZXJ5IHNsaWdodGx5IHdoaWxlIGEgdGhvdWdodCBzaG93cyAoY2xlYW4gdHJhbnNsdWNlbnQgd2FzaCwgbm8gZG90IGdyaWQpXG4gICAgY3R4LmZpbGxTdHlsZSA9ICdyZ2JhKDIwLCAxOCwgMzEsIDAuMjIpJztcbiAgICBjdHguZmlsbFJlY3QoMCwgMCwgSU5URVJOQUxfVywgSU5URVJOQUxfSCk7XG5cbiAgICBjb25zdCBpc1lvdXNlZiA9IGxpbmUuc3BlYWtlciA9PT0gJ1lvdXNlZic7XG4gICAgY29uc3QgbWF4VyA9IDE5NjtcbiAgICBjb25zdCB3cmFwcGVkID0gd3JhcFBpeGVsVGV4dChsaW5lLnRleHQsIG1heFcpO1xuICAgIGNvbnN0IGNvbnRlbnRXID0gTWF0aC5taW4obWF4VywgTWF0aC5tYXgoNDgsIC4uLndyYXBwZWQubWFwKChsKSA9PiBsLndpZHRoKSkpO1xuICAgIGNvbnN0IGNvbnRlbnRIID0gd3JhcHBlZC5sZW5ndGggKiA4O1xuXG4gICAgLy8gUG9zaXRpb24gcGl4ZWwgdGhvdWdodCBidWJibGUgYWJvdmUgdGhpbmtlcidzIGhlYWQgd2l0aCBzbWFsbCB0cmFpbGluZyBkb3RzXG4gICAgY29uc3QgYW5jaG9yWCA9IGlzWW91c2VmID8gMjQ3IDogNzQ7XG4gICAgY29uc3QgYnggPSBNYXRoLm1heCgxNCwgTWF0aC5taW4oSU5URVJOQUxfVyAtIGNvbnRlbnRXIC0gMjQsIE1hdGgucm91bmQoYW5jaG9yWCAtIGNvbnRlbnRXIC8gMiAtIDYpKSk7XG4gICAgY29uc3QgYnkgPSBNYXRoLm1heCgxMiwgNzQgLSBjb250ZW50SCAtIDEyKTtcbiAgICBjb25zdCBidyA9IGNvbnRlbnRXICsgMTI7XG4gICAgY29uc3QgYmggPSBjb250ZW50SCArIDEwO1xuXG4gICAgLy8gU29mdCBwaXhlbCBjbG91ZCBib3JkZXIgKG5vIGhlYXZ5IGRpYWxvZ3VlIGJveCBcdTIwMTQgZGlzdGluY3QgdGhvdWdodCBzdHlsZSEpXG4gICAgY3R4LmZpbGxTdHlsZSA9ICdyZ2JhKDIwLCAxOCwgMzEsIDAuODUpJztcbiAgICBjdHguZmlsbFJlY3QoYnggKyAxLCBieSArIDEsIGJ3IC0gMiwgYmggLSAyKTtcbiAgICBjdHguZmlsbFN0eWxlID0gUEFMLnRob3VnaHRUZXh0O1xuICAgIC8vIFBpeGVsIHJvdW5kZWQgY29ybmVyc1xuICAgIGN0eC5maWxsUmVjdChieCArIDIsIGJ5LCBidyAtIDQsIDEpO1xuICAgIGN0eC5maWxsUmVjdChieCArIDIsIGJ5ICsgYmggLSAxLCBidyAtIDQsIDEpO1xuICAgIGN0eC5maWxsUmVjdChieCwgYnkgKyAyLCAxLCBiaCAtIDQpO1xuICAgIGN0eC5maWxsUmVjdChieCArIGJ3IC0gMSwgYnkgKyAyLCAxLCBiaCAtIDQpO1xuICAgIGN0eC5maWxsUmVjdChieCArIDEsIGJ5ICsgMSwgMSwgMSk7XG4gICAgY3R4LmZpbGxSZWN0KGJ4ICsgYncgLSAyLCBieSArIDEsIDEsIDEpO1xuICAgIGN0eC5maWxsUmVjdChieCArIDEsIGJ5ICsgYmggLSAyLCAxLCAxKTtcbiAgICBjdHguZmlsbFJlY3QoYnggKyBidyAtIDIsIGJ5ICsgYmggLSAyLCAxLCAxKTtcblxuICAgIC8vIFNtYWxsIHRyYWlsaW5nIHBpeGVsIGRvdHMgZG93biB0byB0aGlua2VyJ3MgaGVhZFxuICAgIGN0eC5maWxsU3R5bGUgPSBQQUwudGhvdWdodFRleHQ7XG4gICAgY3R4LmZpbGxSZWN0KGFuY2hvclggLSAxLCBieSArIGJoICsgMiwgMywgMik7XG4gICAgY3R4LmZpbGxSZWN0KGFuY2hvclgsIGJ5ICsgYmggKyA2LCAyLCAyKTtcbiAgICBjdHguZmlsbFJlY3QoYW5jaG9yWCArIChpc1lvdXNlZiA/IDEgOiAtMSksIGJ5ICsgYmggKyAxMCwgMSwgMSk7XG5cbiAgICAvLyBQYWxlIGJsdWUgdGhvdWdodCB0ZXh0XG4gICAgZHJhd1dyYXBwZWRQaXhlbFRleHQoY3R4LCB3cmFwcGVkLCBieCArIDYsIGJ5ICsgNSwgUEFMLnRob3VnaHRUZXh0LCB7XG4gICAgICBsaW5lSGVpZ2h0OiA4LFxuICAgICAgbWF4Q2hhcnM6IHRoaXMucmV2ZWFsZWRDaGFycyxcbiAgICB9KTtcblxuICAgIC8vIFN1YnRsZSBibGlua2luZyBkb3QgdG8gaW5kaWNhdGUgY2xpY2sgdG8gY29udGludWVcbiAgICBpZiAodGhpcy5yZXZlYWxlZENoYXJzID49IHBsYWluVGV4dExlbmd0aChsaW5lLnRleHQpICYmIE1hdGguZmxvb3IodGhpcy5lbGFwc2VkVG90YWwgKiAzKSAlIDIgPT09IDApIHtcbiAgICAgIGN0eC5maWxsU3R5bGUgPSBQQUwudGhvdWdodFRleHQ7XG4gICAgICBjdHguZmlsbFJlY3QoYnggKyBidyAtIDYsIGJ5ICsgYmggLSA1LCAyLCAyKTtcbiAgICB9XG4gIH1cblxuICBwcml2YXRlIHJlbmRlckNob2ljZUNhcmRzKGN0eDogQ2FudmFzUmVuZGVyaW5nQ29udGV4dDJEKTogdm9pZCB7XG4gICAgLy8gR2VudGxlIGRpbSBiZWhpbmQgY2hvaWNlIG1lbnUgKGNsZWFuIHRyYW5zbHVjZW50IHdhc2gsIG5vIGRvdCBncmlkKVxuICAgIGN0eC5maWxsU3R5bGUgPSAncmdiYSgyMCwgMTgsIDMxLCAwLjQyKSc7XG4gICAgY3R4LmZpbGxSZWN0KDAsIDAsIElOVEVSTkFMX1csIElOVEVSTkFMX0gpO1xuXG4gICAgZm9yIChjb25zdCBjYXJkIG9mIENIT0lDRV9DQVJEUykge1xuICAgICAgY29uc3QgcmVmdXNlZCA9IHRoaXMucmVmdXNlZENob2ljZXMuaGFzKGNhcmQua2V5KTtcbiAgICAgIGNvbnN0IHNoYWtpbmcgPSB0aGlzLnNoYWtpbmdDaG9pY2UgPT09IGNhcmQua2V5O1xuICAgICAgY29uc3QgaG92ZXIgPSAhcmVmdXNlZCAmJiB0aGlzLmhvdmVyZWRDaG9pY2UgPT09IGNhcmQua2V5O1xuXG4gICAgICAvLyBTaGFrZSBzaWRlLXRvLXNpZGUgdHdpY2UgKFwibm9wZVwiKVxuICAgICAgY29uc3Qgb3ggPSBzaGFraW5nID8gTWF0aC5yb3VuZChNYXRoLnNpbih0aGlzLnNoYWtlVGltZXIgKiBNYXRoLlBJICogMTApICogMykgOiAwO1xuICAgICAgY29uc3QgY3ggPSBjYXJkLnggKyBveDtcbiAgICAgIGNvbnN0IGN5ID0gY2FyZC55O1xuXG4gICAgICAvLyBDYXJkIGZpbGwgKGRvIE5PVCBoaWdobGlnaHQgdGhlIHJlYWwgb25lIGRpZmZlcmVudGx5IGZyb20gdW4tcmVmdXNlZCBkZWNveXMhKVxuICAgICAgY3R4LmZpbGxTdHlsZSA9IHJlZnVzZWQgPyBQQUwuY29vbFNoYWRvdyA6IGhvdmVyID8gUEFMLnNreSA6IFBBTC5wYW5lbDtcbiAgICAgIGN0eC5maWxsUmVjdChjeCwgY3ksIGNhcmQudywgY2FyZC5oKTtcbiAgICAgIGN0eC5zdHJva2VTdHlsZSA9IHJlZnVzZWQgPyBQQUwuY3JhdGVycyA6IGhvdmVyID8gUEFMLnNwZWFrZXJUYWcgOiBQQUwudGV4dENyZWFtO1xuICAgICAgY3R4LmxpbmVXaWR0aCA9IDE7XG4gICAgICBjdHguc3Ryb2tlUmVjdChjeCArIDAuNSwgY3kgKyAwLjUsIGNhcmQudyAtIDEsIGNhcmQuaCAtIDEpO1xuXG4gICAgICAvLyBQaXhlbCBpY29uIGNlbnRlcmVkIGluIHVwcGVyIGhhbGZcbiAgICAgIGNvbnN0IGljb24gPVxuICAgICAgICBjYXJkLmtleSA9PT0gJ2hvcnNlYmFjaydcbiAgICAgICAgICA/IHRoaXMuc3ByaXRlcy5pY29uSG9yc2VcbiAgICAgICAgICA6IGNhcmQua2V5ID09PSAnbW9vbidcbiAgICAgICAgICAgID8gdGhpcy5zcHJpdGVzLmljb25Nb29uUFBcbiAgICAgICAgICAgIDogdGhpcy5zcHJpdGVzLmljb25GaXN0cztcbiAgICAgIGN0eC5kcmF3SW1hZ2UoaWNvbiwgTWF0aC5yb3VuZChjeCArIChjYXJkLncgLSBpY29uLndpZHRoKSAvIDIpLCBjeSArIDEwKTtcblxuICAgICAgLy8gQ2FyZCBsYWJlbCAod3JhcHBlZCBjbGVhbmx5IGlmIG5lZWRlZClcbiAgICAgIGNvbnN0IGxhYmVsQ29sb3IgPSByZWZ1c2VkID8gUEFMLmdyb3VuZFNoYWRlIDogaG92ZXIgPyBQQUwuc3BlYWtlclRhZyA6IFBBTC50ZXh0Q3JlYW07XG4gICAgICBjb25zdCBsaW5lcyA9IHdyYXBQaXhlbFRleHQoY2FyZC5sYWJlbCwgY2FyZC53IC0gOCk7XG4gICAgICBkcmF3V3JhcHBlZFBpeGVsVGV4dChjdHgsIGxpbmVzLCBjeCArIGNhcmQudyAvIDIsIGN5ICsgMzEsIGxhYmVsQ29sb3IsIHtcbiAgICAgICAgYWxpZ246ICdjZW50ZXInLFxuICAgICAgICBsaW5lSGVpZ2h0OiA4LFxuICAgICAgfSk7XG5cbiAgICAgIC8vIENsZWFuIGRpbSBvdmVybGF5IG9uIHJlZnVzZWQgY2FyZHNcbiAgICAgIGlmIChyZWZ1c2VkKSB7XG4gICAgICAgIGN0eC5maWxsU3R5bGUgPSAncmdiYSgyMCwgMTgsIDMxLCAwLjU1KSc7XG4gICAgICAgIGN0eC5maWxsUmVjdChjeCArIDEsIGN5ICsgMSwgY2FyZC53IC0gMiwgY2FyZC5oIC0gMik7XG4gICAgICB9XG4gICAgfVxuICB9XG5cbiAgcHJpdmF0ZSByZW5kZXJNb29uVUkoY3R4OiBDYW52YXNSZW5kZXJpbmdDb250ZXh0MkQpOiB2b2lkIHtcbiAgICAvLyBUaGluIHNlbWktdHJhbnNwYXJlbnQgY2FwdGlvbiBzdHJpcCBhdCB0aGUgdG9wIHRoYXQgTkVWRVIgY292ZXJzIHRoZSB0YWJsZSwgYmFsbCwgb3IgbXV0ZSBpY29uXG4gICAgaWYgKHRoaXMuY3VycmVudExpbmUpIHtcbiAgICAgIGNvbnN0IHdyYXBwZWQgPSB3cmFwUGl4ZWxUZXh0KGAke3RoaXMuY3VycmVudExpbmUuc3BlYWtlcn06ICR7dGhpcy5jdXJyZW50TGluZS50ZXh0fWAsIDI3NCk7XG4gICAgICBjb25zdCBzdHJpcEggPSBNYXRoLm1heCgxNiwgd3JhcHBlZC5sZW5ndGggKiA4ICsgNik7XG4gICAgICBjdHguZmlsbFN0eWxlID0gJ3JnYmEoMjAsIDE4LCAzMSwgMC44MCknO1xuICAgICAgY3R4LmZpbGxSZWN0KDI0LCA0LCAyODgsIHN0cmlwSCk7XG4gICAgICBjdHguc3Ryb2tlU3R5bGUgPSBQQUwuY3JhdGVycztcbiAgICAgIGN0eC5saW5lV2lkdGggPSAxO1xuICAgICAgY3R4LnN0cm9rZVJlY3QoMjQuNSwgNC41LCAyODcsIHN0cmlwSCAtIDEpO1xuXG4gICAgICBkcmF3V3JhcHBlZFBpeGVsVGV4dChjdHgsIHdyYXBwZWQsIDMwLCA4LCBQQUwudGV4dENyZWFtLCB7XG4gICAgICAgIGxpbmVIZWlnaHQ6IDgsXG4gICAgICAgIGJvbGRDb2xvcjogUEFMLnNwZWFrZXJUYWcsXG4gICAgICAgIG1heENoYXJzOiB0aGlzLnJldmVhbGVkQ2hhcnMgKyB0aGlzLmN1cnJlbnRMaW5lLnNwZWFrZXIubGVuZ3RoICsgMixcbiAgICAgIH0pO1xuICAgIH1cblxuICAgIC8vIFNtYWxsIGJsaW5raW5nIHBpeGVsIFwiUEFVU0VEXCIgbGFiZWwgaW4gdG9wLXJpZ2h0IGNvcm5lciBkdXJpbmcgdGhlIDUteWVhciBmcmVlemVcbiAgICBpZiAodGhpcy5tb29uLmlzUGF1c2VkRml2ZVllYXIpIHtcbiAgICAgIGlmIChNYXRoLmZsb29yKHRoaXMuZWxhcHNlZFRvdGFsICogMy4yKSAlIDIgPT09IDApIHtcbiAgICAgICAgY3R4LmZpbGxTdHlsZSA9IFBBTC5wYW5lbDtcbiAgICAgICAgY3R4LmZpbGxSZWN0KDI2OCwgMzQsIDQ0LCAxMSk7XG4gICAgICAgIGN0eC5zdHJva2VTdHlsZSA9IFBBTC5zcGVha2VyVGFnO1xuICAgICAgICBjdHguc3Ryb2tlUmVjdCgyNjguNSwgMzQuNSwgNDMsIDEwKTtcbiAgICAgICAgZHJhd1BpeGVsVGV4dChjdHgsICdQQVVTRUQnLCAyOTAsIDM3LCBQQUwuc3BlYWtlclRhZywgeyBhbGlnbjogJ2NlbnRlcicgfSk7XG4gICAgICB9XG4gICAgfSBlbHNlIGlmICh0aGlzLm1vb25MaW5lSW5kZXggPT09IDApIHtcbiAgICAgIC8vIENyaXNwIGhpZ2gtY29udHJhc3QgY29udHJvbCBoaW50IGF0IGJvdHRvbSBkdXJpbmcgb3BlbmluZyBzZWNvbmRzIG9mIHBpbmctcG9uZ1xuICAgICAgY29uc3QgaXNUb3VjaCA9IHR5cGVvZiB3aW5kb3cgIT09ICd1bmRlZmluZWQnICYmIHdpbmRvdy5tYXRjaE1lZGlhPy4oJyhwb2ludGVyOiBjb2Fyc2UpJykubWF0Y2hlcztcbiAgICAgIGNvbnN0IGhpbnQgPSBpc1RvdWNoID8gJ1RBUCBPUiBBSU0gVVAgVE8gSlVNUCcgOiAnVyAvIFVQIC8gQ0xJQ0sgVE8gSlVNUCc7XG4gICAgICBjdHguZmlsbFN0eWxlID0gJ3JnYmEoMjAsIDE4LCAzMSwgMC43OCknO1xuICAgICAgY3R4LmZpbGxSZWN0KDg4LCAxNjUsIDE0NCwgMTEpO1xuICAgICAgZHJhd1BpeGVsVGV4dChjdHgsIGhpbnQsIDE2MCwgMTY4LCBQQUwudGV4dENyZWFtLCB7XG4gICAgICAgIGFsaWduOiAnY2VudGVyJyxcbiAgICAgIH0pO1xuICAgIH1cbiAgfVxuXG4gIHByaXZhdGUgcmVuZGVyRW5kaW5nQmxhY2soY3R4OiBDYW52YXNSZW5kZXJpbmdDb250ZXh0MkQpOiB2b2lkIHtcbiAgICAvLyBDbGVhbiBjdXQgdG8gYmxhY2sgKGRvIE5PVCBpbnZlbnQgYW55IGNvbnRhY3QgY2FyZCBvciBsaW5rISlcbiAgICBjdHguZmlsbFN0eWxlID0gUEFMLm5lYXJCbGFjaztcbiAgICBjdHguZmlsbFJlY3QoMCwgMCwgSU5URVJOQUxfVywgSU5URVJOQUxfSCk7XG5cbiAgICAvLyBBZnRlciBhIHJlc3BlY3RmdWwgYmVhdCBvZiBibGFjayBzaWxlbmNlLCBzaG93IGEgbWluaW1hbCBkaWFsb2d1ZS1ib3gtc3R5bGVkIFBMQVkgQUdBSU4gYnV0dG9uXG4gICAgaWYgKHRoaXMucGhhc2VUaW1lciA+IDEuNSkge1xuICAgICAgY29uc3QgciA9IHRoaXMucmVwbGF5QnRuO1xuICAgICAgY29uc3QgaG92ZXIgPSB0aGlzLmhpdFJlY3QodGhpcy5wb2ludGVyWCwgdGhpcy5wb2ludGVyWSwgcik7XG4gICAgICBjdHguZmlsbFN0eWxlID0gUEFMLnBhbmVsO1xuICAgICAgY3R4LmZpbGxSZWN0KHIueCwgci55LCByLncsIHIuaCk7XG4gICAgICBjdHguc3Ryb2tlU3R5bGUgPSBob3ZlciA/IFBBTC5zcGVha2VyVGFnIDogUEFMLnRleHRDcmVhbTtcbiAgICAgIGN0eC5zdHJva2VSZWN0KHIueCArIDAuNSwgci55ICsgMC41LCByLncgLSAxLCByLmggLSAxKTtcbiAgICAgIGRyYXdQaXhlbFRleHQoY3R4LCAnUExBWSBBR0FJTicsIHIueCArIHIudyAvIDIsIHIueSArIDcsIGhvdmVyID8gUEFMLnNwZWFrZXJUYWcgOiBQQUwudGV4dENyZWFtLCB7XG4gICAgICAgIGFsaWduOiAnY2VudGVyJyxcbiAgICAgIH0pO1xuICAgIH1cbiAgfVxuXG4gIHByaXZhdGUgcmVuZGVyTXV0ZUljb24oY3R4OiBDYW52YXNSZW5kZXJpbmdDb250ZXh0MkQpOiB2b2lkIHtcbiAgICBjb25zdCBiID0gdGhpcy5tdXRlQnRuO1xuICAgIGN0eC5maWxsU3R5bGUgPSBQQUwucGFuZWw7XG4gICAgY3R4LmZpbGxSZWN0KGIueCwgYi55LCBiLncsIGIuaCk7XG4gICAgY3R4LnN0cm9rZVN0eWxlID0gUEFMLmNyYXRlcnM7XG4gICAgY3R4LnN0cm9rZVJlY3QoYi54ICsgMC41LCBiLnkgKyAwLjUsIGIudyAtIDEsIGIuaCAtIDEpO1xuICAgIC8vIFRpbnkgc3BlYWtlciBnbHlwaFxuICAgIGN0eC5maWxsU3R5bGUgPSB0aGlzLmF1ZGlvLm11dGVkID8gUEFMLmdyb3VuZFNoYWRlIDogUEFMLnRleHRDcmVhbTtcbiAgICBjdHguZmlsbFJlY3QoYi54ICsgMywgYi55ICsgNCwgMiwgNCk7XG4gICAgY3R4LmZpbGxSZWN0KGIueCArIDUsIGIueSArIDMsIDIsIDYpO1xuICAgIGlmICh0aGlzLmF1ZGlvLm11dGVkKSB7XG4gICAgICBjdHguZmlsbFN0eWxlID0gUEFMLm1hZ2VudGE7XG4gICAgICBjdHguZmlsbFJlY3QoYi54ICsgOSwgYi55ICsgNCwgMSwgMSk7XG4gICAgICBjdHguZmlsbFJlY3QoYi54ICsgMTAsIGIueSArIDUsIDEsIDIpO1xuICAgICAgY3R4LmZpbGxSZWN0KGIueCArIDksIGIueSArIDcsIDEsIDEpO1xuICAgIH0gZWxzZSB7XG4gICAgICBjdHguZmlsbFN0eWxlID0gUEFMLnNwZWFrZXJUYWc7XG4gICAgICBjdHguZmlsbFJlY3QoYi54ICsgOSwgYi55ICsgNCwgMSwgNCk7XG4gICAgICBjdHguZmlsbFJlY3QoYi54ICsgMTEsIGIueSArIDMsIDEsIDYpO1xuICAgIH1cbiAgfVxuXG4gIHByaXZhdGUgbG9vcChub3c6IG51bWJlcik6IHZvaWQge1xuICAgIGNvbnN0IGR0ID0gKG5vdyAtIHRoaXMubGFzdEZyYW1lVGltZSkgLyAxMDAwO1xuICAgIHRoaXMubGFzdEZyYW1lVGltZSA9IG5vdztcbiAgICBpZiAoIXRoaXMucGF1c2VkRXh0ZXJuYWwpIHtcbiAgICAgIHRoaXMuc3RlcChkdCk7XG4gICAgfVxuICAgIHRoaXMucmVuZGVyKCk7XG4gICAgdGhpcy5yYWZJZCA9IHJlcXVlc3RBbmltYXRpb25GcmFtZSgodCkgPT4gdGhpcy5sb29wKHQpKTtcbiAgfVxuXG4gIHByaXZhdGUgZ2V0U25hcHNob3QoKTogR2FtZVN0YXRlU25hcHNob3Qge1xuICAgIGNvbnN0IHNjcmVlbiA9IHRoaXMucGhhc2UgPT09ICd0aXRsZScgPyAndGl0bGUnIDogdGhpcy5waGFzZSA9PT0gJ2VuZGluZ19ibGFjaycgPyAnZ2FtZW92ZXInIDogJ3BsYXlpbmcnO1xuICAgIHJldHVybiB7XG4gICAgICBzY3JlZW4sXG4gICAgICBzY29yZTogMCxcbiAgICAgIGxpdmVzOiAxLFxuICAgICAgYWN0OiB0aGlzLmFjdCxcbiAgICAgIHBoYXNlOiB0aGlzLnBoYXNlLFxuICAgICAgbGluZUluZGV4OiB0aGlzLmxpbmVJbmRleCxcbiAgICAgIG1vb25MaW5lSW5kZXg6IHRoaXMubW9vbkxpbmVJbmRleCxcbiAgICAgIGdsaXRjaFN0YWdlOiB0aGlzLmdsaXRjaFN0YWdlLFxuICAgICAgaXNQYXVzZWRGaXZlWWVhcjogdGhpcy5tb29uLmlzUGF1c2VkRml2ZVllYXIsXG4gICAgICByZWZ1c2VkQ2hvaWNlczogQXJyYXkuZnJvbSh0aGlzLnJlZnVzZWRDaG9pY2VzKSxcbiAgICAgIHBsYXllcjoge1xuICAgICAgICB4OiB0aGlzLmludGVydmlld2VyWCxcbiAgICAgICAgeTogdGhpcy5pbnRlcnZpZXdlclksXG4gICAgICAgIHBhZGRsZVk6IE1hdGgucm91bmQodGhpcy5tb29uLnBsYXllclBhZGRsZVkpLFxuICAgICAgfSxcbiAgICB9O1xuICB9XG5cbiAgcHJpdmF0ZSByZWdpc3RlcldpbmRvd0hhbmRsZSgpOiB2b2lkIHtcbiAgICBjb25zdCBzZWxmID0gdGhpcztcbiAgICB3aW5kb3cuZ2FtZSA9IHtcbiAgICAgIGdldCBzdGF0ZSgpOiBHYW1lU3RhdGVTbmFwc2hvdCB7XG4gICAgICAgIHJldHVybiBzZWxmLmdldFNuYXBzaG90KCk7XG4gICAgICB9LFxuICAgICAgc2ltKHNlY29uZHM6IG51bWJlcik6IHZvaWQge1xuICAgICAgICBjb25zdCBzdGVwcyA9IE1hdGgubWF4KDEsIE1hdGguY2VpbChzZWNvbmRzIC8gKDEgLyA2MCkpKTtcbiAgICAgICAgY29uc3QgZHQgPSBzZWNvbmRzIC8gc3RlcHM7XG4gICAgICAgIGZvciAobGV0IGkgPSAwOyBpIDwgc3RlcHM7IGkrKykge1xuICAgICAgICAgIHNlbGYuc3RlcChkdCk7XG4gICAgICAgIH1cbiAgICAgICAgc2VsZi5yZW5kZXIoKTtcbiAgICAgIH0sXG4gICAgICBwYXVzZSgpOiB2b2lkIHtcbiAgICAgICAgc2VsZi5wYXVzZWRFeHRlcm5hbCA9IHRydWU7XG4gICAgICB9LFxuICAgICAgcmVzdW1lKCk6IHZvaWQge1xuICAgICAgICBzZWxmLnBhdXNlZEV4dGVybmFsID0gZmFsc2U7XG4gICAgICAgIHNlbGYubGFzdEZyYW1lVGltZSA9IHBlcmZvcm1hbmNlLm5vdygpO1xuICAgICAgfSxcbiAgICAgIHNraXBUb1BoYXNlKHBoYXNlOiBQaGFzZUlkKTogdm9pZCB7XG4gICAgICAgIGlmIChwaGFzZSA9PT0gJ2FjdDJfY2hvaWNlJykge1xuICAgICAgICAgIHNlbGYuYWN0ID0gMjtcbiAgICAgICAgICBzZWxmLmdsaXRjaFN0YWdlID0gMjtcbiAgICAgICAgICBzZWxmLnlvdXNlZlZpc2libGUgPSB0cnVlO1xuICAgICAgICAgIHNlbGYueW91c2VmWCA9IDIyODtcbiAgICAgICAgICBzZWxmLnlvdXNlZlkgPSA4ODtcbiAgICAgICAgICBzZWxmLnlvdXNlZlBvc2UgPSAnc2VhdGVkX3RoaW5raW5nJztcbiAgICAgICAgICBzZWxmLmludGVydmlld2VyUG9zZSA9ICdzZWF0ZWRfc3Rlcm4nO1xuICAgICAgICAgIHNlbGYuY3VycmVudExpbmUgPSBudWxsO1xuICAgICAgICAgIHNlbGYucGhhc2UgPSAnYWN0Ml9jaG9pY2UnO1xuICAgICAgICB9IGVsc2UgaWYgKHBoYXNlID09PSAnYWN0Ml9sYXVuY2gnKSB7XG4gICAgICAgICAgc2VsZi5hY3QgPSAyO1xuICAgICAgICAgIHNlbGYuZ2xpdGNoU3RhZ2UgPSAyO1xuICAgICAgICAgIHNlbGYueW91c2VmVmlzaWJsZSA9IHRydWU7XG4gICAgICAgICAgc2VsZi55b3VzZWZYID0gMjI4O1xuICAgICAgICAgIHNlbGYueW91c2VmWSA9IDg4O1xuICAgICAgICAgIHNlbGYueW91c2VmUG9zZSA9ICdzZWF0ZWRfdGhpbmtpbmcnO1xuICAgICAgICAgIHNlbGYuaW50ZXJ2aWV3ZXJQb3NlID0gJ3NlYXRlZF9zdXJwcmlzZWQnO1xuICAgICAgICAgIHNlbGYuY3VycmVudExpbmUgPSBudWxsO1xuICAgICAgICAgIHNlbGYucGhhc2UgPSAnYWN0Ml9sYXVuY2gnO1xuICAgICAgICAgIHNlbGYucGhhc2VUaW1lciA9IDAuMzQ7XG4gICAgICAgIH0gZWxzZSBpZiAocGhhc2UgPT09ICdhY3QyX21vb24nKSB7XG4gICAgICAgICAgc2VsZi5hY3QgPSAyO1xuICAgICAgICAgIHNlbGYuc3RhcnRNb29uU2NlbmUoKTtcbiAgICAgICAgfSBlbHNlIGlmIChwaGFzZSA9PT0gJ2FjdDNfZmluYWxfbGluZScpIHtcbiAgICAgICAgICBzZWxmLmFjdCA9IDM7XG4gICAgICAgICAgc2VsZi5nbGl0Y2hTdGFnZSA9IDA7XG4gICAgICAgICAgc2VsZi55b3VzZWZWaXNpYmxlID0gdHJ1ZTtcbiAgICAgICAgICBzZWxmLnlvdXNlZlggPSAyMjg7XG4gICAgICAgICAgc2VsZi55b3VzZWZZID0gODg7XG4gICAgICAgICAgc2VsZi55b3VzZWZQb3NlID0gJ2ZhY2luZ19jYW1lcmEnO1xuICAgICAgICAgIHNlbGYuaW50ZXJ2aWV3ZXJQb3NlID0gJ3NlYXRlZF9zdXJwcmlzZWQnO1xuICAgICAgICAgIHNlbGYuem9vbUxldmVsID0gMjtcbiAgICAgICAgICBzZWxmLnBoYXNlID0gJ2FjdDNfZmluYWxfbGluZSc7XG4gICAgICAgICAgc2VsZi5zZXREaWFsb2d1ZUxpbmUoRklOQUxfTElORSk7XG4gICAgICAgICAgc2VsZi5yZXZlYWxlZENoYXJzID0gcGxhaW5UZXh0TGVuZ3RoKEZJTkFMX0xJTkUudGV4dCk7XG4gICAgICAgIH1cbiAgICAgICAgc2VsZi5yZW5kZXIoKTtcbiAgICAgIH0sXG4gICAgfTtcbiAgfVxufVxuXG53aW5kb3cuYWRkRXZlbnRMaXN0ZW5lcignRE9NQ29udGVudExvYWRlZCcsICgpID0+IHtcbiAgbmV3IFRoZUludGVydmlld0dhbWUoKTtcbn0pO1xuIl0sCiAgIm1hcHBpbmdzIjogIjs7QUFnQkEsTUFBTSxXQUFvQztBQUFBLElBQ3hDLGFBQWE7QUFBQSxJQUNiLGtCQUFrQjtBQUFBLElBQ2xCLGNBQWM7QUFBQSxJQUNkLFlBQVk7QUFBQSxJQUNaLFlBQVk7QUFBQSxJQUNaLFVBQVU7QUFBQSxJQUNWLFVBQVU7QUFBQSxJQUNWLFlBQVk7QUFBQSxJQUNaLFlBQVk7QUFBQSxJQUNaLFdBQVc7QUFBQSxFQUNiO0FBRU8sTUFBTSxjQUFOLE1BQWtCO0FBQUEsSUFDZixNQUEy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UUFBUSxNQUFNO0FBQUEsSUFDbEQsR0FBRyxDQUFDLFFBQVEsUUFBUSxRQUFRLFFBQVEsUUFBUSxNQUFNO0FBQUEsSUFDbEQsR0FBRyxDQUFDLFFBQVEsUUFBUSxRQUFRLFFBQVEsUUFBUSxNQUFNO0FBQUEsSUFDbEQsR0FBRyxDQUFDLFFBQVEsUUFBUSxRQUFRLFFBQVEsUUFBUSxNQUFNO0FBQUEsSUFDbEQsR0FBRyxDQUFDLFFBQVEsUUFBUSxRQUFRLFFBQVEsUUFBUSxNQUFNO0FBQUEsSUFDbEQsR0FBRyxDQUFDLFFBQVEsUUFBUSxRQUFRLFFBQVEsUUFBUSxNQUFNO0FBQUEsSUFDbEQsR0FBRyxDQUFDLFFBQVEsUUFBUSxRQUFRLFFBQVEsUUFBUSxNQUFNO0FBQUEsSUFDbEQsR0FBRyxDQUFDLFFBQVEsUUFBUSxRQUFRLFFBQVEsUUFBUSxNQUFNO0FBQUEsSUFDbEQsR0FBRyxDQUFDLFFBQVEsUUFBUSxRQUFRLFFBQVEsUUFBUSxNQUFNO0FBQUEsSUFDbEQsR0FBRyxDQUFDLFFBQVEsUUFBUSxRQUFRLFFBQVEsUUFBUSxNQUFNO0FBQUEsSUFDbEQsR0FBRyxDQUFDLFFBQVEsUUFBUSxRQUFRLFFBQVEsUUFBUSxNQUFNO0FBQUEsSUFDbEQsR0FBRyxDQUFDLFFBQVEsUUFBUSxRQUFRLFFBQVEsUUFBUSxNQUFNO0FBQUEsSUFDbEQsR0FBRyxDQUFDLFFBQVEsUUFBUSxRQUFRLFFBQVEsUUFBUSxNQUFNO0FBQUEsSUFDbEQsR0FBRyxDQUFDLFFBQVEsUUFBUSxRQUFRLFFBQVEsUUFBUSxNQUFNO0FBQUEsSUFDbEQsR0FBRyxDQUFDLFFBQVEsUUFBUSxRQUFRLFFBQVEsUUFBUSxNQUFNO0FBQUEsSUFDbEQsR0FBRyxDQUFDLFFBQVEsUUFBUSxRQUFRLFFBQVEsUUFBUSxNQUFNO0FBQUEsSUFDbEQsR0FBRyxDQUFDLFFBQVEsUUFBUSxRQUFRLFFBQVEsUUFBUSxNQUFNO0FBQUEsSUFDbEQsR0FBRyxDQUFDLFFBQVEsUUFBUSxRQUFRLFFBQVEsUUFBUSxNQUFNO0FBQUEsSUFDbEQsR0FBRyxDQUFDLFFBQVEsUUFBUSxRQUFRLFFBQVEsUUFBUSxNQUFNO0FBQUEsSUFDbEQsR0FBRyxDQUFDLFFBQVEsUUFBUSxRQUFRLFFBQVEsUUFBUSxNQUFNO0FBQUEsSUFDbEQsR0FBRyxDQUFDLFFBQVEsUUFBUSxRQUFRLFFBQVEsUUFBUSxNQUFNO0FBQUEsSUFDbEQsR0FBRyxDQUFDLFFBQVEsUUFBUSxRQUFRLFFBQVEsUUFBUSxNQUFNO0FBQUEsSUFDbEQsR0FBRyxDQUFDLFFBQVEsUUFBUSxRQUFRLFFBQVEsUUFBUSxNQUFNO0FBQUEsSUFDbEQsR0FBRyxDQUFDLFFBQVEsUUFBUSxRQUFRLFFBQVEsUUFBUSxNQUFNO0FBQUEsSUFDbEQsR0FBRyxDQUFDLFFBQVEsUUFBUSxRQUFRLFFBQVEsUUFBUSxNQUFNO0FBQUEsSUFFbEQsR0FBRyxDQUFDLFFBQVEsUUFBUSxRQUFRLFFBQVEsUUFBUSxNQUFNO0FBQUEsSUFDbEQsR0FBRyxDQUFDLFFBQVEsUUFBUSxRQUFRLFFBQVEsUUFBUSxNQUFNO0FBQUEsSUFDbEQsR0FBRyxDQUFDLFFBQVEsUUFBUSxRQUFRLFFBQVEsUUFBUSxNQUFNO0FBQUEsSUFDbEQsR0FBRyxDQUFDLFFBQVEsUUFBUSxRQUFRLFFBQVEsUUFBUSxNQUFNO0FBQUEsSUFDbEQsR0FBRyxDQUFDLFFBQVEsUUFBUSxRQUFRLFFBQVEsUUFBUSxNQUFNO0FBQUEsSUFDbEQsR0FBRyxDQUFDLFFBQVEsUUFBUSxRQUFRLFFBQVEsUUFBUSxNQUFNO0FBQUEsSUFDbEQsR0FBRyxDQUFDLFFBQVEsUUFBUSxRQUFRLFFBQVEsUUFBUSxNQUFNO0FBQUEsSUFDbEQsR0FBRyxDQUFDLFFBQVEsUUFBUSxRQUFRLFFBQVEsUUFBUSxNQUFNO0FBQUEsSUFDbEQsR0FBRyxDQUFDLFFBQVEsUUFBUSxRQUFRLFFBQVEsUUFBUSxNQUFNO0FBQUEsSUFDbEQsR0FBRyxDQUFDLFFBQVEsUUFBUSxRQUFRLFFBQVEsUUFBUSxNQUFNO0FBQUEsSUFDbEQsR0FBRyxDQUFDLFFBQVEsUUFBUSxRQUFRLFFBQVEsUUFBUSxNQUFNO0FBQUEsSUFDbEQsR0FBRyxDQUFDLFFBQVEsUUFBUSxRQUFRLFFBQVEsUUFBUSxNQUFNO0FBQUEsSUFDbEQsR0FBRyxDQUFDLFFBQVEsUUFBUSxRQUFRLFFBQVEsUUFBUSxNQUFNO0FBQUEsSUFDbEQsR0FBRyxDQUFDLFFBQVEsUUFBUSxRQUFRLFFBQVEsUUFBUSxNQUFNO0FBQUEsSUFDbEQsR0FBRyxDQUFDLFFBQVEsUUFBUSxRQUFRLFFBQVEsUUFBUSxNQUFNO0FBQUEsSUFDbEQsR0FBRyxDQUFDLFFBQVEsUUFBUSxRQUFRLFFBQVEsUUFBUSxNQUFNO0FBQUEsSUFDbEQsR0FBRyxDQUFDLFFBQVEsUUFBUSxRQUFRLFFBQVEsUUFBUSxNQUFNO0FBQUEsSUFDbEQsR0FBRyxDQUFDLFFBQVEsUUFBUSxRQUFRLFFBQVEsUUFBUSxNQUFNO0FBQUEsSUFDbEQsR0FBRyxDQUFDLFFBQVEsUUFBUSxRQUFRLFFBQVEsUUFBUSxNQUFNO0FBQUEsSUFDbEQsR0FBRyxDQUFDLFFBQVEsUUFBUSxRQUFRLFFBQVEsUUFBUSxNQUFNO0FBQUEsSUFDbEQsR0FBRyxDQUFDLFFBQVEsUUFBUSxRQUFRLFFBQVEsUUFBUSxNQUFNO0FBQUEsSUFDbEQsR0FBRyxDQUFDLFFBQVEsUUFBUSxRQUFRLFFBQVEsUUFBUSxNQUFNO0FBQUEsSUFDbEQsR0FBRyxDQUFDLFFBQVEsUUFBUSxRQUFRLFFBQVEsUUFBUSxNQUFNO0FBQUEsSUFDbEQsR0FBRyxDQUFDLFFBQVEsUUFBUSxRQUFRLFFBQVEsUUFBUSxNQUFNO0FBQUEsSUFDbEQsR0FBRyxDQUFDLFFBQVEsUUFBUSxRQUFRLFFBQVEsUUFBUSxNQUFNO0FBQUEsSUFDbEQsR0FBRyxDQUFDLFFBQVEsUUFBUSxRQUFRLFFBQVEsUUFBUSxNQUFNO0FBQUEsSUFFbEQsS0FBSyxDQUFDLFFBQVEsUUFBUSxRQUFRLFFBQVEsUUFBUSxNQUFNO0FBQUEsSUFDcEQsS0FBSyxDQUFDLFFBQVEsUUFBUSxRQUFRLFFBQVEsUUFBUSxNQUFNO0FBQUEsSUFDcEQsS0FBSyxDQUFDLFFBQVEsUUFBUSxRQUFRLFFBQVEsUUFBUSxNQUFNO0FBQUEsSUFDcEQsS0FBSyxDQUFDLFFBQVEsUUFBUSxRQUFRLFFBQVEsUUFBUSxNQUFNO0FBQUEsSUFDcEQsS0FBSyxDQUFDLFFBQVEsUUFBUSxRQUFRLFFBQVEsUUFBUSxNQUFNO0FBQUEsSUFDcEQsS0FBSyxDQUFDLFFBQVEsUUFBUSxRQUFRLFFBQVEsUUFBUSxNQUFNO0FBQUEsSUFDcEQsS0FBSyxDQUFDLFFBQVEsUUFBUSxRQUFRLFFBQVEsUUFBUSxNQUFNO0FBQUEsSUFDcEQsS0FBSyxDQUFDLFFBQVEsUUFBUSxRQUFRLFFBQVEsUUFBUSxNQUFNO0FBQUEsSUFDcEQsS0FBSyxDQUFDLFFBQVEsUUFBUSxRQUFRLFFBQVEsUUFBUSxNQUFNO0FBQUEsSUFDcEQsS0FBSyxDQUFDLFFBQVEsUUFBUSxRQUFRLFFBQVEsUUFBUSxNQUFNO0FBQUEsSUFFcEQsS0FBSyxDQUFDLFFBQVEsUUFBUSxRQUFRLFFBQVEsUUFBUSxNQUFNO0FBQUEsSUFDcEQsS0FBSyxDQUFDLFFBQVEsUUFBUSxRQUFRLFFBQVEsUUFBUSxNQUFNO0FBQUEsSUFDcEQsS0FBSyxDQUFDLFFBQVEsUUFBUSxRQUFRLFFBQVEsUUFBUSxNQUFNO0FBQUEsSUFDcEQsS0FBSyxDQUFDLFFBQVEsUUFBUSxRQUFRLFFBQVEsUUFBUSxNQUFNO0FBQUEsSUFDcEQsS0FBSyxDQUFDLFFBQVEsUUFBUSxRQUFRLFFBQVEsUUFBUSxNQUFNO0FBQUEsSUFDcEQsS0FBSyxDQUFDLFFBQVEsUUFBUSxRQUFRLFFBQVEsUUFBUSxNQUFNO0FBQUEsSUFDcEQsS0FBSyxDQUFDLFFBQVEsUUFBUSxRQUFRLFFBQVEsUUFBUSxNQUFNO0FBQUEsSUFDcEQsS0FBSyxDQUFDLFFBQVEsUUFBUSxRQUFRLFFBQVEsUUFBUSxNQUFNO0FBQUEsSUFDcEQsS0FBSyxDQUFDLFFBQVEsUUFBUSxRQUFRLFFBQVEsUUFBUSxNQUFNO0FBQUEsSUFDcEQsS0FBSyxDQUFDLFFBQVEsUUFBUSxRQUFRLFFBQVEsUUFBUSxNQUFNO0FBQUEsSUFDcEQsS0FBSyxDQUFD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QUEsSUFDQTtBQUFBLElBQ0E7QUFBQSxJQUNBO0FBQUEsSUFDQTtBQUFBLElBQ0E7QUFBQSxJQUNBO0FBQUEsSUFDQTtBQUFBLElBQ0E7QUFBQSxJQUNBO0FBQUEsSUFDQTtBQUFBLEVBQ0Y7QUFFQSxNQUFNLGVBQWU7QUFBQSxJQUNuQjtBQUFBLElBQ0E7QUFBQSxJQUNBO0FBQUEsSUFDQTtBQUFBLElBQ0E7QUFBQSxJQUNBO0FBQUEsSUFDQTtBQUFBLElBQ0E7QUFBQSxJQUNBO0FBQUEsSUFDQTtBQUFBLElBQ0E7QUFBQSxJQUNBO0FBQUEsSUFDQTtBQUFBLElBQ0E7QUFBQSxJQUNBO0FBQUEsSUFDQTtBQUFBLElBQ0E7QUFBQSxJQUNBO0FBQUEsSUFDQTtBQUFBLEVBQ0Y7QUFFQSxNQUFNLGVBQWU7QUFBQSxJQUNuQjtBQUFBLElBQ0E7QUFBQSxJQUNBO0FBQUEsSUFDQTtBQUFBLElBQ0E7QUFBQSxJQUNBO0FBQUEsSUFDQTtBQUFBLElBQ0E7QUFBQSxJQUNBO0FBQUEsSUFDQTtBQUFBLElBQ0E7QUFBQSxJQUNBO0FBQUEsSUFDQTtBQUFBLElBQ0E7QUFBQSxJQUNBO0FBQUEsSUFDQTtBQUFBLElBQ0E7QUFBQSxJQUNBO0FBQUEsSUFDQTtBQUFBLEVBQ0Y7QUFHQSxNQUFNLHFCQUFxQjtBQUFBLElBQ3pCO0FBQUEsSUFDQTtBQUFBLElBQ0E7QUFBQSxJQUNBO0FBQUEsSUFDQTtBQUFBLElBQ0E7QUFBQSxJQUNBO0FBQUEsSUFDQTtBQUFBLElBQ0E7QUFBQSxJQUNBO0FBQUEsSUFDQTtBQUFBLElBQ0E7QUFBQSxJQUNBO0FBQUEsSUFDQTtBQUFBLElBQ0E7QUFBQSxJQUNBO0FBQUEsSUFDQTtBQUFBLElBQ0E7QUFBQSxJQUNBO0FBQUEsRUFDRjtBQTZGQSxNQUFNLGlCQUFpQjtBQUFBLElBQ3JCO0FBQUEsSUFDQTtBQUFBLElBQ0E7QUFBQSxJQUNBO0FBQUEsSUFDQTtBQUFBLElBQ0E7QUFBQSxJQUNBO0FBQUEsSUFDQTtBQUFBLElBQ0E7QUFBQSxJQUNBO0FBQUEsSUFDQTtBQUFBLElBQ0E7QUFBQSxJQUNBO0FBQUEsSUFDQTtBQUFBLElBQ0E7QUFBQSxJQUNBO0FBQUEsSUFDQTtBQUFBLElBQ0E7QUFBQSxJQUNBO0FBQUEsRUFDRjtBQUdBLE1BQU0sa0JBQWtCO0FBQUEsSUFDdEI7QUFBQSxJQUNBO0FBQUEsSUFDQTtBQUFBLElBQ0E7QUFBQSxJQUNBO0FBQUEsSUFDQTtBQUFBLElBQ0E7QUFBQSxJQUNBO0FBQUEsSUFDQTtBQUFBLElBQ0E7QUFBQSxJQUNBO0FBQUEsSUFDQTtBQUFBLElBQ0E7QUFBQSxJQUNBO0FBQUEsSUFDQTtBQUFBLElBQ0E7QUFBQSxJQUNBO0FBQUEsSUFDQTtBQUFBLElBQ0E7QUFBQSxFQUNGO0FBR0EsTUFBTSxrQkFBa0I7QUFBQSxJQUN0QjtBQUFBLElBQ0E7QUFBQSxJQUNBO0FBQUEsSUFDQTtBQUFBLElBQ0E7QUFBQSxJQUNBO0FBQUEsSUFDQTtBQUFBLElBQ0E7QUFBQSxJQUNBO0FBQUEsSUFDQTtBQUFBLElBQ0E7QUFBQSxJQUNBO0FBQUEsSUFDQTtBQUFBLElBQ0E7QUFBQSxJQUNBO0FBQUEsSUFDQTtBQUFBLElBQ0E7QUFBQSxJQUNBO0FBQUEsSUFDQTtBQUFBLEVBQ0Y7QUFHQSxNQUFNLGtCQUFrQjtBQUFBLElBQ3RCO0FBQUEsSUFDQTtBQUFBLElBQ0E7QUFBQSxJQUNBO0FBQUEsSUFDQTtBQUFBLElBQ0E7QUFBQSxJQUNBO0FBQUEsSUFDQTtBQUFBLElBQ0E7QUFBQSxJQUNBO0FBQUEsSUFDQTtBQUFBLElBQ0E7QUFBQSxJQUNBO0FBQUEsSUFDQTtBQUFBLElBQ0E7QUFBQSxJQUNBO0FBQUEsSUFDQTtBQUFBLElBQ0E7QUFBQSxJQUNBO0FBQUEsRUFDRjtBQUdBLE1BQU0sa0JBQWtCO0FBQUEsSUFDdEI7QUFBQSxJQUNBO0FBQUEsSUFDQTtBQUFBLElBQ0E7QUFBQSxJQUNBO0FBQUEsSUFDQTtBQUFBLElBQ0E7QUFBQSxJQUNBO0FBQUEsSUFDQTtBQUFBLEVBQ0Y7QUFHQSxNQUFNLHVCQUF1QjtBQUFBLElBQzNCO0FBQUEsSUFDQTtBQUFBLElBQ0E7QUFBQSxJQUNBO0FBQUEsSUFDQTtBQUFBLElBQ0E7QUFBQSxJQUNBO0FBQUEsSUFDQTtBQUFBLElBQ0E7QUFBQSxJQUNBO0FBQUEsSUFDQTtBQUFBLElBQ0E7QUFBQSxJQUNBO0FBQUEsSUFDQTtBQUFBLElBQ0E7QUFBQSxJQUNBO0FBQUEsSUFDQTtBQUFBLElBQ0E7QUFBQSxJQUNBO0FBQUEsRUFDRjtBQTBCQSxNQUFNLDBCQUEwQjtBQUFBLElBQzlCO0FBQUEsSUFDQTtBQUFBLElBQ0E7QUFBQSxJQUNBO0FBQUEsSUFDQTtBQUFBLElBQ0E7QUFBQSxJQUNBO0FBQUEsSUFDQTtBQUFBLElBQ0E7QUFBQSxJQUNBO0FBQUEsSUFDQTtBQUFBLElBQ0E7QUFBQSxJQUNBO0FBQUEsSUFDQTtBQUFBLElBQ0E7QUFBQSxJQUNBO0FBQUEsSUFDQTtBQUFBLElBQ0E7QUFBQSxFQUNGO0FBK0dBLE1BQU0sK0JBQStCO0FBQUEsSUFDbkM7QUFBQSxJQUNBO0FBQUEsSUFDQTtBQUFBLElBQ0E7QUFBQSxJQUNBO0FBQUEsSUFDQTtBQUFBLElBQ0E7QUFBQSxJQUNBO0FBQUEsSUFDQTtBQUFBLElBQ0E7QUFBQSxJQUNBO0FBQUEsSUFDQTtBQUFBLElBQ0E7QUFBQSxJQUNBO0FBQUEsSUFDQTtBQUFBLElBQ0E7QUFBQSxJQUNBO0FBQUEsSUFDQTtBQUFBLEVBQ0Y7QUFFQSxNQUFNLCtCQUErQjtBQUFBLElBQ25DO0FBQUEsSUFDQTtBQUFBLElBQ0E7QUFBQSxJQUNBO0FBQUEsSUFDQTtBQUFBLElBQ0E7QUFBQSxJQUNBO0FBQUEsSUFDQTtBQUFBLElBQ0E7QUFBQSxJQUNBO0FBQUEsSUFDQTtBQUFBLElBQ0E7QUFBQSxJQUNBO0FBQUEsSUFDQTtBQUFBLElBQ0E7QUFBQSxJQUNBO0FBQUEsSUFDQTtBQUFBLElBQ0E7QUFBQSxFQUNGO0FBR0EsTUFBTSxzQkFBc0I7QUFBQSxJQUMxQjtBQUFBLElBQ0E7QUFBQSxJQUNBO0FBQUEsSUFDQTtBQUFBLElBQ0E7QUFBQSxJQUNBO0FBQUEsSUFDQTtBQUFBLElBQ0E7QUFBQSxJQUNBO0FBQUEsSUFDQTtBQUFBLElBQ0E7QUFBQSxJQUNBO0FBQUEsSUFDQTtBQUFBLElBQ0E7QUFBQSxJQUNBO0FBQUEsSUFDQTtBQUFBLElBQ0E7QUFBQSxJQUNBO0FBQUEsRUFDRjtBQUdBLE1BQU0sdUJBQXVCO0FBQUEsSUFDM0I7QUFBQSxJQUNBO0FBQUEsSUFDQTtBQUFBLElBQ0E7QUFBQSxJQUNBO0FBQUEsSUFDQTtBQUFBLElBQ0E7QUFBQSxJQUNBO0FBQUEsSUFDQTtBQUFBLElBQ0E7QUFBQSxJQUNBO0FBQUEsSUFDQTtBQUFBLElBQ0E7QUFBQSxJQUNBO0FBQUEsSUFDQTtBQUFBLElBQ0E7QUFBQSxJQUNBO0FBQUEsSUFDQTtBQUFBLEVBQ0Y7QUFHQSxNQUFNLHVCQUF1QjtBQUFBLElBQzNCO0FBQUEsSUFDQTtBQUFBLElBQ0E7QUFBQSxJQUNBO0FBQUEsSUFDQTtBQUFBLElBQ0E7QUFBQSxJQUNBO0FBQUEsSUFDQTtBQUFBLElBQ0E7QUFBQSxJQUNBO0FBQUEsSUFDQTtBQUFBLElBQ0E7QUFBQSxJQUNBO0FBQUEsSUFDQTtBQUFBLElBQ0E7QUFBQSxJQUNBO0FBQUEsSUFDQTtBQUFBLElBQ0E7QUFBQSxFQUNGO0FBSUEsTUFBTSxhQUFhO0FBQUEsSUFDakI7QUFBQSxJQUNBO0FBQUEsSUFDQTtBQUFBLElBQ0E7QUFBQSxJQUNBO0FBQUEsSUFDQTtBQUFBLElBQ0E7QUFBQSxJQUNBO0FBQUEsSUFDQTtBQUFBLElBQ0E7QUFBQSxJQUNBO0FBQUEsSUFDQTtBQUFBLElBQ0E7QUFBQSxJQUNBO0FBQUEsRUFDRjtBQUVBLE1BQU0sZUFBZTtBQUFBLElBQ25CO0FBQUEsSUFDQTtBQUFBLElBQ0E7QUFBQSxJQUNBO0FBQUEsSUFDQTtBQUFBLElBQ0E7QUFBQSxJQUNBO0FBQUEsSUFDQTtBQUFBLElBQ0E7QUFBQSxJQUNBO0FBQUEsSUFDQTtBQUFBLElBQ0E7QUFBQSxJQUNBO0FBQUEsSUFDQTtBQUFBLEVBQ0Y7QUFFQSxNQUFNLGFBQWE7QUFBQSxJQUNqQjtBQUFBLElBQ0E7QUFBQSxJQUNBO0FBQUEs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QztBQUM1RSxZQUFNLFdBQVcsUUFBUSxTQUFTO0FBR2xDLFlBQU0sVUFBVSxXQUFXLE1BQU07QUFDakMsWUFBTSxLQUFLLEtBQUssSUFBSSxJQUFJLEtBQUssSUFBSSxhQUFhLFdBQVcsSUFBSSxLQUFLLE1BQU0sVUFBVSxXQUFXLElBQUksQ0FBQyxDQUFDLENBQUM7QUFDcEcsWUFBTSxLQUFLLEtBQUssSUFBSSxJQUFJLEtBQUssV0FBVyxFQUFFO0FBQzFDLFlBQU0sS0FBSyxXQUFXO0FBQ3RCLFlBQU0sS0FBSyxXQUFXO0FBR3RCLFVBQUksWUFBWTtBQUNoQixVQUFJLFNBQVMsS0FBSyxHQUFHLEtBQUssR0FBRyxLQUFLLEdBQUcsS0FBSyxDQUFDO0FBQzNDLFVBQUksWUFBWSxJQUFJO0FBRXBCLFVBQUksU0FBUyxLQUFLLEdBQUcsSUFBSSxLQUFLLEdBQUcsQ0FBQztBQUNsQyxVQUFJLFNBQVMsS0FBSyxHQUFHLEtBQUssS0FBSyxHQUFHLEtBQUssR0FBRyxDQUFDO0FBQzNDLFVBQUksU0FBUyxJQUFJLEtBQUssR0FBRyxHQUFHLEtBQUssQ0FBQztBQUNsQyxVQUFJLFNBQVMsS0FBSyxLQUFLLEdBQUcsS0FBSyxHQUFHLEdBQUcsS0FBSyxDQUFDO0FBQzNDLFVBQUksU0FBUyxLQUFLLEdBQUcsS0FBSyxHQUFHLEdBQUcsQ0FBQztBQUNqQyxVQUFJLFNBQVMsS0FBSyxLQUFLLEdBQUcsS0FBSyxHQUFHLEdBQUcsQ0FBQztBQUN0QyxVQUFJLFNBQVMsS0FBSyxHQUFHLEtBQUssS0FBSyxHQUFHLEdBQUcsQ0FBQztBQUN0QyxVQUFJLFNBQVMsS0FBSyxLQUFLLEdBQUcsS0FBSyxLQUFLLEdBQUcsR0FBRyxDQUFDO0FBRzNDLFVBQUksWUFBWSxJQUFJO0FBQ3BCLFVBQUksU0FBUyxVQUFVLEdBQUcsS0FBSyxLQUFLLEdBQUcsR0FBRyxDQUFDO0FBQzNDLFVBQUksU0FBUyxTQUFTLEtBQUssS0FBSyxHQUFHLEdBQUcsQ0FBQztBQUN2QyxVQUFJLFNBQVMsV0FBVyxXQUFXLElBQUksS0FBSyxLQUFLLEtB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
