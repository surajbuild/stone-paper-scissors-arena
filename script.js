/* ==========================================================================
   SPS ARENA — Real-Time Online Multiplayer Stone Paper Scissors
   Vanilla JavaScript | Firebase Auth (Anonymous) + Realtime Database
   ========================================================================== */

(() => {
  "use strict";

  /* ------------------------------------------------------------------------
     Constants & Configuration
     ------------------------------------------------------------------------ */
  const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // Excludes 0/O/1/I
  const ROOM_CODE_LENGTH = 6;
  const ROOM_TTL_MS = 2 * 60 * 60 * 1000; // 2 hours
  const QUEUE_STALE_MS = 60 * 1000; // Ignore searchers inactive > 60s
  const QUEUE_HEARTBEAT_MS = 15 * 1000;
  const REVEAL_DELAY_MS = 1150;
  const FINAL_ROUND_DELAY_MS = 2200;
  const NEXT_ROUND_COUNTDOWN_SEC = 6;
  const ACTIVE_ROOM_SESSION_KEY = "sps_active_room";
  const PREFS_KEY = "sps_ui_prefs_v1"; // UI preferences ONLY (name, avatar, sound)

  const AVATARS = ["⚡", "🔥", "🦊", "🐉", "🐺", "🎯", "🚀", "👑", "💎", "👾", "🦁", "⚔️"];
  const MOVES = {
    stone: { emoji: "🪨", label: "Stone", beats: "scissors", verb: "crushes" },
    paper: { emoji: "📄", label: "Paper", beats: "stone", verb: "covers" },
    scissors: { emoji: "✂️", label: "Scissors", beats: "paper", verb: "cuts" }
  };

  /* ------------------------------------------------------------------------
     Application State
     ------------------------------------------------------------------------ */
  const state = {
    firebaseReady: false,
    configured: false,
    auth: null,
    db: null,
    uid: null,
    isConnected: false,
    hasConnectedOnce: false,
    serverTimeOffset: 0,

    // Local profile preferences (synced to Firebase players/{uid})
    profile: {
      name: "",
      avatar: "⚡",
      stats: createEmptyStats()
    },
    muted: false,
    preferredBestOf: 5,

    // Active screen
    currentScreen: "landing",

    // Matchmaking state
    searching: false,
    queueRef: null,
    queueListener: null,
    queueAllRef: null,
    queueAllListener: null,
    queueHeartbeatTimer: null,
    queueElapsedTimer: null,
    queueRetryTimer: null,
    queueStartedAt: 0,
    claimingMatch: false,
    lastQueueSnapshot: {},

    // Room state
    roomCode: null,
    roomRef: null,
    mySlot: null, // 'p1' | 'p2'
    roomMeta: null,
    roomSlots: null,
    roomPlayers: {},
    roomState: null,
    roomHistory: {}, // { [matchNumber]: { [round]: entry } }
    roomCommitted: {}, // { [uid]: { locked, lockedAt } }
    roomNextReady: {}, // { [uid]: true }
    roomRematchVotes: {}, // { [uid]: true }
    roomListeners: [], // Array of { ref, event, fn }
    activeRoundListenerKey: null,
    activeNextReadyKey: null,
    activeRematchMatchKey: null,
    onDisconnectRefs: [],

    // Gameplay flow guards
    mySubmittedMove: null,
    mySubmittedRoundKey: null,
    submittingMove: false,
    resolvingRoundKey: null,
    revealedRoundKey: null,
    animatingRevealKey: null,
    revealTimer: null,
    finalResultTimer: null,
    autoNextTimer: null,
    autoNextRemaining: 0,
    quickMatchJoinTimer: null,
    confettiStopTimer: null,
    confettiRaf: null,
    pendingJoinFromUrl: null,
    leavingExplicitly: false,
    recordedLocalMatchKeys: new Set(),
    lastPlayedRoundSoundKey: null,
    lastPlayedMatchSoundKey: null,
    lastCopyMsg: ""
  };

  /* ------------------------------------------------------------------------
     DOM References
     ------------------------------------------------------------------------ */
  const el = {
    // Global
    brandHomeBtn: $("brandHomeBtn"),
    globalConnPill: $("globalConnPill"),
    globalConnLabel: $("globalConnLabel"),
    statsOpenBtn: $("statsOpenBtn"),
    rulesOpenBtn: $("rulesOpenBtn"),
    soundToggleBtn: $("soundToggleBtn"),
    setupBanner: $("setupBanner"),
    setupGuideBtn: $("setupGuideBtn"),
    footerSetupBtn: $("footerSetupBtn"),
    toastRegion: $("toastRegion"),
    confettiCanvas: $("confettiCanvas"),

    // Screens
    screenLanding: $("screenLanding"),
    screenMatchmaking: $("screenMatchmaking"),
    screenLobby: $("screenLobby"),
    screenArena: $("screenArena"),
    screenResult: $("screenResult"),

    // Landing
    avatarPickerBtn: $("avatarPickerBtn"),
    selectedAvatarEmoji: $("selectedAvatarEmoji"),
    avatarMenu: $("avatarMenu"),
    playerNameInput: $("playerNameInput"),
    matchLengthSelect: $("matchLengthSelect"),
    playerStatusChip: $("playerStatusChip"),
    playerStatusText: $("playerStatusText"),
    miniWins: $("miniWins"),
    miniLosses: $("miniLosses"),
    miniStreak: $("miniStreak"),
    playOnlineBtn: $("playOnlineBtn"),
    createRoomBtn: $("createRoomBtn"),
    joinRoomForm: $("joinRoomForm"),
    roomCodeInput: $("roomCodeInput"),
    joinRoomBtn: $("joinRoomBtn"),
    landingError: $("landingError"),

    // Matchmaking
    matchmakingStatus: $("matchmakingStatus"),
    matchmakingTimer: $("matchmakingTimer"),
    matchmakingFormat: $("matchmakingFormat"),
    cancelMatchmakingBtn: $("cancelMatchmakingBtn"),
    switchToPrivateBtn: $("switchToPrivateBtn"),

    // Lobby
    lobbyEyebrow: $("lobbyEyebrow"),
    lobbyHeading: $("lobbyHeading"),
    roomCodeCard: $("roomCodeCard"),
    lobbyLeaveBtn: $("lobbyLeaveBtn"),
    lobbyRoomCode: $("lobbyRoomCode"),
    copyCodeBtn: $("copyCodeBtn"),
    copyCodeTip: $("copyCodeTip"),
    shareInviteBtn: $("shareInviteBtn"),
    lobbyFormatWrap: $("lobbyFormatWrap"),
    lobbyFormatSelect: $("lobbyFormatSelect"),
    lobbyAvatarP1: $("lobbyAvatarP1"),
    lobbyNameP1: $("lobbyNameP1"),
    lobbyConnP1: $("lobbyConnP1"),
    lobbyReadyP1: $("lobbyReadyP1"),
    lobbyAvatarP2: $("lobbyAvatarP2"),
    lobbyNameP2: $("lobbyNameP2"),
    lobbyConnP2: $("lobbyConnP2"),
    lobbyReadyP2: $("lobbyReadyP2"),
    lobbyStatusMsg: $("lobbyStatusMsg"),
    lobbyReadyBtn: $("lobbyReadyBtn"),

    // Arena
    arenaRoomCode: $("arenaRoomCode"),
    arenaFormatLabel: $("arenaFormatLabel"),
    arenaRoundBadge: $("arenaRoundBadge"),
    arenaLeaveBtn: $("arenaLeaveBtn"),
    arenaAlertBanner: $("arenaAlertBanner"),
    arenaAlertText: $("arenaAlertText"),
    arenaAlertAction: $("arenaAlertAction"),
    selfAvatar: $("selfAvatar"),
    selfName: $("selfName"),
    selfConnBadge: $("selfConnBadge"),
    selfConnLabel: $("selfConnLabel"),
    selfScore: $("selfScore"),
    selfWinPips: $("selfWinPips"),
    oppAvatar: $("oppAvatar"),
    oppName: $("oppName"),
    oppConnBadge: $("oppConnBadge"),
    oppConnLabel: $("oppConnLabel"),
    oppScore: $("oppScore"),
    oppWinPips: $("oppWinPips"),
    battleStage: $("battleStage"),
    stageStatus: $("stageStatus"),
    selfFighter: $("selfFighter"),
    selfPickOrb: $("selfPickOrb"),
    selfPickEmoji: $("selfPickEmoji"),
    selfPickLabel: $("selfPickLabel"),
    oppFighter: $("oppFighter"),
    oppPickOrb: $("oppPickOrb"),
    oppPickEmoji: $("oppPickEmoji"),
    oppPickLabel: $("oppPickLabel"),
    clashText: $("clashText"),
    clashSub: $("clashSub"),
    targetWinsText: $("targetWinsText"),
    resultBar: $("resultBar"),
    resultHeadline: $("resultHeadline"),
    resultReason: $("resultReason"),
    nextRoundBtn: $("nextRoundBtn"),
    nextRoundNote: $("nextRoundNote"),
    choicesSection: $("choicesSection"),
    choicesHint: $("choicesHint"),
    btnStone: $("btnStone"),
    btnPaper: $("btnPaper"),
    btnScissors: $("btnScissors"),
    historyCount: $("historyCount"),
    historyList: $("historyList"),

    // Match Result
    matchResultCard: $("matchResultCard"),
    matchResultEmoji: $("matchResultEmoji"),
    matchResultEyebrow: $("matchResultEyebrow"),
    matchResultHeading: $("matchResultHeading"),
    matchResultSub: $("matchResultSub"),
    finalSelfBox: $("finalSelfBox"),
    finalSelfAvatar: $("finalSelfAvatar"),
    finalSelfName: $("finalSelfName"),
    finalSelfScore: $("finalSelfScore"),
    finalOppBox: $("finalOppBox"),
    finalOppAvatar: $("finalOppAvatar"),
    finalOppName: $("finalOppName"),
    finalOppScore: $("finalOppScore"),
    resultHistoryRecap: $("resultHistoryRecap"),
    rematchStatus: $("rematchStatus"),
    rematchBtn: $("rematchBtn"),
    resultHomeBtn: $("resultHomeBtn"),

    // Dialogs
    rulesDialog: $("rulesDialog"),
    statsDialog: $("statsDialog"),
    leaveDialog: $("leaveDialog"),
    setupDialog: $("setupDialog"),

    // Stats Modal
    statMatches: $("statMatches"),
    statWins: $("statWins"),
    statLosses: $("statLosses"),
    statDraws: $("statDraws"),
    statWinRate: $("statWinRate"),
    statBestStreak: $("statBestStreak"),
    statCurrentStreak: $("statCurrentStreak"),
    statFavMove: $("statFavMove")
  };

  function $(id) {
    return document.getElementById(id);
  }

  /* ------------------------------------------------------------------------
     Web Audio API Sound Engine (zero external audio files needed)
     ------------------------------------------------------------------------ */
  const SoundEngine = (() => {
    let ctx = null;

    function ensureContext() {
      if (state.muted) return null;
      if (!ctx) {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (!AudioCtx) return null;
        ctx = new AudioCtx();
      }
      if (ctx.state === "suspended") {
        ctx.resume().catch(() => {});
      }
      return ctx;
    }

    function tone({ freq = 440, endFreq = null, duration = 0.12, type = "sine", gain = 0.08, delay = 0 }) {
      const ac = ensureContext();
      if (!ac) return;
      const start = ac.currentTime + delay;
      const osc = ac.createOscillator();
      const vol = ac.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, start);
      if (endFreq !== null) {
        osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), start + duration);
      }
      vol.gain.setValueAtTime(0.0001, start);
      vol.gain.linearRampToValueAtTime(gain, start + 0.015);
      vol.gain.exponentialRampToValueAtTime(0.0001, start + duration);
      osc.connect(vol);
      vol.connect(ac.destination);
      osc.start(start);
      osc.stop(start + duration + 0.02);
    }

    return {
      click: () => tone({ freq: 520, endFreq: 680, duration: 0.06, type: "triangle", gain: 0.05 }),
      lock: () => {
        tone({ freq: 440, duration: 0.08, type: "triangle", gain: 0.07 });
        tone({ freq: 660, duration: 0.11, type: "triangle", gain: 0.07, delay: 0.06 });
      },
      tick: () => tone({ freq: 340, duration: 0.05, type: "square", gain: 0.025 }),
      joined: () => {
        tone({ freq: 523.25, duration: 0.11, type: "sine", gain: 0.08 });
        tone({ freq: 659.25, duration: 0.16, type: "sine", gain: 0.08, delay: 0.09 });
      },
      roundWin: () => {
        tone({ freq: 523.25, duration: 0.12, type: "triangle", gain: 0.08 });
        tone({ freq: 659.25, duration: 0.12, type: "triangle", gain: 0.08, delay: 0.08 });
        tone({ freq: 783.99, duration: 0.24, type: "triangle", gain: 0.09, delay: 0.16 });
      },
      roundLose: () => {
        tone({ freq: 320, endFreq: 220, duration: 0.22, type: "sawtooth", gain: 0.045 });
        tone({ freq: 240, endFreq: 165, duration: 0.26, type: "sawtooth", gain: 0.04, delay: 0.14 });
      },
      roundDraw: () => {
        tone({ freq: 440, duration: 0.12, type: "sine", gain: 0.06 });
        tone({ freq: 440, duration: 0.14, type: "sine", gain: 0.06, delay: 0.14 });
      },
      matchWin: () => {
        [523.25, 659.25, 783.99, 1046.5].forEach((f, idx) => {
          tone({ freq: f, duration: idx === 3 ? 0.45 : 0.14, type: "triangle", gain: 0.09, delay: idx * 0.1 });
        });
      },
      matchLose: () => {
        [392, 349.23, 311.13, 261.63].forEach((f, idx) => {
          tone({ freq: f, duration: idx === 3 ? 0.42 : 0.16, type: "sine", gain: 0.07, delay: idx * 0.12 });
        });
      },
      error: () => tone({ freq: 210, endFreq: 150, duration: 0.16, type: "sawtooth", gain: 0.045 })
    };
  })();

  /* ------------------------------------------------------------------------
     Utility Helpers
     ------------------------------------------------------------------------ */
  function createEmptyStats() {
    return {
      matchesPlayed: 0,
      wins: 0,
      losses: 0,
      draws: 0,
      currentStreak: 0,
      bestStreak: 0,
      roundsWon: 0,
      roundsLost: 0,
      moves: { stone: 0, paper: 0, scissors: 0 }
    };
  }

  function normalizeStats(raw) {
    const base = createEmptyStats();
    if (!raw || typeof raw !== "object") return base;
    return {
      matchesPlayed: Number(raw.matchesPlayed) || 0,
      wins: Number(raw.wins) || 0,
      losses: Number(raw.losses) || 0,
      draws: Number(raw.draws) || 0,
      currentStreak: Number(raw.currentStreak) || 0,
      bestStreak: Number(raw.bestStreak) || 0,
      roundsWon: Number(raw.roundsWon) || 0,
      roundsLost: Number(raw.roundsLost) || 0,
      moves: {
        stone: Number(raw.moves?.stone) || 0,
        paper: Number(raw.moves?.paper) || 0,
        scissors: Number(raw.moves?.scissors) || 0
      }
    };
  }

  function generateRoomCode() {
    const values = new Uint32Array(ROOM_CODE_LENGTH);
    if (window.crypto && window.crypto.getRandomValues) {
      window.crypto.getRandomValues(values);
    } else {
      for (let i = 0; i < values.length; i++) {
        values[i] = Math.floor(Math.random() * 0xffffffff);
      }
    }
    let code = "";
    for (let i = 0; i < ROOM_CODE_LENGTH; i++) {
      code += CODE_ALPHABET[values[i] % CODE_ALPHABET.length];
    }
    return code;
  }

  function sanitizeName(value) {
    const trimmed = String(value || "").replace(/\s+/g, " ").trim().slice(0, 20);
    return trimmed;
  }

  function sanitizeRoomCode(value) {
    return String(value || "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, ROOM_CODE_LENGTH);
  }

  function isValidRoomCode(code) {
    return /^[A-HJ-NP-Z2-9]{6}$/.test(code);
  }

  function getPlayerNameOrFallback() {
    const entered = sanitizeName(el.playerNameInput.value);
    if (entered) {
      state.profile.name = entered;
      saveUiPrefs();
      return entered;
    }
    if (state.profile.name) return state.profile.name;
    const suffix = state.uid ? state.uid.slice(0, 4).toUpperCase() : Math.floor(1000 + Math.random() * 9000);
    const fallback = `Player-${suffix}`;
    state.profile.name = fallback;
    el.playerNameInput.value = fallback;
    saveUiPrefs();
    return fallback;
  }

  function loadUiPrefs() {
    try {
      const raw = localStorage.getItem(PREFS_KEY);
      if (!raw) return;
      const prefs = JSON.parse(raw);
      if (typeof prefs.name === "string") state.profile.name = sanitizeName(prefs.name);
      if (typeof prefs.avatar === "string" && AVATARS.includes(prefs.avatar)) {
        state.profile.avatar = prefs.avatar;
      }
      if (typeof prefs.muted === "boolean") state.muted = prefs.muted;
      if ([3, 5, 7].includes(Number(prefs.bestOf))) state.preferredBestOf = Number(prefs.bestOf);
    } catch {
      // Ignore storage access errors
    }
  }

  function saveUiPrefs() {
    try {
      localStorage.setItem(PREFS_KEY, JSON.stringify({
        name: state.profile.name,
        avatar: state.profile.avatar,
        muted: state.muted,
        bestOf: state.preferredBestOf
      }));
    } catch {
      // Ignore storage access errors
    }
  }

  function setActiveRoomHint(code) {
    try {
      if (code) {
        sessionStorage.setItem(ACTIVE_ROOM_SESSION_KEY, code);
        const url = new URL(window.location.href);
        url.searchParams.set("room", code);
        window.history.replaceState({}, "", url.toString());
      } else {
        sessionStorage.removeItem(ACTIVE_ROOM_SESSION_KEY);
        const url = new URL(window.location.href);
        url.searchParams.delete("room");
        window.history.replaceState({}, "", url.toString());
      }
    } catch {
      // Ignore history/session errors
    }
  }

  function getRoomCodeFromUrl() {
    try {
      const params = new URLSearchParams(window.location.search);
      const raw = params.get("room");
      return raw ? sanitizeRoomCode(raw) : "";
    } catch {
      return "";
    }
  }

  function showToast(message, type = "info", duration = 3000) {
    const toast = document.createElement("div");
    toast.className = `toast toast-${type}`;
    toast.textContent = message;
    el.toastRegion.appendChild(toast);
    requestAnimationFrame(() => toast.classList.add("show"));
    setTimeout(() => {
      toast.classList.remove("show");
      setTimeout(() => toast.remove(), 260);
    }, duration);
  }

  function showLandingError(message) {
    if (!message) {
      el.landingError.hidden = true;
      el.landingError.textContent = "";
      return;
    }
    el.landingError.textContent = message;
    el.landingError.hidden = false;
    SoundEngine.error();
  }

  function setJoinLoading(loading) {
    el.joinRoomBtn.disabled = loading;
    el.joinRoomBtn.querySelector(".btn-label").textContent = loading ? "Joining…" : "Join Room";
    el.joinRoomBtn.querySelector(".btn-spinner").hidden = !loading;
  }

  function showScreen(name) {
    state.currentScreen = name;
    const map = {
      landing: el.screenLanding,
      matchmaking: el.screenMatchmaking,
      lobby: el.screenLobby,
      arena: el.screenArena,
      result: el.screenResult
    };
    Object.entries(map).forEach(([key, node]) => {
      node.hidden = key !== name;
    });
    if (name !== "result") stopConfetti();
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function decideRoundWinner(p1Move, p2Move) {
    if (p1Move === p2Move) return "draw";
    return MOVES[p1Move].beats === p2Move ? "p1" : "p2";
  }

  function getRoundReason(p1Move, p2Move) {
    if (p1Move === p2Move) {
      return `Both players chose ${MOVES[p1Move].label}`;
    }
    const winnerMove = MOVES[p1Move].beats === p2Move ? p1Move : p2Move;
    const loserMove = winnerMove === p1Move ? p2Move : p1Move;
    return `${MOVES[winnerMove].label} ${MOVES[winnerMove].verb} ${MOVES[loserMove].label}`;
  }

  function getOpponentSlot() {
    return state.mySlot === "p1" ? "p2" : "p1";
  }

  function getPlayerBySlot(slot) {
    const uid = state.roomSlots?.[slot];
    if (!uid) return null;
    return state.roomPlayers?.[uid] || null;
  }

  function getMatchRoundsList(matchNumber) {
    const bucket = state.roomHistory?.[matchNumber];
    if (!bucket || typeof bucket !== "object") return [];
    return Object.values(bucket)
      .filter((entry) => entry && typeof entry === "object" && entry.winnerSlot)
      .sort((a, b) => Number(a.round) - Number(b.round));
  }

  function computeMatchScores(matchNumber) {
    const rounds = getMatchRoundsList(matchNumber);
    let p1 = 0;
    let p2 = 0;
    let draws = 0;
    for (const r of rounds) {
      if (r.winnerSlot === "p1") p1++;
      else if (r.winnerSlot === "p2") p2++;
      else draws++;
    }
    return { p1, p2, draws, roundsPlayed: rounds.length, rounds };
  }

  function evaluateMatchOutcome(matchNumber, bestOf) {
    const targetWins = Math.ceil(bestOf / 2);
    const scores = computeMatchScores(matchNumber);
    if (scores.p1 >= targetWins) return "p1";
    if (scores.p2 >= targetWins) return "p2";
    if (scores.roundsPlayed >= bestOf) {
      if (scores.p1 > scores.p2) return "p1";
      if (scores.p2 > scores.p1) return "p2";
      return "draw";
    }
    return null;
  }

  function serverNow() {
    return Date.now() + (state.serverTimeOffset || 0);
  }

  function formatElapsed(ms) {
    const totalSec = Math.max(0, Math.floor(ms / 1000));
    const m = Math.floor(totalSec / 60);
    const s = totalSec % 60;
    return `${m}:${String(s).padStart(2, "0")}`;
  }

  function formatConnBadge(badgeEl, labelEl, playerObj) {
    if (!playerObj) {
      badgeEl.dataset.status = "waiting";
      if (labelEl) labelEl.textContent = "Waiting";
      return;
    }
    if (playerObj.left || playerObj.status === "left") {
      badgeEl.dataset.status = "left";
      if (labelEl) labelEl.textContent = "Left";
      return;
    }
    if (!playerObj.online || playerObj.status === "disconnected") {
      badgeEl.dataset.status = "disconnected";
      if (labelEl) labelEl.textContent = "Disconnected";
      return;
    }
    if (playerObj.status === "reconnecting") {
      badgeEl.dataset.status = "reconnecting";
      if (labelEl) labelEl.textContent = "Reconnecting…";
      return;
    }
    badgeEl.dataset.status = "online";
    if (labelEl) labelEl.textContent = "Online";
  }

  function legacyCopy(text) {
    const prev = document.activeElement;
    const field = Object.assign(document.createElement("textarea"), { value: text });
    field.setAttribute("readonly", "");
    field.style.cssText = "position:fixed;inset-block-start:0;opacity:0";
    document.body.append(field);
    field.select();
    try {
      return document.execCommand("copy");
    } finally {
      field.remove();
      prev?.focus?.({ preventScroll: true });
    }
  }

  async function copyText(text) {
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(text);
        return true;
      }
      return legacyCopy(text);
    } catch {
      return legacyCopy(text);
    }
  }

  function reportCopyFeedback(button, tipEl, ok) {
    clearTimeout(button._copyTimer);
    button.removeAttribute("data-copied");
    button.removeAttribute("data-failed");
    let msg = ok ? "Copied!" : "Copy failed";
    if (msg === state.lastCopyMsg) msg += "\u00A0"; // VoiceOver re-announcement dedup
    state.lastCopyMsg = msg;
    tipEl.textContent = "";
    void button.offsetWidth;
    button.setAttribute(ok ? "data-copied" : "data-failed", "");
    requestAnimationFrame(() => {
      tipEl.textContent = msg;
    });
    button._copyTimer = setTimeout(() => {
      button.removeAttribute("data-copied");
      button.removeAttribute("data-failed");
      tipEl.textContent = "";
    }, 2000);
  }

  /* ------------------------------------------------------------------------
     Confetti Celebration (Canvas 2D, respects prefers-reduced-motion)
     ------------------------------------------------------------------------ */
  function launchConfetti() {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    stopConfetti();
    const canvas = el.confettiCanvas;
    const ctx = canvas.getContext("2d");
    const resize = () => {
      canvas.width = window.innerWidth;
      canvas.height = window.innerHeight;
    };
    resize();

    const colors = ["#22d3ee", "#f43f5e", "#fbbf24", "#10b981", "#a78bfa", "#ffffff"];
    const pieces = Array.from({ length: 130 }, () => ({
      x: Math.random() * canvas.width,
      y: -20 - Math.random() * canvas.height * 0.4,
      w: 6 + Math.random() * 8,
      h: 4 + Math.random() * 6,
      vx: (Math.random() - 0.5) * 4.5,
      vy: 2.5 + Math.random() * 4.5,
      rot: Math.random() * Math.PI * 2,
      vrot: (Math.random() - 0.5) * 0.22,
      color: colors[Math.floor(Math.random() * colors.length)]
    }));

    const startTime = performance.now();
    const maxDuration = 4600;

    function frame(now) {
      const elapsed = now - startTime;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      const fade = elapsed > maxDuration - 1000 ? Math.max(0, (maxDuration - elapsed) / 1000) : 1;
      ctx.globalAlpha = fade;

      for (const p of pieces) {
        p.x += p.vx;
        p.y += p.vy;
        p.rot += p.vrot;
        p.vy += 0.04;
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.fillStyle = p.color;
        ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
        ctx.restore();
      }

      if (elapsed < maxDuration) {
        state.confettiRaf = requestAnimationFrame(frame);
      } else {
        stopConfetti();
      }
    }

    state.confettiRaf = requestAnimationFrame(frame);
    state.confettiStopTimer = setTimeout(stopConfetti, maxDuration + 100);
  }

  function stopConfetti() {
    if (state.confettiRaf) cancelAnimationFrame(state.confettiRaf);
    state.confettiRaf = null;
    if (state.confettiStopTimer) clearTimeout(state.confettiStopTimer);
    state.confettiStopTimer = null;
    const ctx = el.confettiCanvas.getContext("2d");
    ctx?.clearRect(0, 0, el.confettiCanvas.width, el.confettiCanvas.height);
  }

  /* ------------------------------------------------------------------------
     Firebase Listener Registry (guarantees full cleanup on leave)
     ------------------------------------------------------------------------ */
  function attachRoomListener(ref, event, handler) {
    ref.on(event, handler, (err) => {
      console.warn("[SPS] Firebase listener error:", ref.toString(), err?.message || err);
    });
    state.roomListeners.push({ ref, event, fn: handler });
  }

  function detachRoomListeners() {
    for (const item of state.roomListeners) {
      item.ref.off(item.event, item.fn);
    }
    state.roomListeners = [];
    state.activeRoundListenerKey = null;
    state.activeNextReadyKey = null;
    state.activeRematchMatchKey = null;
  }

  function registerDisconnectRef(ref) {
    state.onDisconnectRefs.push(ref);
  }

  function cancelDisconnectRefs() {
    for (const d of state.onDisconnectRefs) {
      try {
        d.cancel();
      } catch {
        // Ignore if already offline
      }
    }
    state.onDisconnectRefs = [];
  }

  function clearGameplayTimers() {
    clearTimeout(state.revealTimer);
    state.revealTimer = null;
    clearTimeout(state.finalResultTimer);
    state.finalResultTimer = null;
    clearTimeout(state.quickMatchJoinTimer);
    state.quickMatchJoinTimer = null;
    stopAutoNextCountdown();
  }

  /* ------------------------------------------------------------------------
     Firebase Initialization, Auth & Global Presence
     ------------------------------------------------------------------------ */
  function initFirebase() {
    if (!window.isFirebaseConfigured || !window.isFirebaseConfigured()) {
      state.configured = false;
      updateGlobalConnUI("unconfigured", "Setup Required");
      el.setupBanner.hidden = false;
      el.playerStatusText.textContent = "Configure firebase-config.js to play online";
      return;
    }

    if (typeof firebase === "undefined") {
      updateGlobalConnUI("disconnected", "SDK Missing");
      el.playerStatusText.textContent = "Failed to load Firebase SDK";
      return;
    }

    try {
      if (!firebase.apps.length) {
        firebase.initializeApp(window.FIREBASE_CONFIG);
      }
      state.auth = firebase.auth();
      state.db = firebase.database();
      state.configured = true;
      state.firebaseReady = true;
      el.setupBanner.hidden = true;
      updateGlobalConnUI("connecting", "Connecting…");

      // Connection state listener
      state.db.ref(".info/connected").on("value", handleConnectionChange);

      // Server time offset listener (prevents device clock skew bugs)
      state.db.ref(".info/serverTimeOffset").on("value", (snap) => {
        state.serverTimeOffset = Number(snap.val()) || 0;
      });

      // Auth state listener
      state.auth.onAuthStateChanged(async (user) => {
        if (!user) return;
        state.uid = user.uid;
        el.playerStatusChip.dataset.online = state.isConnected ? "true" : "false";
        el.playerStatusText.textContent = `Connected • ID #${user.uid.slice(0, 6).toUpperCase()}`;
        await syncPlayerProfileToDb();
        listenToPlayerStats();
        await attemptAutoResumeOrPrefill();
      });

      // Sign in anonymously
      state.auth.signInAnonymously().catch((err) => {
        console.error("[SPS] Anonymous auth failed:", err);
        updateGlobalConnUI("disconnected", "Auth Failed");
        el.playerStatusText.textContent = "Enable Anonymous Auth in Firebase Console";
        showToast("Anonymous authentication failed. Check Firebase Console settings.", "error", 5000);
      });
    } catch (err) {
      console.error("[SPS] Firebase init error:", err);
      updateGlobalConnUI("disconnected", "Config Error");
      showToast("Invalid Firebase configuration. Check firebase-config.js.", "error", 5000);
    }
  }

  function updateGlobalConnUI(status, label) {
    el.globalConnPill.dataset.state = status;
    el.globalConnLabel.textContent = label;
  }

  function handleConnectionChange(snap) {
    const connected = Boolean(snap.val());
    const wasConnected = state.isConnected;
    state.isConnected = connected;

    if (connected) {
      state.hasConnectedOnce = true;
      updateGlobalConnUI("online", "Online");
      el.playerStatusChip.dataset.online = "true";
      if (!wasConnected && state.uid) {
        showToast("Back online!", "success", 2000);
      }
      if (state.roomCode && state.uid && !state.leavingExplicitly) {
        registerRoomPresence();
      }
      if (state.searching && state.uid) {
        rehydrateQueueEntry();
      }
    } else if (state.hasConnectedOnce) {
      updateGlobalConnUI("reconnecting", "Reconnecting…");
      el.playerStatusChip.dataset.online = "false";
      if (state.roomCode) {
        renderArena();
      }
    } else {
      updateGlobalConnUI("connecting", "Connecting…");
    }

    // Update choice availability when connectivity changes
    if (state.currentScreen === "arena") {
      updateArenaControlsInteractivity();
    }
  }

  async function syncPlayerProfileToDb() {
    if (!state.uid || !state.db) return;
    const name = getPlayerNameOrFallback();
    try {
      await state.db.ref(`players/${state.uid}`).update({
        name,
        avatar: state.profile.avatar,
        lastSeen: firebase.database.ServerValue.TIMESTAMP
      });
    } catch (err) {
      console.warn("[SPS] Profile sync warning:", err?.message || err);
    }
  }

  function listenToPlayerStats() {
    if (!state.uid || !state.db) return;
    state.db.ref(`players/${state.uid}/stats`).on("value", (snap) => {
      state.profile.stats = normalizeStats(snap.val());
      renderStatsUI();
    });
  }

  function renderStatsUI() {
    const s = state.profile.stats;
    el.miniWins.textContent = String(s.wins);
    el.miniLosses.textContent = String(s.losses);
    el.miniStreak.textContent = `${s.currentStreak}🔥`;

    el.statMatches.textContent = String(s.matchesPlayed);
    el.statWins.textContent = String(s.wins);
    el.statLosses.textContent = String(s.losses);
    el.statDraws.textContent = String(s.draws);
    const rate = s.matchesPlayed > 0 ? Math.round((s.wins / s.matchesPlayed) * 100) : 0;
    el.statWinRate.textContent = `${rate}%`;
    el.statBestStreak.textContent = String(s.bestStreak);
    el.statCurrentStreak.textContent = String(s.currentStreak);

    const moveEntries = Object.entries(s.moves);
    const top = moveEntries.sort((a, b) => b[1] - a[1])[0];
    el.statFavMove.textContent = top && top[1] > 0 ? `${MOVES[top[0]].emoji} ${MOVES[top[0]].label}` : "—";
  }

  /* ------------------------------------------------------------------------
     Auto-Resume Active Room (Refresh Support) & Invite URL Prefill
     ------------------------------------------------------------------------ */
  async function attemptAutoResumeOrPrefill() {
    if (!state.uid || !state.db || state.roomCode) return;

    const urlCode = getRoomCodeFromUrl();
    let sessionCode = "";
    try {
      sessionCode = sanitizeRoomCode(sessionStorage.getItem(ACTIVE_ROOM_SESSION_KEY) || "");
    } catch {
      sessionCode = "";
    }

    const candidateCode = isValidRoomCode(urlCode) ? urlCode : isValidRoomCode(sessionCode) ? sessionCode : "";
    if (!candidateCode) return;

    try {
      const [metaSnap, slotsSnap] = await Promise.all([
        state.db.ref(`rooms/${candidateCode}/meta`).once("value"),
        state.db.ref(`rooms/${candidateCode}/slots`).once("value")
      ]);

      const meta = metaSnap.val();
      const slots = slotsSnap.val();

      if (!meta || !slots) {
        if (urlCode) {
          el.roomCodeInput.value = urlCode;
          showLandingError(`Invite room ${urlCode} was not found or has expired.`);
        }
        setActiveRoomHint(null);
        return;
      }

      const isExpired = meta.expiresAt && serverNow() > meta.expiresAt;
      const isParticipant = slots.p1 === state.uid || slots.p2 === state.uid;

      if (isParticipant && !isExpired && meta.status !== "abandoned") {
        // Check we didn't explicitly leave earlier
        const meSnap = await state.db.ref(`rooms/${candidateCode}/players/${state.uid}`).once("value");
        const me = meSnap.val();
        if (me && !me.left) {
          showToast(`Reconnected to room ${candidateCode}`, "success", 2600);
          const mySlot = slots.p1 === state.uid ? "p1" : "p2";
          enterRoom(candidateCode, mySlot);
          return;
        }
      }

      // Not a participant yet — prefill code input so they can click Join Room
      if (urlCode && !isExpired && meta.status !== "abandoned") {
        el.roomCodeInput.value = urlCode;
        showToast(`Invite loaded for room ${urlCode}. Click Join Room to enter!`, "info", 4200);
      } else {
        setActiveRoomHint(null);
      }
    } catch (err) {
      console.warn("[SPS] Auto-resume check failed:", err?.message || err);
    }
  }

  /* ------------------------------------------------------------------------
     Guard Helper Before Starting Any Online Action
     ------------------------------------------------------------------------ */
  function ensureReadyForOnlineAction() {
    showLandingError("");
    if (!state.configured || !state.firebaseReady) {
      el.setupDialog.showModal();
      return false;
    }
    if (!state.uid) {
      showLandingError("Still signing in to Firebase. Please wait a moment and try again.");
      return false;
    }
    if (!state.isConnected) {
      showLandingError("You appear to be offline. Reconnect to the internet and try again.");
      return false;
    }
    return true;
  }

  /* ------------------------------------------------------------------------
     Create Private Room
     ------------------------------------------------------------------------ */
  async function createRoom({ isQuickMatch = false, expectedOpponent = null, bestOfOverride = null } = {}) {
    if (!isQuickMatch && !ensureReadyForOnlineAction()) return null;

    const name = getPlayerNameOrFallback();
    const avatar = state.profile.avatar;
    const bestOf = [3, 5, 7].includes(Number(bestOfOverride)) ? Number(bestOfOverride) : state.preferredBestOf;
    const targetWins = Math.ceil(bestOf / 2);

    for (let attempt = 0; attempt < 6; attempt++) {
      const code = generateRoomCode();
      const slotP1Ref = state.db.ref(`rooms/${code}/slots/p1`);

      try {
        const tx = await slotP1Ref.transaction((current) => {
          if (current !== null) return; // Room code collision — abort
          return state.uid;
        });

        if (!tx.committed) continue;

        const now = firebase.database.ServerValue.TIMESTAMP;
        const expiresAt = serverNow() + ROOM_TTL_MS;

        const meta = {
          code,
          hostUid: state.uid,
          isQuickMatch: Boolean(isQuickMatch),
          bestOf,
          targetWins,
          status: "waiting",
          createdAt: now,
          updatedAt: now,
          expiresAt
        };
        if (expectedOpponent) meta.expectedOpponent = expectedOpponent;

        const playerData = {
          uid: state.uid,
          slot: "p1",
          name,
          avatar,
          online: true,
          status: "online",
          ready: Boolean(isQuickMatch),
          left: false,
          lastSeen: now
        };

        const initialState = {
          matchNumber: 1,
          currentRound: 1,
          phase: "lobby",
          matchWinnerSlot: null,
          resultAt: null,
          updatedAt: now
        };

        await state.db.ref(`rooms/${code}`).update({
          meta,
          [`players/${state.uid}`]: playerData,
          state: initialState
        });

        if (!isQuickMatch) {
          SoundEngine.joined();
          enterRoom(code, "p1");
        }
        return code;
      } catch (err) {
        console.error("[SPS] Create room attempt failed:", err);
        if (attempt === 5) {
          if (!isQuickMatch) {
            showLandingError("Could not create room. Check Firebase rules and internet connection.");
          }
          return null;
        }
      }
    }

    if (!isQuickMatch) showLandingError("Could not allocate a unique room code. Please try again.");
    return null;
  }

  /* ------------------------------------------------------------------------
     Join Room by Code
     ------------------------------------------------------------------------ */
  async function joinRoom(rawCode, { autoReady = false, fromQuickMatch = false, retryAttempt = 0 } = {}) {
    const code = sanitizeRoomCode(rawCode);
    if (!isValidRoomCode(code)) {
      if (fromQuickMatch) {
        showScreen("landing");
        showToast("Matched room code was invalid. Please try Play Online again.", "error", 4500);
      } else {
        showLandingError("Enter a valid 6-character room code (letters & numbers).");
      }
      return false;
    }

    if (fromQuickMatch) {
      // Wait briefly if mobile network flickered during Quick Match handoff
      if (!state.isConnected) {
        for (let i = 0; i < 8 && !state.isConnected; i++) {
          await new Promise((r) => setTimeout(r, 500));
        }
      }
      if (!state.configured || !state.firebaseReady || !state.uid || !state.isConnected) {
        showScreen("landing");
        showToast("Connection lost while joining match. Please try Play Online again.", "error", 4500);
        return false;
      }
    } else if (!ensureReadyForOnlineAction()) {
      return false;
    }

    const failJoin = async (msg, retryable = false) => {
      if (fromQuickMatch && retryable && retryAttempt < 2) {
        await new Promise((r) => setTimeout(r, 600));
        return joinRoom(code, { autoReady, fromQuickMatch, retryAttempt: retryAttempt + 1 });
      }
      if (fromQuickMatch) {
        showScreen("landing");
        showToast(msg, "error", 4500);
      } else {
        showLandingError(msg);
      }
      return false;
    };

    setJoinLoading(true);
    try {
      const [metaSnap, slotsSnap] = await Promise.all([
        state.db.ref(`rooms/${code}/meta`).once("value"),
        state.db.ref(`rooms/${code}/slots`).once("value")
      ]);

      const meta = metaSnap.val();
      const slots = slotsSnap.val();

      if (!meta || !slots || !slots.p1) {
        return await failJoin(`Room "${code}" does not exist. Double-check the code and try again.`, true);
      }

      if (meta.status === "abandoned") {
        return await failJoin(`Room "${code}" has been closed by a player.`, false);
      }

      if (meta.expiresAt && serverNow() > meta.expiresAt) {
        return await failJoin(`Room "${code}" has expired. Ask your friend to create a new room.`, false);
      }

      // Already a participant (prevent duplicate joining; seamlessly rejoin if active)
      if (slots.p1 === state.uid || slots.p2 === state.uid) {
        const slot = slots.p1 === state.uid ? "p1" : "p2";
        showToast("You are already in this room — rejoining!", "info");
        enterRoom(code, slot);
        return true;
      }

      // Full room check
      if (slots.p2) {
        return await failJoin(`Room "${code}" is already full (2/2 players).`, false);
      }

      // Quick match protection
      if (meta.expectedOpponent && meta.expectedOpponent !== state.uid) {
        return await failJoin(`Room "${code}" is reserved for a Quick Match.`, false);
      }

      // Atomically claim slot p2 with a transaction (applyLocally=false avoids null abort flicker)
      const tx = await state.db.ref(`rooms/${code}/slots/p2`).transaction((current) => {
        if (current !== null) return; // Someone else just grabbed P2
        return state.uid;
      }, undefined, false);

      if (!tx.committed) {
        return await failJoin(`Room "${code}" just filled up. Try another room code.`, false);
      }

      const name = getPlayerNameOrFallback();
      const now = firebase.database.ServerValue.TIMESTAMP;
      await state.db.ref(`rooms/${code}`).update({
        [`players/${state.uid}`]: {
          uid: state.uid,
          slot: "p2",
          name,
          avatar: state.profile.avatar,
          online: true,
          status: "online",
          ready: Boolean(autoReady),
          left: false,
          lastSeen: now
        },
        "meta/updatedAt": now
      });

      SoundEngine.joined();
      enterRoom(code, "p2");
      return true;
    } catch (err) {
      console.error("[SPS] Join room error:", err);
      return await failJoin("Unable to join room. Check your connection and try again.", true);
    } finally {
      setJoinLoading(false);
    }
  }

  /* ------------------------------------------------------------------------
     Quick Match (Real-Time Matchmaking Queue)
     ------------------------------------------------------------------------ */
  function buildMyQueueEntry() {
    return {
      uid: state.uid,
      name: getPlayerNameOrFallback(),
      avatar: state.profile.avatar,
      bestOf: state.preferredBestOf,
      online: true,
      createdAt: firebase.database.ServerValue.TIMESTAMP,
      updatedAt: firebase.database.ServerValue.TIMESTAMP
    };
  }

  async function startQuickMatch() {
    if (!ensureReadyForOnlineAction()) return;

    const bestOf = state.preferredBestOf;
    await cleanupMatchmaking(false);

    state.searching = true;
    state.claimingMatch = false;
    state.lastQueueSnapshot = {};
    state.queueStartedAt = Date.now();

    el.matchmakingFormat.textContent = `Best of ${bestOf}`;
    el.matchmakingTimer.textContent = "0:00";
    el.matchmakingStatus.textContent = "Joining live matchmaking queue…";
    showScreen("matchmaking");

    clearInterval(state.queueElapsedTimer);
    state.queueElapsedTimer = setInterval(() => {
      el.matchmakingTimer.textContent = formatElapsed(Date.now() - state.queueStartedAt);
    }, 1000);

    try {
      state.queueRef = state.db.ref(`matchmakingQueue/${state.uid}`);
      state.queueAllRef = state.db.ref("matchmakingQueue");

      // 1. Write full queue entry first & arm onDisconnect cleanup
      await state.queueRef.set(buildMyQueueEntry());
      registerQueuePresence();

      el.matchmakingStatus.textContent = "Waiting for another player to click Play Online…";

      // 2. Listen to OUR OWN entry for an incoming match claim from an opponent
      state.queueListener = (snap) => {
        const val = snap.val();
        if (!val || !state.searching || state.claimingMatch) return;
        if (val.matchedRoomCode && isValidRoomCode(val.matchedRoomCode)) {
          state.claimingMatch = true;
          const roomCode = val.matchedRoomCode;
          el.matchmakingStatus.textContent = "Match found! Connecting to arena…";
          cleanupMatchmaking(true).then(() => {
            showToast("Opponent found! Joining match…", "success");
            joinRoom(roomCode, { autoReady: true, fromQuickMatch: true });
          });
        }
      };
      state.queueRef.on("value", state.queueListener);

      // 3. Listen LIVE to the entire queue so simultaneous searches pair instantly
      //    (also keeps local cache warm so RTDB transactions never abort on null!)
      state.queueAllListener = (snap) => {
        state.lastQueueSnapshot = snap.val() || {};
        attemptMatchFromQueue(false);
      };
      state.queueAllRef.on("value", state.queueAllListener);

      // 4. Periodic retry fallback (handles leader lag + refreshes heartbeat safely)
      clearInterval(state.queueHeartbeatTimer);
      state.queueHeartbeatTimer = setInterval(() => {
        if (!state.searching || !state.isConnected || !state.queueRef || state.claimingMatch) return;
        state.queueRef.transaction((current) => {
          if (!current || current.uid !== state.uid || current.matchedRoomCode) {
            return; // Never resurrect a zombie partial node
          }
          return {
            ...current,
            online: true,
            updatedAt: firebase.database.ServerValue.TIMESTAMP
          };
        }).then(() => {
          attemptMatchFromQueue(true);
        }).catch(() => {});
      }, QUEUE_HEARTBEAT_MS);

      // 5. Quick fallback check after 2.5s in case the peer with smaller UID stalled
      clearTimeout(state.queueRetryTimer);
      state.queueRetryTimer = setTimeout(() => {
        if (state.searching && !state.claimingMatch) {
          attemptMatchFromQueue(true);
        }
      }, 2500);
    } catch (err) {
      console.error("[SPS] Matchmaking error:", err);
      await cleanupMatchmaking(true);
      showScreen("landing");
      showLandingError("Matchmaking failed. Please check your connection or try a private room.");
    }
  }

  function registerQueuePresence() {
    if (!state.queueRef) return;
    try {
      state.queueRef.onDisconnect().remove();
    } catch {
      // Ignore
    }
  }

  async function rehydrateQueueEntry() {
    if (!state.searching || !state.queueRef || state.claimingMatch) return;
    try {
      const snap = await state.queueRef.once("value");
      const val = snap.val();
      if (!val || !val.uid) {
        await state.queueRef.set(buildMyQueueEntry());
      } else if (val.matchedRoomCode && isValidRoomCode(val.matchedRoomCode)) {
        return; // Let queueListener handle join
      }
      registerQueuePresence();
    } catch {
      // Ignore transient reconnect error
    }
  }

  async function attemptMatchFromQueue(allowFallbackClaim) {
    if (!state.searching || state.claimingMatch || !state.isConnected) return;

    const entries = state.lastQueueSnapshot || {};
    const now = serverNow();

    const candidates = Object.values(entries)
      .filter((e) => {
        if (!e || typeof e !== "object") return false;
        if (typeof e.uid !== "string" || !e.uid || e.uid === state.uid) return false;
        if (typeof e.name !== "string" || !e.name) return false; // Ignore zombie entries
        if (e.matchedRoomCode) return false;
        if (!e.online) return false;
        if (typeof e.updatedAt !== "number" || now - e.updatedAt > QUEUE_STALE_MS) return false;
        return true;
      })
      .sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));

    if (!candidates.length) {
      el.matchmakingStatus.textContent = "Waiting for another player to click Play Online…";
      return;
    }

    // Deterministic leader election prevents two players clicking simultaneously from
    // creating duplicate rooms: smaller UID claims immediately, larger UID waits 2.5s.
    const leaderCandidates = candidates.filter((opp) => {
      if (state.uid < opp.uid) return true;
      return allowFallbackClaim || (opp.createdAt && now - opp.createdAt > 2500);
    });

    if (!leaderCandidates.length) {
      el.matchmakingStatus.textContent = `Opponent found (${candidates[0].name})! Connecting…`;
      clearTimeout(state.queueRetryTimer);
      state.queueRetryTimer = setTimeout(() => {
        if (state.searching && !state.claimingMatch) {
          attemptMatchFromQueue(true);
        }
      }, 2600);
      return;
    }

    state.claimingMatch = true;
    try {
      for (const opp of leaderCandidates) {
        if (!state.searching) return;
        const matched = await tryClaimQueueOpponent(opp, state.preferredBestOf);
        if (matched) return;
      }
    } finally {
      if (state.searching) {
        state.claimingMatch = false;
      }
    }
  }

  async function tryClaimQueueOpponent(opp, myBestOf) {
    el.matchmakingStatus.textContent = `Pairing with ${opp.name || "opponent"}…`;
    const roomBestOf = [3, 5, 7].includes(Number(opp.bestOf)) ? Number(opp.bestOf) : myBestOf;

    // Create the reserved room first so it exists the instant opponent receives the code
    const code = await createRoom({
      isQuickMatch: true,
      expectedOpponent: opp.uid,
      bestOfOverride: roomBestOf
    });
    if (!code) return false;

    const oppRef = state.db.ref(`matchmakingQueue/${opp.uid}`);
    let tx;
    try {
      tx = await oppRef.transaction((current) => {
        if (!current || current.matchedRoomCode || current.uid !== opp.uid || !current.online) {
          return; // Already matched or left
        }
        return {
          ...current,
          matchedRoomCode: code,
          matchedBy: state.uid
        };
      }, undefined, false);
    } catch (err) {
      console.warn("[SPS] Queue claim tx failed:", err?.message || err);
      state.db.ref(`rooms/${code}/meta/status`).set("abandoned").catch(() => {});
      return false;
    }

    if (tx.committed) {
      await cleanupMatchmaking(true);
      SoundEngine.joined();
      showToast("Match found! Waiting for opponent to connect…", "success");
      enterRoom(code, "p1");
      return true;
    }

    // Pairing lost race — mark unused room abandoned and keep looking
    state.db.ref(`rooms/${code}/meta/status`).set("abandoned").catch(() => {});
    return false;
  }

  async function cleanupMatchmaking(removeNode = false) {
    state.searching = false;
    clearInterval(state.queueElapsedTimer);
    state.queueElapsedTimer = null;
    clearInterval(state.queueHeartbeatTimer);
    state.queueHeartbeatTimer = null;
    clearTimeout(state.queueRetryTimer);
    state.queueRetryTimer = null;

    if (state.queueAllRef && state.queueAllListener) {
      state.queueAllRef.off("value", state.queueAllListener);
      state.queueAllListener = null;
    }
    state.queueAllRef = null;
    state.lastQueueSnapshot = {};

    if (state.queueRef && state.queueListener) {
      state.queueRef.off("value", state.queueListener);
      state.queueListener = null;
    }
    if (state.queueRef && removeNode) {
      try {
        state.queueRef.onDisconnect().cancel();
      } catch {
        // Ignore
      }
      try {
        await state.queueRef.remove();
      } catch {
        // Ignore
      }
    }
    state.queueRef = null;
  }

  /* ------------------------------------------------------------------------
     Enter Room & Real-Time Subscriptions
     ------------------------------------------------------------------------ */
  function enterRoom(code, mySlot) {
    detachRoomListeners();
    cancelDisconnectRefs();
    clearGameplayTimers();

    state.leavingExplicitly = false;
    state.roomCode = code;
    state.mySlot = mySlot;
    state.roomRef = state.db.ref(`rooms/${code}`);
    state.roomMeta = null;
    state.roomSlots = null;
    state.roomPlayers = {};
    state.roomState = null;
    state.roomHistory = {};
    state.roomCommitted = {};
    state.roomNextReady = {};
    state.roomRematchVotes = {};
    state.mySubmittedMove = null;
    state.mySubmittedRoundKey = null;
    state.resolvingRoundKey = null;
    state.revealedRoundKey = null;
    state.animatingRevealKey = null;
    state.lastPlayedRoundSoundKey = null;
    state.lastPlayedMatchSoundKey = null;

    setActiveRoomHint(code);
    registerRoomPresence();
    subscribeRoom();
  }

  function registerRoomPresence() {
    if (!state.roomRef || !state.uid) return;
    const myPlayerRef = state.roomRef.child(`players/${state.uid}`);
    const now = firebase.database.ServerValue.TIMESTAMP;

    // Register onDisconnect FIRST so brief drops always flip status cleanly
    const disc = myPlayerRef.onDisconnect();
    registerDisconnectRef(disc);
    disc.update({
      online: false,
      status: "disconnected",
      lastSeen: now
    }).catch(() => {});

    myPlayerRef.update({
      online: true,
      status: "online",
      left: false,
      lastSeen: now
    }).catch(() => {});
  }

  function subscribeRoom() {
    const r = state.roomRef;

    attachRoomListener(r.child("meta"), "value", (snap) => {
      state.roomMeta = snap.val();
      manageQuickMatchJoinTimeout();
      checkAutoStartFromLobby();
      renderCurrentRoomView();
    });

    attachRoomListener(r.child("slots"), "value", (snap) => {
      state.roomSlots = snap.val();
      manageQuickMatchJoinTimeout();
      checkAutoStartFromLobby();
      renderCurrentRoomView();
    });

    attachRoomListener(r.child("players"), "value", (snap) => {
      state.roomPlayers = snap.val() || {};
      checkAutoStartFromLobby();
      renderCurrentRoomView();
    });

    attachRoomListener(r.child("state"), "value", (snap) => {
      const prevRoundKey = getCurrentRoundKey();
      state.roomState = snap.val();
      const nextRoundKey = getCurrentRoundKey();

      if (prevRoundKey !== nextRoundKey) {
        state.mySubmittedMove = null;
        state.mySubmittedRoundKey = null;
        state.animatingRevealKey = null;
        state.revealedRoundKey = null;
        stopAutoNextCountdown();
      }

      syncDynamicRoundListeners();
      checkAutoStartFromLobby();
      renderCurrentRoomView();
    });

    attachRoomListener(r.child("history"), "value", (snap) => {
      state.roomHistory = snap.val() || {};
      handleHistoryUpdate();
      renderCurrentRoomView();
    });
  }

  function getCurrentMatchNumber() {
    return Number(state.roomState?.matchNumber) || 1;
  }

  function getCurrentRoundNumber() {
    return Number(state.roomState?.currentRound) || 1;
  }

  function getCurrentRoundKey() {
    if (!state.roomState) return null;
    return `${getCurrentMatchNumber()}_${getCurrentRoundNumber()}`;
  }

  function syncDynamicRoundListeners() {
    if (!state.roomRef || !state.roomState) return;
    const roundKey = getCurrentRoundKey();
    const matchKey = String(getCurrentMatchNumber());

    // Round committed listener (NEVER listens to opponent's move node until both commit)
    if (state.activeRoundListenerKey !== roundKey) {
      removeListenerMatching(`rounds/${state.activeRoundListenerKey}/committed`);
      state.activeRoundListenerKey = roundKey;
      state.roomCommitted = {};

      if (roundKey) {
        attachRoomListener(state.roomRef.child(`rounds/${roundKey}/committed`), "value", (snap) => {
          state.roomCommitted = snap.val() || {};
          maybeRestoreMyOwnMove(roundKey);
          checkBothPlayersCommitted(roundKey);
          renderCurrentRoomView();
        });
      }
    }

    // Next round ready listener
    if (state.activeNextReadyKey !== roundKey) {
      removeListenerMatching(`nextRoundReady/${state.activeNextReadyKey}`);
      state.activeNextReadyKey = roundKey;
      state.roomNextReady = {};

      if (roundKey) {
        attachRoomListener(state.roomRef.child(`nextRoundReady/${roundKey}`), "value", (snap) => {
          state.roomNextReady = snap.val() || {};
          checkBothReadyForNextRound(roundKey);
          renderCurrentRoomView();
        });
      }
    }

    // Rematch votes listener
    if (state.activeRematchMatchKey !== matchKey) {
      removeListenerMatching(`rematchVotes/${state.activeRematchMatchKey}`);
      state.activeRematchMatchKey = matchKey;
      state.roomRematchVotes = {};

      attachRoomListener(state.roomRef.child(`rematchVotes/${matchKey}`), "value", (snap) => {
        state.roomRematchVotes = snap.val() || {};
        checkBothRematchAccepted(Number(matchKey));
        renderCurrentRoomView();
      });
    }
  }

  function removeListenerMatching(fragment) {
    if (!fragment) return;
    const keep = [];
    for (const item of state.roomListeners) {
      if (item.ref.toString().includes(fragment)) {
        item.ref.off(item.event, item.fn);
      } else {
        keep.push(item);
      }
    }
    state.roomListeners = keep;
  }

  async function maybeRestoreMyOwnMove(roundKey) {
    if (!state.roomRef || !state.uid) return;
    if (state.mySubmittedRoundKey === roundKey && state.mySubmittedMove) return;
    if (!state.roomCommitted?.[state.uid]?.locked) return;

    try {
      const snap = await state.roomRef.child(`rounds/${roundKey}/moves/${state.uid}`).once("value");
      const move = snap.val();
      if (move && MOVES[move]) {
        state.mySubmittedMove = move;
        state.mySubmittedRoundKey = roundKey;
        renderArena();
      }
    } catch {
      // Non-fatal
    }
  }

  /* ------------------------------------------------------------------------
     Lobby Controls & Auto-Start
     ------------------------------------------------------------------------ */
  async function toggleLobbyReady() {
    if (!state.roomRef || !state.uid || !state.isConnected) return;
    const me = state.roomPlayers[state.uid];
    if (!me) return;
    SoundEngine.click();
    try {
      await state.roomRef.child(`players/${state.uid}/ready`).set(!me.ready);
    } catch {
      showToast("Failed to update ready state.", "error");
    }
  }

  async function changeLobbyFormat(bestOf) {
    if (!state.roomRef || state.mySlot !== "p1" || !state.isConnected) return;
    const value = Number(bestOf);
    if (![3, 5, 7].includes(value)) return;
    try {
      await state.roomRef.child("meta").update({
        bestOf: value,
        targetWins: Math.ceil(value / 2),
        updatedAt: firebase.database.ServerValue.TIMESTAMP
      });
      showToast(`Format updated to Best of ${value}`, "info", 1800);
    } catch {
      showToast("Could not update match format.", "error");
    }
  }

  function manageQuickMatchJoinTimeout() {
    const waitingForMatchedP2 =
      state.roomMeta?.isQuickMatch === true &&
      state.roomMeta?.status === "waiting" &&
      state.mySlot === "p1" &&
      !state.roomSlots?.p2;

    if (!waitingForMatchedP2) {
      if (state.quickMatchJoinTimer) {
        clearTimeout(state.quickMatchJoinTimer);
        state.quickMatchJoinTimer = null;
      }
      return;
    }

    if (state.quickMatchJoinTimer) return;
    state.quickMatchJoinTimer = setTimeout(async () => {
      state.quickMatchJoinTimer = null;
      if (
        state.roomMeta?.isQuickMatch === true &&
        state.roomMeta?.status === "waiting" &&
        state.mySlot === "p1" &&
        !state.roomSlots?.p2
      ) {
        showToast("Opponent didn't connect in time. Searching again…", "info", 3200);
        await leaveRoom({ silent: true });
        startQuickMatch();
      }
    }, 12000);
  }

  function checkAutoStartFromLobby() {
    if (!state.roomRef || !state.roomState || !state.roomSlots || !state.roomMeta) return;
    if (state.roomState.phase !== "lobby" || state.roomMeta.status === "abandoned") return;

    const p1 = getPlayerBySlot("p1");
    const p2 = getPlayerBySlot("p2");
    if (!p1 || !p2) return;
    if (!p1.online || !p2.online || p1.left || p2.left) return;
    if (!p1.ready || !p2.ready) return;

    // Transaction prevents double-start race (applyLocally=false prevents premature abort)
    state.roomRef.child("state").transaction((current) => {
      if (!current || current.phase !== "lobby") return;
      return {
        ...current,
        matchNumber: current.matchNumber || 1,
        currentRound: 1,
        phase: "selecting",
        matchWinnerSlot: null,
        resultAt: null,
        updatedAt: firebase.database.ServerValue.TIMESTAMP
      };
    }, undefined, false).then((res) => {
      if (res.committed) {
        state.roomRef.child("meta").update({
          status: "playing",
          updatedAt: firebase.database.ServerValue.TIMESTAMP
        }).catch(() => {});
        SoundEngine.joined();
      }
    }).catch(() => {});
  }

  /* ------------------------------------------------------------------------
     Gameplay: Blind Move Submission, Simultaneous Reveal & Resolution
     ------------------------------------------------------------------------ */
  async function submitMove(move) {
    if (!MOVES[move]) return;
    if (!state.roomRef || !state.uid || !state.roomState) return;
    if (!state.isConnected) {
      showToast("Disconnected! Wait to reconnect before submitting a move.", "error");
      return;
    }
    if (state.roomState.phase !== "selecting") return;
    if (state.submittingMove) return;

    const opp = getPlayerBySlot(getOpponentSlot());
    if (opp?.left) {
      showToast("Your opponent left the room.", "error");
      return;
    }

    const roundKey = getCurrentRoundKey();
    if (!roundKey) return;
    if (state.roomCommitted?.[state.uid]?.locked || state.mySubmittedRoundKey === roundKey) {
      return;
    }

    state.submittingMove = true;
    state.mySubmittedMove = move;
    state.mySubmittedRoundKey = roundKey;
    SoundEngine.lock();
    renderArena();

    try {
      // Atomic multi-path write: move + committed flag saved together
      await state.roomRef.child(`rounds/${roundKey}`).update({
        [`moves/${state.uid}`]: move,
        [`committed/${state.uid}`]: {
          locked: true,
          lockedAt: firebase.database.ServerValue.TIMESTAMP
        }
      });

      // Track move usage in player's own stats safely
      state.db.ref(`players/${state.uid}/stats/moves/${move}`).transaction((val) => (Number(val) || 0) + 1).catch(() => {});
    } catch (err) {
      console.error("[SPS] Move submission failed:", err);
      state.mySubmittedMove = null;
      state.mySubmittedRoundKey = null;
      showToast("Failed to lock in your move. Please try again.", "error");
      renderArena();
    } finally {
      state.submittingMove = false;
    }
  }

  async function checkBothPlayersCommitted(roundKey, retryCount = 0) {
    if (!state.roomRef || !state.roomSlots || !state.roomState) return;
    if (roundKey !== getCurrentRoundKey()) return;

    const p1Uid = state.roomSlots.p1;
    const p2Uid = state.roomSlots.p2;
    if (!p1Uid || !p2Uid) return;

    const bothCommitted = Boolean(
      state.roomCommitted?.[p1Uid]?.locked && state.roomCommitted?.[p2Uid]?.locked
    );
    if (!bothCommitted) return;

    const matchNumber = getCurrentMatchNumber();
    const roundNumber = getCurrentRoundNumber();

    // Already resolved in history?
    if (state.roomHistory?.[matchNumber]?.[roundNumber]) return;
    if (state.resolvingRoundKey === roundKey) return;

    state.resolvingRoundKey = roundKey;
    try {
      const [p1Snap, p2Snap] = await Promise.all([
        state.roomRef.child(`rounds/${roundKey}/moves/${p1Uid}`).once("value"),
        state.roomRef.child(`rounds/${roundKey}/moves/${p2Uid}`).once("value")
      ]);
      const p1Move = p1Snap.val();
      const p2Move = p2Snap.val();

      if (!MOVES[p1Move] || !MOVES[p2Move]) {
        state.resolvingRoundKey = null;
        if (retryCount < 3) {
          setTimeout(() => checkBothPlayersCommitted(roundKey, retryCount + 1), 350);
        }
        return;
      }

      const winnerSlot = decideRoundWinner(p1Move, p2Move);

      // Write authoritative round result ONCE via transaction (prevents duplicate score updates)
      const histRef = state.roomRef.child(`history/${matchNumber}/${roundNumber}`);
      const tx = await histRef.transaction((current) => {
        if (current !== null) return; // Already resolved by peer
        return {
          matchNumber,
          round: roundNumber,
          p1Move,
          p2Move,
          winnerSlot,
          resolvedBy: state.uid,
          resolvedAt: firebase.database.ServerValue.TIMESTAMP
        };
      });

      if (tx.committed) {
        await state.roomRef.child("state").update({
          phase: "result",
          resultAt: firebase.database.ServerValue.TIMESTAMP,
          updatedAt: firebase.database.ServerValue.TIMESTAMP
        });
      }
    } catch (err) {
      console.warn("[SPS] Round resolution retry:", err?.message || err);
      if (retryCount < 3) {
        setTimeout(() => {
          state.resolvingRoundKey = null;
          checkBothPlayersCommitted(roundKey, retryCount + 1);
        }, 450);
      }
    } finally {
      if (state.resolvingRoundKey === roundKey) {
        state.resolvingRoundKey = null;
      }
    }
  }

  function handleHistoryUpdate() {
    if (!state.roomState || !state.roomMeta) return;
    const matchNumber = getCurrentMatchNumber();
    const currentRound = getCurrentRoundNumber();
    const roundEntry = state.roomHistory?.[matchNumber]?.[currentRound];
    if (!roundEntry) return;

    const roundKey = `${matchNumber}_${currentRound}`;

    // If we already animated this round (or refreshed after it was resolved), keep it revealed
    if (state.revealedRoundKey === roundKey) {
      maybeScheduleMatchFinish(matchNumber, roundKey);
      return;
    }

    if (state.animatingRevealKey === roundKey) return;

    // Skip shake if this round resolved > 5s ago (e.g. player refreshed after round ended)
    const ageMs = roundEntry.resolvedAt ? Date.now() - roundEntry.resolvedAt : 0;
    const isFreshReveal = ageMs < 5000 && !window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    if (!isFreshReveal) {
      state.revealedRoundKey = roundKey;
      maybePlayRoundOutcomeSound(roundEntry, roundKey);
      maybeScheduleMatchFinish(matchNumber, roundKey, true);
      startAutoNextIfNeeded(matchNumber, currentRound);
      return;
    }

    state.animatingRevealKey = roundKey;
    SoundEngine.tick();
    renderArena();

    clearTimeout(state.revealTimer);
    state.revealTimer = setTimeout(() => {
      state.animatingRevealKey = null;
      state.revealedRoundKey = roundKey;
      maybePlayRoundOutcomeSound(roundEntry, roundKey);
      renderArena();
      maybeScheduleMatchFinish(matchNumber, roundKey);
      startAutoNextIfNeeded(matchNumber, currentRound);
    }, REVEAL_DELAY_MS);
  }

  function maybePlayRoundOutcomeSound(entry, roundKey) {
    if (state.lastPlayedRoundSoundKey === roundKey) return;
    state.lastPlayedRoundSoundKey = roundKey;
    if (entry.winnerSlot === "draw") SoundEngine.roundDraw();
    else if (entry.winnerSlot === state.mySlot) SoundEngine.roundWin();
    else SoundEngine.roundLose();
  }

  function maybeScheduleMatchFinish(matchNumber, roundKey, immediate = false) {
    if (!state.roomMeta || !state.roomRef || !state.roomState) return;
    if (state.roomState.phase === "finished") return;

    const winnerSlot = evaluateMatchOutcome(matchNumber, state.roomMeta.bestOf || 5);
    if (!winnerSlot) return;

    stopAutoNextCountdown();
    clearTimeout(state.finalResultTimer);

    const commitFinish = () => {
      state.roomRef.child("state").transaction((current) => {
        if (!current || current.matchNumber !== matchNumber || current.phase === "finished") return;
        return {
          ...current,
          phase: "finished",
          matchWinnerSlot: winnerSlot,
          updatedAt: firebase.database.ServerValue.TIMESTAMP
        };
      }).then((res) => {
        if (res.committed) {
          state.roomRef.child("meta").update({
            status: "finished",
            updatedAt: firebase.database.ServerValue.TIMESTAMP
          }).catch(() => {});
        }
      }).catch(() => {});
    };

    if (immediate) commitFinish();
    else state.finalResultTimer = setTimeout(commitFinish, FINAL_ROUND_DELAY_MS);
  }

  function startAutoNextIfNeeded(matchNumber, roundNumber) {
    if (!state.roomMeta || !state.roomState) return;
    if (state.roomState.phase === "finished") return;
    if (evaluateMatchOutcome(matchNumber, state.roomMeta.bestOf || 5)) return;

    const opp = getPlayerBySlot(getOpponentSlot());
    if (!opp || !opp.online || opp.left) {
      stopAutoNextCountdown();
      return;
    }

    if (state.autoNextTimer) return;
    state.autoNextRemaining = NEXT_ROUND_COUNTDOWN_SEC;
    updateNextRoundCountdownText();

    state.autoNextTimer = setInterval(() => {
      const currentOpp = getPlayerBySlot(getOpponentSlot());
      if (!currentOpp || !currentOpp.online || currentOpp.left || !state.isConnected) {
        updateNextRoundCountdownText("Paused while reconnecting…");
        return;
      }
      state.autoNextRemaining--;
      if (state.autoNextRemaining <= 0) {
        stopAutoNextCountdown();
        advanceToNextRound(matchNumber, roundNumber);
      } else {
        updateNextRoundCountdownText();
      }
    }, 1000);
  }

  function stopAutoNextCountdown() {
    if (state.autoNextTimer) clearInterval(state.autoNextTimer);
    state.autoNextTimer = null;
    state.autoNextRemaining = 0;
  }

  function updateNextRoundCountdownText(custom = null) {
    if (custom) {
      el.nextRoundNote.textContent = custom;
      return;
    }
    const oppUid = state.roomSlots?.[getOpponentSlot()];
    const iReady = Boolean(state.roomNextReady?.[state.uid]);
    const oppReady = Boolean(oppUid && state.roomNextReady?.[oppUid]);
    if (oppReady && !iReady) {
      el.nextRoundNote.textContent = "Opponent is ready! Auto-starting in " + state.autoNextRemaining + "s";
    } else if (iReady && !oppReady) {
      el.nextRoundNote.textContent = "Waiting for opponent… (" + state.autoNextRemaining + "s)";
    } else if (state.autoNextRemaining > 0) {
      el.nextRoundNote.textContent = `Next round starts automatically in ${state.autoNextRemaining}s`;
    } else {
      el.nextRoundNote.textContent = "";
    }
  }

  async function markReadyForNextRound() {
    if (!state.roomRef || !state.uid || !state.roomState || !state.isConnected) return;
    const roundKey = getCurrentRoundKey();
    if (!roundKey) return;
    SoundEngine.click();
    try {
      await state.roomRef.child(`nextRoundReady/${roundKey}/${state.uid}`).set(true);
    } catch {
      showToast("Failed to signal ready.", "error");
    }
  }

  function checkBothReadyForNextRound(roundKey) {
    if (!state.roomSlots || !state.roomState) return;
    if (roundKey !== getCurrentRoundKey()) return;
    if (state.roomState.phase !== "result") return;

    const p1Uid = state.roomSlots.p1;
    const p2Uid = state.roomSlots.p2;
    if (!p1Uid || !p2Uid) return;

    if (state.roomNextReady?.[p1Uid] && state.roomNextReady?.[p2Uid]) {
      stopAutoNextCountdown();
      advanceToNextRound(getCurrentMatchNumber(), getCurrentRoundNumber());
    }
  }

  function advanceToNextRound(expectedMatchNumber, expectedRoundNumber) {
    if (!state.roomRef || !state.roomMeta) return;
    if (evaluateMatchOutcome(expectedMatchNumber, state.roomMeta.bestOf || 5)) return;

    state.roomRef.child("state").transaction((current) => {
      if (!current) return;
      if (current.matchNumber !== expectedMatchNumber) return;
      if (current.currentRound !== expectedRoundNumber) return;
      if (current.phase !== "result") return;
      return {
        ...current,
        currentRound: expectedRoundNumber + 1,
        phase: "selecting",
        resultAt: null,
        updatedAt: firebase.database.ServerValue.TIMESTAMP
      };
    }).catch(() => {});
  }

  /* ------------------------------------------------------------------------
     Rematch Flow (Both Players Must Agree)
     ------------------------------------------------------------------------ */
  async function requestRematch() {
    if (!state.roomRef || !state.uid || !state.roomState) return;
    if (!state.isConnected) {
      showToast("Reconnect to request a rematch.", "error");
      return;
    }
    const opp = getPlayerBySlot(getOpponentSlot());
    if (!opp || opp.left) {
      showToast("Your opponent has left the room.", "error");
      return;
    }
    const matchNumber = getCurrentMatchNumber();
    SoundEngine.click();
    try {
      await state.roomRef.child(`rematchVotes/${matchNumber}/${state.uid}`).set(true);
    } catch {
      showToast("Could not send rematch request.", "error");
    }
  }

  function checkBothRematchAccepted(matchNumber) {
    if (!state.roomRef || !state.roomSlots || !state.roomState) return;
    if (state.roomState.phase !== "finished") return;
    if (getCurrentMatchNumber() !== matchNumber) return;

    const p1Uid = state.roomSlots.p1;
    const p2Uid = state.roomSlots.p2;
    if (!p1Uid || !p2Uid) return;

    if (state.roomRematchVotes?.[p1Uid] && state.roomRematchVotes?.[p2Uid]) {
      state.roomRef.child("state").transaction((current) => {
        if (!current || current.matchNumber !== matchNumber || current.phase !== "finished") return;
        return {
          matchNumber: matchNumber + 1,
          currentRound: 1,
          phase: "selecting",
          matchWinnerSlot: null,
          resultAt: null,
          updatedAt: firebase.database.ServerValue.TIMESTAMP
        };
      }).then((res) => {
        if (res.committed) {
          state.roomRef.child("meta").update({
            status: "playing",
            updatedAt: firebase.database.ServerValue.TIMESTAMP
          }).catch(() => {});
          showToast("Rematch started! Good luck!", "success");
          SoundEngine.joined();
        }
      }).catch(() => {});
    }
  }

  /* ------------------------------------------------------------------------
     Record Career Stats (Exactly Once Per Match)
     ------------------------------------------------------------------------ */
  async function recordMatchStatsOnce(matchNumber, winnerSlot) {
    if (!state.uid || !state.roomCode || !state.db) return;
    const matchKey = `${state.roomCode}_${matchNumber}`;
    if (state.recordedLocalMatchKeys.has(matchKey)) return;
    state.recordedLocalMatchKeys.add(matchKey);

    try {
      const markerRef = state.db.ref(`players/${state.uid}/recordedMatches/${matchKey}`);
      const markerTx = await markerRef.transaction((current) => {
        if (current) return; // Already recorded
        return true;
      });
      if (!markerTx.committed) return;

      const scores = computeMatchScores(matchNumber);
      const myWins = state.mySlot === "p1" ? scores.p1 : scores.p2;
      const oppWins = state.mySlot === "p1" ? scores.p2 : scores.p1;

      await state.db.ref(`players/${state.uid}/stats`).transaction((raw) => {
        const s = normalizeStats(raw);
        s.matchesPlayed += 1;
        s.roundsWon += myWins;
        s.roundsLost += oppWins;
        if (winnerSlot === "draw") {
          s.draws += 1;
        } else if (winnerSlot === state.mySlot) {
          s.wins += 1;
          s.currentStreak += 1;
          if (s.currentStreak > s.bestStreak) s.bestStreak = s.currentStreak;
        } else {
          s.losses += 1;
          s.currentStreak = 0;
        }
        return s;
      });
    } catch (err) {
      console.warn("[SPS] Stats recording skipped:", err?.message || err);
    }
  }

  /* ------------------------------------------------------------------------
     Leave Room & Full Cleanup
     ------------------------------------------------------------------------ */
  async function leaveRoom({ silent = false } = {}) {
    state.leavingExplicitly = true;
    clearGameplayTimers();
    stopConfetti();
    cancelDisconnectRefs();

    const refToClose = state.roomRef;
    const uid = state.uid;
    const code = state.roomCode;
    const currentStatus = state.roomMeta?.status;

    detachRoomListeners();
    setActiveRoomHint(null);

    state.roomCode = null;
    state.roomRef = null;
    state.mySlot = null;
    state.roomMeta = null;
    state.roomSlots = null;
    state.roomPlayers = {};
    state.roomState = null;
    state.roomHistory = {};
    state.roomCommitted = {};
    state.roomNextReady = {};
    state.roomRematchVotes = {};
    state.mySubmittedMove = null;
    state.mySubmittedRoundKey = null;

    if (refToClose && uid) {
      try {
        await refToClose.child(`players/${uid}`).update({
          online: false,
          status: "left",
          left: true,
          lastSeen: firebase.database.ServerValue.TIMESTAMP
        });
        if (currentStatus !== "finished") {
          await refToClose.child("meta").update({
            status: "abandoned",
            updatedAt: firebase.database.ServerValue.TIMESTAMP
          });
        }
      } catch {
        // Ignore if offline while leaving
      }
    }

    if (code && !silent) {
      showToast(`Left room ${code}`, "info", 2200);
    }
    if (!silent) showScreen("landing");
  }

  /* ------------------------------------------------------------------------
     Rendering: Master Dispatcher
     ------------------------------------------------------------------------ */
  function renderCurrentRoomView() {
    if (!state.roomCode || !state.roomState || !state.roomMeta) return;

    const phase = state.roomState.phase;
    if (phase === "lobby") {
      showScreen("lobby");
      renderLobby();
    } else if (phase === "finished") {
      showScreen("result");
      renderMatchResult();
    } else {
      showScreen("arena");
      renderArena();
    }
  }

  function renderLobby() {
    const code = state.roomCode || "------";
    const bestOf = state.roomMeta?.bestOf || 5;
    const p1 = getPlayerBySlot("p1");
    const p2 = getPlayerBySlot("p2");
    const me = state.roomPlayers[state.uid];
    const abandoned = state.roomMeta?.status === "abandoned";
    const isQM = state.roomMeta?.isQuickMatch === true;

    el.lobbyEyebrow.textContent = isQM ? "Quick Match" : "Private Match Lobby";
    el.lobbyHeading.textContent = isQM ? "Connecting Players…" : "Waiting for Players";
    el.roomCodeCard.hidden = isQM;
    el.lobbyRoomCode.textContent = code;
    el.lobbyFormatSelect.value = String(bestOf);
    el.lobbyFormatSelect.disabled = state.mySlot !== "p1";

    // Player 1
    el.lobbyAvatarP1.textContent = p1?.avatar || "⚡";
    el.lobbyNameP1.textContent = p1 ? (p1.uid === state.uid ? `${p1.name} (You)` : p1.name) : "Waiting…";
    formatConnBadge(el.lobbyConnP1, el.lobbyConnP1.querySelector("span:last-child"), p1);
    el.lobbyReadyP1.dataset.ready = p1?.ready ? "true" : "false";
    el.lobbyReadyP1.textContent = p1?.ready ? "✓ Ready" : "Not Ready";

    // Player 2
    if (p2) {
      el.lobbyAvatarP2.classList.remove("waiting-pulse");
      el.lobbyAvatarP2.textContent = p2.avatar || "🔥";
      el.lobbyNameP2.textContent = p2.uid === state.uid ? `${p2.name} (You)` : p2.name;
      formatConnBadge(el.lobbyConnP2, el.lobbyConnP2.querySelector("span:last-child"), p2);
      el.lobbyReadyP2.dataset.ready = p2.ready ? "true" : "false";
      el.lobbyReadyP2.textContent = p2.ready ? "✓ Ready" : "Not Ready";
    } else {
      el.lobbyAvatarP2.classList.add("waiting-pulse");
      el.lobbyAvatarP2.textContent = "?";
      el.lobbyNameP2.textContent = "Waiting for opponent…";
      formatConnBadge(el.lobbyConnP2, el.lobbyConnP2.querySelector("span:last-child"), null);
      el.lobbyReadyP2.dataset.ready = "false";
      el.lobbyReadyP2.textContent = "Waiting…";
    }

    // Status message & ready button
    if (abandoned) {
      el.lobbyStatusMsg.textContent = "Your opponent left the lobby. Return home to start a new room.";
      el.lobbyReadyBtn.disabled = true;
      el.lobbyReadyBtn.textContent = "Room Closed";
    } else if (!p2) {
      el.lobbyStatusMsg.textContent = state.roomMeta?.isQuickMatch
        ? "Waiting for your matched opponent to finish joining…"
        : `Share code ${code} with your friend to join this room.`;
      el.lobbyReadyBtn.disabled = true;
      el.lobbyReadyBtn.textContent = "Waiting for Player 2…";
    } else if (!p1?.online || !p2?.online) {
      el.lobbyStatusMsg.textContent = "Waiting for both players to be online…";
      el.lobbyReadyBtn.disabled = true;
      el.lobbyReadyBtn.textContent = "Waiting for Connection…";
    } else {
      const iReady = Boolean(me?.ready);
      el.lobbyReadyBtn.disabled = !state.isConnected;
      el.lobbyReadyBtn.textContent = iReady ? "Cancel Ready" : "I’m Ready!";
      el.lobbyStatusMsg.textContent = iReady
        ? "You’re locked in! Starting as soon as your opponent is ready…"
        : "Both players connected! Click “I’m Ready!” to begin.";
    }
  }

  function renderArena() {
    const matchNumber = getCurrentMatchNumber();
    const roundNumber = getCurrentRoundNumber();
    const roundKey = `${matchNumber}_${roundNumber}`;
    const bestOf = state.roomMeta?.bestOf || 5;
    const targetWins = Math.ceil(bestOf / 2);

    const selfObj = state.roomPlayers[state.uid] || { name: getPlayerNameOrFallback(), avatar: state.profile.avatar, online: state.isConnected, status: state.isConnected ? "online" : "reconnecting" };
    const oppObj = getPlayerBySlot(getOpponentSlot());
    const oppUid = state.roomSlots?.[getOpponentSlot()];

    const scores = computeMatchScores(matchNumber);
    const myScore = state.mySlot === "p1" ? scores.p1 : scores.p2;
    const oppScore = state.mySlot === "p1" ? scores.p2 : scores.p1;

    // HUD
    el.arenaRoomCode.textContent = state.roomCode;
    el.arenaFormatLabel.textContent = `Best of ${bestOf}`;
    el.arenaRoundBadge.textContent = `Round ${roundNumber} of ${bestOf}`;
    el.targetWinsText.textContent = String(targetWins);

    // Self & Opponent panels
    el.selfAvatar.textContent = selfObj.avatar || "⚡";
    el.selfName.textContent = selfObj.name || "You";
    formatConnBadge(el.selfConnBadge, el.selfConnLabel, {
      ...selfObj,
      online: state.isConnected,
      status: state.isConnected ? "online" : "reconnecting"
    });
    el.selfScore.textContent = String(myScore);
    renderWinPips(el.selfWinPips, myScore, targetWins);

    el.oppAvatar.textContent = oppObj?.avatar || "🔥";
    el.oppName.textContent = oppObj?.name || "Opponent";
    formatConnBadge(el.oppConnBadge, el.oppConnLabel, oppObj);
    el.oppScore.textContent = String(oppScore);
    renderWinPips(el.oppWinPips, oppScore, targetWins);

    // Alert Banner (disconnect / left)
    if (oppObj?.left || state.roomMeta?.status === "abandoned") {
      el.arenaAlertBanner.hidden = false;
      el.arenaAlertText.textContent = `${oppObj?.name || "Your opponent"} left the match.`;
      el.arenaAlertAction.hidden = false;
      el.arenaAlertAction.textContent = "Return Home";
    } else if (oppObj && !oppObj.online) {
      el.arenaAlertBanner.hidden = false;
      el.arenaAlertText.textContent = `${oppObj.name || "Opponent"} disconnected. Waiting for them to reconnect…`;
      el.arenaAlertAction.hidden = true;
    } else if (!state.isConnected) {
      el.arenaAlertBanner.hidden = false;
      el.arenaAlertText.textContent = "You are offline — reconnecting to Firebase… Moves are paused.";
      el.arenaAlertAction.hidden = true;
    } else {
      el.arenaAlertBanner.hidden = true;
    }

    // Round state visualization
    const roundEntry = state.roomHistory?.[matchNumber]?.[roundNumber];
    const iCommitted = Boolean(state.roomCommitted?.[state.uid]?.locked || state.mySubmittedRoundKey === roundKey);
    const oppCommitted = Boolean(oppUid && state.roomCommitted?.[oppUid]?.locked);

    // Reset fighter modifier classes
    el.selfFighter.classList.remove("is-locked", "is-winner", "is-loser", "is-draw", "reveal-pop");
    el.oppFighter.classList.remove("is-locked", "is-winner", "is-loser", "is-draw", "reveal-pop");

    if (roundEntry && state.animatingRevealKey === roundKey) {
      // Dramatic Clash Animation before showing moves
      el.battleStage.dataset.phase = "revealing";
      el.stageStatus.textContent = "3… 2… 1… REVEAL!";
      el.selfPickEmoji.textContent = "✊";
      el.selfPickLabel.textContent = "Locked!";
      el.oppPickEmoji.textContent = "✊";
      el.oppPickLabel.textContent = "Locked!";
      el.clashText.textContent = "⚡";
      el.resultBar.hidden = true;
    } else if (roundEntry && state.revealedRoundKey === roundKey) {
      // Revealed Result
      el.battleStage.dataset.phase = "result";
      const myMove = state.mySlot === "p1" ? roundEntry.p1Move : roundEntry.p2Move;
      const oppMove = state.mySlot === "p1" ? roundEntry.p2Move : roundEntry.p1Move;
      const outcome = roundEntry.winnerSlot === "draw" ? "draw" : roundEntry.winnerSlot === state.mySlot ? "win" : "lose";

      el.selfPickEmoji.textContent = MOVES[myMove].emoji;
      el.selfPickLabel.textContent = MOVES[myMove].label;
      el.oppPickEmoji.textContent = MOVES[oppMove].emoji;
      el.oppPickLabel.textContent = MOVES[oppMove].label;
      el.selfFighter.classList.add("reveal-pop");
      el.oppFighter.classList.add("reveal-pop");

      if (outcome === "win") {
        el.selfFighter.classList.add("is-winner");
        el.oppFighter.classList.add("is-loser");
        el.clashText.textContent = "WIN";
        el.stageStatus.textContent = "Round Complete!";
        el.resultHeadline.textContent = "You won the round!";
      } else if (outcome === "lose") {
        el.selfFighter.classList.add("is-loser");
        el.oppFighter.classList.add("is-winner");
        el.clashText.textContent = "LOSE";
        el.stageStatus.textContent = "Round Complete!";
        el.resultHeadline.textContent = `${oppObj?.name || "Opponent"} won this round`;
      } else {
        el.selfFighter.classList.add("is-draw");
        el.oppFighter.classList.add("is-draw");
        el.clashText.textContent = "DRAW";
        el.stageStatus.textContent = "Stalemate!";
        el.resultHeadline.textContent = "It’s a draw!";
      }

      el.resultHeadline.dataset.outcome = outcome;
      el.resultReason.textContent = getRoundReason(roundEntry.p1Move, roundEntry.p2Move);

      const matchOver = Boolean(evaluateMatchOutcome(matchNumber, bestOf));
      el.resultBar.hidden = false;
      if (matchOver) {
        el.nextRoundBtn.hidden = true;
        el.nextRoundNote.textContent = "Finalizing match results…";
      } else {
        el.nextRoundBtn.hidden = false;
        const iReadyNext = Boolean(state.roomNextReady?.[state.uid]);
        el.nextRoundBtn.disabled = iReadyNext || !state.isConnected || Boolean(oppObj?.left);
        el.nextRoundBtn.textContent = iReadyNext ? "✓ Waiting for opponent…" : "Next Round →";
        updateNextRoundCountdownText();
      }
    } else {
      // Selecting / Waiting phase
      el.resultBar.hidden = true;
      el.clashText.textContent = "VS";

      if (iCommitted && !oppCommitted) {
        el.battleStage.dataset.phase = "waiting-opp";
        el.stageStatus.textContent = "Waiting for opponent…";
      } else if (!iCommitted && oppCommitted) {
        el.battleStage.dataset.phase = "selecting";
        el.stageStatus.textContent = `${oppObj?.name || "Opponent"} locked in! Your turn!`;
      } else {
        el.battleStage.dataset.phase = "selecting";
        el.stageStatus.textContent = "Make your move!";
      }

      if (iCommitted) {
        el.selfFighter.classList.add("is-locked");
        el.selfPickEmoji.textContent = state.mySubmittedMove ? MOVES[state.mySubmittedMove].emoji : "🔒";
        el.selfPickLabel.textContent = state.mySubmittedMove ? `${MOVES[state.mySubmittedMove].label} (Locked)` : "Locked in!";
      } else {
        el.selfPickEmoji.textContent = "?";
        el.selfPickLabel.textContent = "Choosing…";
      }

      if (oppCommitted) {
        el.oppFighter.classList.add("is-locked");
        el.oppPickEmoji.textContent = "🔒";
        el.oppPickLabel.textContent = "Locked in!";
      } else {
        el.oppPickEmoji.textContent = "?";
        el.oppPickLabel.textContent = oppObj?.online ? "Choosing…" : "Offline";
      }
    }

    updateArenaControlsInteractivity();
    renderHistoryStrip(el.historyList, scores.rounds, el.historyCount);
  }

  function updateArenaControlsInteractivity() {
    const roundKey = getCurrentRoundKey();
    const matchNumber = getCurrentMatchNumber();
    const roundNumber = getCurrentRoundNumber();
    const roundEntry = state.roomHistory?.[matchNumber]?.[roundNumber];
    const iCommitted = Boolean(state.roomCommitted?.[state.uid]?.locked || state.mySubmittedRoundKey === roundKey);
    const oppObj = getPlayerBySlot(getOpponentSlot());
    const canPick =
      state.roomState?.phase === "selecting" &&
      !roundEntry &&
      !iCommitted &&
      !state.submittingMove &&
      state.isConnected &&
      !oppObj?.left &&
      state.roomMeta?.status !== "abandoned";

    const btns = [
      { node: el.btnStone, move: "stone" },
      { node: el.btnPaper, move: "paper" },
      { node: el.btnScissors, move: "scissors" }
    ];

    for (const { node, move } of btns) {
      node.disabled = !canPick;
      const isMine = iCommitted && state.mySubmittedMove === move;
      node.classList.toggle("is-selected", isMine);
      node.classList.toggle("is-locked-out", iCommitted && !isMine);
    }

    if (roundEntry) {
      el.choicesHint.textContent = "Round locked. See the revealed picks above.";
    } else if (!state.isConnected) {
      el.choicesHint.textContent = "Reconnecting… choice buttons are paused while offline.";
    } else if (iCommitted) {
      el.choicesHint.textContent = "Choice locked! Hidden until your opponent submits.";
    } else {
      el.choicesHint.textContent = "Select your weapon — your opponent cannot see it until you both lock in.";
    }
  }

  function renderWinPips(container, filledCount, total) {
    container.innerHTML = "";
    for (let i = 0; i < total; i++) {
      const pip = document.createElement("span");
      pip.className = i < filledCount ? "win-pip filled" : "win-pip";
      container.appendChild(pip);
    }
  }

  function renderHistoryStrip(container, rounds, countEl = null) {
    container.innerHTML = "";
    if (countEl) {
      countEl.textContent = `${rounds.length} ${rounds.length === 1 ? "round" : "rounds"} played`;
    }
    if (!rounds.length) {
      const empty = document.createElement("p");
      empty.className = "history-empty";
      empty.textContent = "No rounds completed yet.";
      container.appendChild(empty);
      return;
    }

    for (const r of rounds) {
      const myMove = state.mySlot === "p1" ? r.p1Move : r.p2Move;
      const oppMove = state.mySlot === "p1" ? r.p2Move : r.p1Move;
      const outcome = r.winnerSlot === "draw" ? "draw" : r.winnerSlot === state.mySlot ? "win" : "lose";
      const chip = document.createElement("span");
      chip.className = "history-chip";
      chip.dataset.outcome = outcome;

      const label = document.createElement("span");
      label.className = "h-round";
      label.textContent = `R${r.round}`;

      const moves = document.createElement("span");
      moves.textContent = `${MOVES[myMove].emoji} vs ${MOVES[oppMove].emoji}`;

      const tag = document.createElement("strong");
      tag.textContent = outcome === "win" ? "W" : outcome === "lose" ? "L" : "D";

      chip.append(label, moves, tag);
      container.appendChild(chip);
    }
  }

  function renderMatchResult() {
    const matchNumber = getCurrentMatchNumber();
    const bestOf = state.roomMeta?.bestOf || 5;
    const winnerSlot = state.roomState?.matchWinnerSlot || evaluateMatchOutcome(matchNumber, bestOf) || "draw";
    const scores = computeMatchScores(matchNumber);

    const myScore = state.mySlot === "p1" ? scores.p1 : scores.p2;
    const oppScore = state.mySlot === "p1" ? scores.p2 : scores.p1;
    const selfObj = state.roomPlayers[state.uid] || { name: getPlayerNameOrFallback(), avatar: state.profile.avatar };
    const oppObj = getPlayerBySlot(getOpponentSlot());
    const oppUid = state.roomSlots?.[getOpponentSlot()];

    const outcome = winnerSlot === "draw" ? "draw" : winnerSlot === state.mySlot ? "win" : "lose";
    el.matchResultCard.dataset.outcome = outcome;
    el.matchResultEyebrow.textContent = `Match #${matchNumber} • Best of ${bestOf}`;

    if (outcome === "win") {
      el.matchResultEmoji.textContent = "🏆";
      el.matchResultHeading.textContent = "Victory!";
      el.matchResultSub.textContent = `You defeated ${oppObj?.name || "your opponent"} ${myScore}–${oppScore}!`;
    } else if (outcome === "lose") {
      el.matchResultEmoji.textContent = "💔";
      el.matchResultHeading.textContent = "Defeat";
      el.matchResultSub.textContent = `${oppObj?.name || "Opponent"} won the match ${oppScore}–${myScore}. Ready for revenge?`;
    } else {
      el.matchResultEmoji.textContent = "🤝";
      el.matchResultHeading.textContent = "Match Tied!";
      el.matchResultSub.textContent = `Deadlocked at ${myScore}–${oppScore} after ${bestOf} rounds.`;
    }

    el.finalSelfAvatar.textContent = selfObj.avatar || "⚡";
    el.finalSelfName.textContent = `${selfObj.name || "You"} (You)`;
    el.finalSelfScore.textContent = String(myScore);
    el.finalSelfBox.classList.toggle("is-champion", outcome === "win");

    el.finalOppAvatar.textContent = oppObj?.avatar || "🔥";
    el.finalOppName.textContent = oppObj?.name || "Opponent";
    el.finalOppScore.textContent = String(oppScore);
    el.finalOppBox.classList.toggle("is-champion", outcome === "lose");

    renderHistoryStrip(el.resultHistoryRecap, scores.rounds);

    // Sound + confetti + career stats once per match
    const matchSoundKey = `${state.roomCode}_${matchNumber}`;
    if (state.lastPlayedMatchSoundKey !== matchSoundKey) {
      state.lastPlayedMatchSoundKey = matchSoundKey;
      if (outcome === "win") {
        SoundEngine.matchWin();
        launchConfetti();
      } else if (outcome === "lose") {
        SoundEngine.matchLose();
      } else {
        SoundEngine.roundDraw();
      }
      recordMatchStatsOnce(matchNumber, winnerSlot);
    }

    // Rematch UI
    const iVoted = Boolean(state.roomRematchVotes?.[state.uid]);
    const oppVoted = Boolean(oppUid && state.roomRematchVotes?.[oppUid]);
    const oppLeft = Boolean(oppObj?.left);

    if (oppLeft) {
      el.rematchBtn.disabled = true;
      el.rematchBtn.textContent = "Opponent Left";
      el.rematchStatus.textContent = `${oppObj?.name || "Your opponent"} left the room.`;
    } else if (iVoted && oppVoted) {
      el.rematchBtn.disabled = true;
      el.rematchBtn.textContent = "Starting Rematch…";
      el.rematchStatus.textContent = "Both players agreed! Resetting arena…";
    } else if (iVoted) {
      el.rematchBtn.disabled = true;
      el.rematchBtn.textContent = "Waiting for Opponent…";
      el.rematchStatus.textContent = "Rematch requested! Waiting for opponent to accept.";
    } else if (oppVoted) {
      el.rematchBtn.disabled = !state.isConnected;
      el.rematchBtn.textContent = "✓ Accept Rematch!";
      el.rematchStatus.textContent = `${oppObj?.name || "Opponent"} wants a rematch!`;
    } else {
      el.rematchBtn.disabled = !state.isConnected;
      el.rematchBtn.textContent = "🔄 Play Again / Rematch";
      el.rematchStatus.textContent = "Both players must accept to start a rematch.";
    }
  }

  /* ------------------------------------------------------------------------
     Avatar Picker & Share Helpers
     ------------------------------------------------------------------------ */
  function buildAvatarPicker() {
    el.selectedAvatarEmoji.textContent = state.profile.avatar;
    el.avatarMenu.innerHTML = "";
    for (const emoji of AVATARS) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "avatar-option";
      btn.textContent = emoji;
      btn.setAttribute("aria-label", `Select avatar ${emoji}`);
      btn.setAttribute("aria-pressed", emoji === state.profile.avatar ? "true" : "false");
      btn.addEventListener("click", () => {
        state.profile.avatar = emoji;
        el.selectedAvatarEmoji.textContent = emoji;
        saveUiPrefs();
        syncPlayerProfileToDb();
        el.avatarMenu.querySelectorAll(".avatar-option").forEach((b) => {
          b.setAttribute("aria-pressed", b.textContent === emoji ? "true" : "false");
        });
        el.avatarMenu.hidden = true;
        el.avatarPickerBtn.setAttribute("aria-expanded", "false");
        SoundEngine.click();
      });
      el.avatarMenu.appendChild(btn);
    }
  }

  async function shareInviteLink() {
    if (!state.roomCode) return;
    const url = new URL(window.location.href);
    url.searchParams.set("room", state.roomCode);
    const shareData = {
      title: "Stone Paper Scissors Duel",
      text: `Challenge me to Stone Paper Scissors! Room Code: ${state.roomCode}`,
      url: url.toString()
    };

    if (navigator.share) {
      try {
        await navigator.share(shareData);
        return;
      } catch (err) {
        if (err?.name === "AbortError") return; // User canceled share sheet
      }
    }

    const ok = await copyText(`${shareData.text}\n${shareData.url}`);
    showToast(ok ? "Invite link copied to clipboard!" : "Could not copy invite link.", ok ? "success" : "error");
  }

  /* ------------------------------------------------------------------------
     Dialog Fallback (for browsers without <dialog closedby="any">)
     ------------------------------------------------------------------------ */
  function setupDialogFallbacks() {
    if (!("closedBy" in HTMLDialogElement.prototype)) {
      const outside = (e, dialog) => {
        const r = dialog.getBoundingClientRect();
        return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
      };
      for (const dialog of document.querySelectorAll('dialog[closedby="any"]')) {
        let pressedOutside = false;
        dialog.addEventListener("pointerdown", (e) => {
          pressedOutside = outside(e, dialog);
        });
        dialog.addEventListener("pointerup", (e) => {
          if (pressedOutside && outside(e, dialog)) dialog.close();
        });
      }
    }

    // Leave confirmation dialog returnValue handling
    el.leaveDialog.addEventListener("close", () => {
      const val = el.leaveDialog.returnValue;
      el.leaveDialog.returnValue = "";
      if (val === "leave") {
        leaveRoom();
      }
    });
  }

  function promptLeaveRoom() {
    if (!state.roomCode) {
      showScreen("landing");
      return;
    }
    el.leaveDialog.showModal();
  }

  /* ------------------------------------------------------------------------
     Event Binding
     ------------------------------------------------------------------------ */
  function bindEvents() {
    // Top bar
    el.brandHomeBtn.addEventListener("click", () => {
      if (state.roomCode) promptLeaveRoom();
      else if (state.searching) {
        cleanupMatchmaking(true);
        showScreen("landing");
      } else {
        showScreen("landing");
      }
    });
    el.rulesOpenBtn.addEventListener("click", () => el.rulesDialog.showModal());
    el.statsOpenBtn.addEventListener("click", () => {
      renderStatsUI();
      el.statsDialog.showModal();
    });
    el.setupGuideBtn.addEventListener("click", () => el.setupDialog.showModal());
    el.footerSetupBtn.addEventListener("click", () => el.setupDialog.showModal());
    el.soundToggleBtn.addEventListener("click", () => {
      state.muted = !state.muted;
      el.soundToggleBtn.setAttribute("aria-pressed", String(state.muted));
      el.soundToggleBtn.setAttribute("aria-label", state.muted ? "Unmute sound effects" : "Mute sound effects");
      saveUiPrefs();
      if (!state.muted) SoundEngine.click();
    });

    // Avatar menu
    el.avatarPickerBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      const willOpen = el.avatarMenu.hidden;
      el.avatarMenu.hidden = !willOpen;
      el.avatarPickerBtn.setAttribute("aria-expanded", String(willOpen));
    });
    document.addEventListener("click", (e) => {
      if (!el.avatarMenu.hidden && !e.target.closest(".avatar-picker-wrap")) {
        el.avatarMenu.hidden = true;
        el.avatarPickerBtn.setAttribute("aria-expanded", "false");
      }
    });

    // Profile name & match format
    el.playerNameInput.addEventListener("blur", () => {
      const clean = sanitizeName(el.playerNameInput.value);
      state.profile.name = clean;
      saveUiPrefs();
      if (clean) syncPlayerProfileToDb();
    });
    el.matchLengthSelect.addEventListener("change", () => {
      state.preferredBestOf = Number(el.matchLengthSelect.value) || 5;
      saveUiPrefs();
    });

    // Landing actions
    el.playOnlineBtn.addEventListener("click", () => {
      SoundEngine.click();
      startQuickMatch();
    });
    el.createRoomBtn.addEventListener("click", () => {
      SoundEngine.click();
      createRoom();
    });
    el.roomCodeInput.addEventListener("input", () => {
      el.roomCodeInput.value = sanitizeRoomCode(el.roomCodeInput.value);
      if (!el.landingError.hidden) showLandingError("");
    });
    el.joinRoomForm.addEventListener("submit", (e) => {
      e.preventDefault();
      joinRoom(el.roomCodeInput.value);
    });

    // Matchmaking actions
    el.cancelMatchmakingBtn.addEventListener("click", async () => {
      SoundEngine.click();
      await cleanupMatchmaking(true);
      showScreen("landing");
    });
    el.switchToPrivateBtn.addEventListener("click", async () => {
      SoundEngine.click();
      await cleanupMatchmaking(true);
      createRoom();
    });

    // Lobby actions
    el.lobbyLeaveBtn.addEventListener("click", promptLeaveRoom);
    el.lobbyReadyBtn.addEventListener("click", toggleLobbyReady);
    el.lobbyFormatSelect.addEventListener("change", (e) => changeLobbyFormat(e.target.value));
    el.copyCodeBtn.addEventListener("click", async () => {
      if (!state.roomCode) return;
      const ok = await copyText(state.roomCode);
      reportCopyFeedback(el.copyCodeBtn, el.copyCodeTip, ok);
      if (ok) SoundEngine.click();
    });
    el.shareInviteBtn.addEventListener("click", shareInviteLink);

    // Arena actions
    el.arenaLeaveBtn.addEventListener("click", promptLeaveRoom);
    el.arenaAlertAction.addEventListener("click", leaveRoom);
    el.btnStone.addEventListener("click", () => submitMove("stone"));
    el.btnPaper.addEventListener("click", () => submitMove("paper"));
    el.btnScissors.addEventListener("click", () => submitMove("scissors"));
    el.nextRoundBtn.addEventListener("click", markReadyForNextRound);

    // Match result actions
    el.rematchBtn.addEventListener("click", requestRematch);
    el.resultHomeBtn.addEventListener("click", leaveRoom);

    // Keyboard shortcuts (1 = Stone, 2 = Paper, 3 = Scissors)
    document.addEventListener("keydown", (e) => {
      if (state.currentScreen !== "arena") return;
      if (e.target.matches("input, textarea, select")) return;
      if (document.querySelector("dialog[open]")) return;
      if (e.key === "1") submitMove("stone");
      else if (e.key === "2") submitMove("paper");
      else if (e.key === "3") submitMove("scissors");
    });

    // Keep global cleanup friendly when closing tab
    window.addEventListener("pagehide", () => {
      if (state.searching && state.queueRef) {
        try {
          state.queueRef.remove();
        } catch {
          // Handled by onDisconnect
        }
      }
    });
  }

  /* ------------------------------------------------------------------------
     Bootstrap
     ------------------------------------------------------------------------ */
  function init() {
    loadUiPrefs();
    el.playerNameInput.value = state.profile.name;
    el.matchLengthSelect.value = String(state.preferredBestOf);
    el.soundToggleBtn.setAttribute("aria-pressed", String(state.muted));
    el.soundToggleBtn.setAttribute("aria-label", state.muted ? "Unmute sound effects" : "Mute sound effects");
    buildAvatarPicker();
    renderStatsUI();
    setupDialogFallbacks();
    bindEvents();
    initFirebase();
  }

  init();
})();
