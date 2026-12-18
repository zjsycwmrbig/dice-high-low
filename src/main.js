import { RepoStorage, resolveRepoId } from "./lib/repo-storage.js";
import { LanPeer } from "./lib/lan-webrtc.js";

const SCHEMA_VERSION = 1;
const MAX_HISTORY = 40;
const ROLL_DURATION_MS = 900;

const I18N = {
  "zh-CN": {
    title: "双人骰子猜大小",
    subtitle: "仅限 2 人 · 无限轮数 · 3 骰公平对战",
    modeLan: "局域网 1v1 联机",
    modeLocal: "同屏双人对战",
    lanTitle: "局域网双人房间（2/2 锁定）",
    lanGuide:
      "免服务器直连：房主创建房间码发给好友 → 好友粘贴后生成应答码发回房主 → 房主确认连接即可开局（仅限 2 人）。",
    createRoom: "1. 创建双人房间（房主）",
    joinRoom: "2. 粘贴房间码加入（客机）",
    confirmAnswer: "3. 房主确认应答码",
    disconnect: "断开房间",
    copyCode: "复制握手码",
    pasteCode: "粘贴握手码",
    clearCode: "清空",
    collapse: "收起",
    expand: "展开",
    idle: "未连接",
    waiting: "等待对手",
    connected: "2/2 已联机",
    host: "房主",
    guest: "客机",
    p1Tag: "玩家 1",
    p2Tag: "玩家 2",
    roundLabel: "第",
    roundEndless: "无限轮",
    betSmall: "押小",
    betBig: "押大",
    smallRange: "3 – 10 点",
    bigRange: "11 – 18 点",
    smallWord: "小",
    bigWord: "大",
    nextRound: "开启下一轮 🎲",
    ruleFootnote:
      "规则：双方秘密选择押大或押小，锁定后同步摇出 3 颗骰子。猜中 +1 分；若摇出豹子（三骰同点）且猜中，额外触发双倍 +2 分！",
    historyTitle: "最近战绩记录",
    exportSave: "导出存档",
    importSave: "导入存档",
    resetScore: "重置比分",
    historyEmpty: "暂无回合记录，开始第一轮摇骰吧！",
    needLan: "请先创建或加入局域网房间（严格 2 人），或切换到「同屏双人对战」立即开玩",
    bannerLanPick: "第 {r} 轮：请秘密选择押大或押小（锁定后不可偷看）",
    bannerLanWaitOpp: "你已锁定【{pick}】，正在等待对手锁定...",
    bannerLanOppReady: "对手已锁定！轮到你选择押大或押小",
    bannerLocalP1: "第 {r} 轮：请「{p1}」秘密选择押大或押小",
    bannerLocalP2: "「{p1}」已暗选锁定！请把设备交给「{p2}」选择",
    bannerRolling: "骰盅摇动中...",
    statusWaitJoin: "等待加入",
    statusThinking: "思考中...",
    statusLocked: "已锁定 🔒",
    defaultResult: "3 颗骰子 · 3–10 为小 · 11–18 为大",
    tripleTag: "豹子 ×2!",
    sumText: "总点数 {sum}（{dice}）",
    toastCopied: "握手码已复制，发给好友即可",
    toastPasted: "已粘贴握手码",
    toastNeedCode: "请先在输入框粘贴对方发来的握手码",
    toastOfferReady: "房间码已生成并复制到剪贴板，发给好友后等待应答码",
    toastAnswerReady: "应答码已生成并复制到剪贴板，发回给房主确认即可",
    toastConnected: "局域网双人房间已连接（2/2 锁定），开始第 {r} 轮！",
    toastDisconnected: "局域网连接已断开",
    toastExported: "战绩存档已导出（绑定当前仓库）",
    toastImported: "战绩存档已导入",
    toastReset: "比分与历史记录已重置",
    resetConfirm: "确定清空当前模式的比分与回合历史吗？",
  },
  "en-US": {
    title: "Dice High-Low Duo",
    subtitle: "2 Players Only · Endless Rounds · Fair 3-Dice Duel",
    modeLan: "LAN 1v1 Duel",
    modeLocal: "Pass & Play (2P)",
    lanTitle: "LAN 2-Player Room (2/2 Locked)",
    lanGuide:
      "Serverless WebRTC: Host creates room code → Guest pastes to generate answer code → Host confirms to start (strictly 2 players).",
    createRoom: "1. Create Room (Host)",
    joinRoom: "2. Join with Code (Guest)",
    confirmAnswer: "3. Host Confirm Answer",
    disconnect: "Disconnect",
    copyCode: "Copy Code",
    pasteCode: "Paste Code",
    clearCode: "Clear",
    collapse: "Hide",
    expand: "Show",
    idle: "Offline",
    waiting: "Waiting",
    connected: "2/2 Connected",
    host: "Host",
    guest: "Guest",
    p1Tag: "P1",
    p2Tag: "P2",
    roundLabel: "Round",
    roundEndless: "Endless",
    betSmall: "SMALL",
    betBig: "BIG",
    smallRange: "3 – 10 pts",
    bigRange: "11 – 18 pts",
    smallWord: "SMALL",
    bigWord: "BIG",
    nextRound: "Next Round 🎲",
    ruleFootnote:
      "Rules: Both players secretly pick Small (3–10) or Big (11–18). Correct guess scores +1, or +2 on a Triple!",
    historyTitle: "Recent Rounds",
    exportSave: "Export",
    importSave: "Import",
    resetScore: "Reset",
    historyEmpty: "No rounds yet. Roll the first round!",
    needLan: "Connect a 2-player LAN room above, or switch to Pass & Play to start now.",
    bannerLanPick: "Round {r}: Secretly pick Small or Big",
    bannerLanWaitOpp: "You locked [{pick}]. Waiting for opponent...",
    bannerLanOppReady: "Opponent locked! Make your pick now",
    bannerLocalP1: "Round {r}: {p1}, secretly pick Small or Big",
    bannerLocalP2: "{p1} locked! Pass device to {p2} to pick",
    bannerRolling: "Rolling the dice...",
    statusWaitJoin: "Waiting",
    statusThinking: "Picking...",
    statusLocked: "Locked 🔒",
    defaultResult: "3 Dice · 3–10 Small · 11–18 Big",
    tripleTag: "TRIPLE ×2!",
    sumText: "Total {sum} ({dice})",
    toastCopied: "Signal code copied to clipboard",
    toastPasted: "Signal code pasted",
    toastNeedCode: "Paste the signal code from your friend first",
    toastOfferReady: "Room code ready & copied! Send it to your friend.",
    toastAnswerReady: "Answer code ready & copied! Send it back to Host.",
    toastConnected: "2/2 LAN room connected! Starting Round {r}.",
    toastDisconnected: "LAN connection closed",
    toastExported: "Save exported (repo-scoped)",
    toastImported: "Save imported successfully",
    toastReset: "Scores and history cleared",
    resetConfirm: "Reset all scores and round history?",
  },
};

const PIP_COORDS = {
  1: [[50, 50]],
  2: [
    [28, 28],
    [72, 72],
  ],
  3: [
    [28, 28],
    [50, 50],
    [72, 72],
  ],
  4: [
    [28, 28],
    [72, 28],
    [28, 72],
    [72, 72],
  ],
  5: [
    [28, 28],
    [72, 28],
    [50, 50],
    [28, 72],
    [72, 72],
  ],
  6: [
    [28, 25],
    [72, 25],
    [28, 50],
    [72, 50],
    [28, 75],
    [72, 75],
  ],
};

function renderDieSVG(value, slotIdx = 0) {
  const pips = PIP_COORDS[value] || PIP_COORDS[1];
  const isRed = value === 1 || value === 4;
  const pipRadius = value === 1 ? 12 : 8.5;
  const gradId = `dieFace-${slotIdx}`;
  const circles = pips
    .map(
      ([cx, cy]) =>
        `<circle cx="${cx}" cy="${cy}" r="${pipRadius}" fill="${
          isRed ? "#d93434" : "#1c222d"
        }" />`
    )
    .join("");
  return `
    <svg class="die-svg" viewBox="0 0 100 100" aria-label="Dice ${value}">
      <defs>
        <linearGradient id="${gradId}" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stop-color="#fffdf8" />
          <stop offset="100%" stop-color="#ebd8bb" />
        </linearGradient>
      </defs>
      <rect x="4" y="4" width="92" height="92" rx="20" fill="url(#${gradId})" stroke="#ffffff" stroke-width="3" />
      ${circles}
    </svg>
  `;
}

function randomDie() {
  const buf = new Uint32Array(1);
  crypto.getRandomValues(buf);
  return (buf[0] % 6) + 1;
}

class SoundFX {
  constructor() {
    this.enabled = true;
    this.ctx = null;
  }

  _ensure() {
    if (!this.enabled) return null;
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (AC) this.ctx = new AC();
    }
    if (this.ctx && this.ctx.state === "suspended") {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  tick() {
    const ctx = this._ensure();
    if (!ctx) return;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "triangle";
    osc.frequency.setValueAtTime(180 + Math.random() * 140, ctx.currentTime);
    gain.gain.setValueAtTime(0.06, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.045);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.05);
  }

  chime(triple = false) {
    const ctx = this._ensure();
    if (!ctx) return;
    const notes = triple ? [523.25, 659.25, 783.99, 1046.5] : [440, 587.33];
    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      const t = ctx.currentTime + idx * 0.08;
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(0.09, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.22);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 0.24);
    });
  }
}

const el = {
  appTitle: document.getElementById("app-title"),
  appSubtitle: document.getElementById("app-subtitle"),
  btnSound: document.getElementById("btn-sound"),
  btnLang: document.getElementById("btn-lang"),
  modeLan: document.getElementById("mode-lan"),
  modeLocal: document.getElementById("mode-local"),
  lanDot: document.getElementById("lan-dot"),
  lanPanel: document.getElementById("lan-panel"),
  lanBadge: document.getElementById("lan-badge"),
  btnToggleLan: document.getElementById("btn-toggle-lan"),
  lanBody: document.getElementById("lan-body"),
  lanGuide: document.getElementById("lan-guide"),
  btnCreateRoom: document.getElementById("btn-create-room"),
  btnJoinRoom: document.getElementById("btn-join-room"),
  btnConfirmAnswer: document.getElementById("btn-confirm-answer"),
  btnDisconnect: document.getElementById("btn-disconnect"),
  signalIo: document.getElementById("signal-io"),
  btnCopyCode: document.getElementById("btn-copy-code"),
  btnPasteCode: document.getElementById("btn-paste-code"),
  btnClearCode: document.getElementById("btn-clear-code"),
  cardP1: document.getElementById("card-p1"),
  cardP2: document.getElementById("card-p2"),
  p1RoleTag: document.getElementById("p1-role-tag"),
  p2RoleTag: document.getElementById("p2-role-tag"),
  p1Name: document.getElementById("p1-name"),
  p2Name: document.getElementById("p2-name"),
  p1Score: document.getElementById("p1-score"),
  p2Score: document.getElementById("p2-score"),
  p1Streak: document.getElementById("p1-streak"),
  p2Streak: document.getElementById("p2-streak"),
  p1Status: document.getElementById("p1-status"),
  p2Status: document.getElementById("p2-status"),
  roundNumber: document.getElementById("round-number"),
  turnBanner: document.getElementById("turn-banner"),
  diceTray: document.getElementById("dice-tray"),
  dieSlots: [
    document.getElementById("die-0"),
    document.getElementById("die-1"),
    document.getElementById("die-2"),
  ],
  resultTotal: document.getElementById("result-total"),
  resultTag: document.getElementById("result-tag"),
  btnBetSmall: document.getElementById("btn-bet-small"),
  btnBetBig: document.getElementById("btn-bet-big"),
  nextRoundWrap: document.getElementById("next-round-wrap"),
  btnNextRound: document.getElementById("btn-next-round"),
  btnExport: document.getElementById("btn-export"),
  inputImport: document.getElementById("input-import"),
  btnReset: document.getElementById("btn-reset"),
  historyList: document.getElementById("history-list"),
  toast: document.getElementById("toast"),
};

const sfx = new SoundFX();

let storage = null;
let peer = null;
let toastTimer = null;
let rollInterval = null;
let rollTimeout = null;

function createDefaultState() {
  return {
    round: 1,
    phase: "betting", // "betting" | "rolling" | "revealed"
    p1Name: "玩家 1",
    p2Name: "玩家 2",
    p1Score: 0,
    p2Score: 0,
    p1Streak: 0,
    p2Streak: 0,
    p1Pick: null, // "small" | "big" | null (kept secret from guest until revealed)
    p2Pick: null,
    p1Locked: false,
    p2Locked: false,
    dice: [3, 4, 5],
    lastResult: null,
    history: [],
  };
}

let lang = "zh-CN";
let playMode = "lan"; // "lan" | "local"
let lanRole = "none"; // "none" | "host" | "guest"
let lanStatus = "idle"; // "idle" | "waiting" | "connected"
let lanCollapsed = false;
let localMyPick = null; // used by guest to remember own pick before reveal
let state = createDefaultState();

function t(key, vars = {}) {
  let str = (I18N[lang] && I18N[lang][key]) || I18N["zh-CN"][key] || key;
  for (const [k, v] of Object.entries(vars)) {
    str = str.replaceAll(`{${k}}`, String(v));
  }
  return str;
}

function showToast(msg) {
  el.toast.textContent = msg;
  el.toast.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.toast.classList.remove("show"), 2600);
}

function persistState() {
  if (!storage) return;
  storage.save(
    {
      round: state.round,
      p1Name: state.p1Name,
      p2Name: state.p2Name,
      p1Score: state.p1Score,
      p2Score: state.p2Score,
      p1Streak: state.p1Streak,
      p2Streak: state.p2Streak,
      dice: state.dice,
      history: state.history.slice(0, MAX_HISTORY),
    },
    playMode
  );
}

function loadSavedState() {
  if (!storage) return;
  const saved = storage.load(playMode);
  const fresh = createDefaultState();
  if (saved && typeof saved === "object") {
    fresh.round = Math.max(1, Number(saved.round) || 1);
    fresh.p1Name = typeof saved.p1Name === "string" && saved.p1Name.trim() ? saved.p1Name : fresh.p1Name;
    fresh.p2Name = typeof saved.p2Name === "string" && saved.p2Name.trim() ? saved.p2Name : fresh.p2Name;
    fresh.p1Score = Math.max(0, Number(saved.p1Score) || 0);
    fresh.p2Score = Math.max(0, Number(saved.p2Score) || 0);
    fresh.p1Streak = Math.max(0, Number(saved.p1Streak) || 0);
    fresh.p2Streak = Math.max(0, Number(saved.p2Streak) || 0);
    if (Array.isArray(saved.dice) && saved.dice.length === 3) {
      fresh.dice = saved.dice.map((n) => Math.min(6, Math.max(1, Number(n) || 1)));
    }
    if (Array.isArray(saved.history)) {
      fresh.history = saved.history.slice(0, MAX_HISTORY);
    }
  }
  state = fresh;
  localMyPick = null;
}

function renderDice(values) {
  values.forEach((v, idx) => {
    el.dieSlots[idx].innerHTML = renderDieSVG(v, idx);
  });
}

function pickLabel(pick) {
  return pick === "big" ? t("bigWord") : t("smallWord");
}

function sanitizePublicStateForGuest() {
  return {
    round: state.round,
    phase: state.phase,
    p1Name: state.p1Name,
    p2Name: state.p2Name,
    p1Score: state.p1Score,
    p2Score: state.p2Score,
    p1Streak: state.p1Streak,
    p2Streak: state.p2Streak,
    p1Locked: state.p1Locked,
    p2Locked: state.p2Locked,
    p1Pick: state.phase === "revealed" ? state.p1Pick : null,
    p2Pick: state.phase === "revealed" ? state.p2Pick : null,
    dice: state.dice,
    lastResult: state.lastResult,
    history: state.history.slice(0, MAX_HISTORY),
  };
}

function broadcastState(extraType = "sync") {
  if (playMode !== "lan" || lanRole !== "host" || lanStatus !== "connected" || !peer) return;
  peer.send({
    type: extraType,
    state: sanitizePublicStateForGuest(),
  });
}

function startRollAnimation(finalDice, onComplete) {
  clearInterval(rollInterval);
  clearTimeout(rollTimeout);
  el.diceTray.classList.remove("settled");
  el.diceTray.classList.add("rolling");

  rollInterval = setInterval(() => {
    renderDice([randomDie(), randomDie(), randomDie()]);
    sfx.tick();
  }, 85);

  rollTimeout = setTimeout(() => {
    clearInterval(rollInterval);
    el.diceTray.classList.remove("rolling");
    el.diceTray.classList.add("settled");
    renderDice(finalDice);
    onComplete();
  }, ROLL_DURATION_MS);
}

function resolveRoundAsAuthority() {
  const dice = [randomDie(), randomDie(), randomDie()];
  const sum = dice[0] + dice[1] + dice[2];
  const outcome = sum >= 11 ? "big" : "small";
  const isTriple = dice[0] === dice[1] && dice[1] === dice[2];
  const points = isTriple ? 2 : 1;

  const p1Hit = state.p1Pick === outcome;
  const p2Hit = state.p2Pick === outcome;

  const nextP1Score = state.p1Score + (p1Hit ? points : 0);
  const nextP2Score = state.p2Score + (p2Hit ? points : 0);
  const nextP1Streak = p1Hit ? state.p1Streak + 1 : 0;
  const nextP2Streak = p2Hit ? state.p2Streak + 1 : 0;

  const result = {
    round: state.round,
    dice,
    sum,
    outcome,
    isTriple,
    points,
    p1Pick: state.p1Pick,
    p2Pick: state.p2Pick,
    p1Hit,
    p2Hit,
  };

  state.phase = "rolling";
  render();

  if (playMode === "lan" && lanRole === "host") {
    peer?.send({
      type: "roll",
      result,
      scores: {
        p1Score: nextP1Score,
        p2Score: nextP2Score,
        p1Streak: nextP1Streak,
        p2Streak: nextP2Streak,
      },
    });
  }

  startRollAnimation(dice, () => {
    state.dice = dice;
    state.p1Score = nextP1Score;
    state.p2Score = nextP2Score;
    state.p1Streak = nextP1Streak;
    state.p2Streak = nextP2Streak;
    state.lastResult = result;
    state.phase = "revealed";
    state.history.unshift(result);
    if (state.history.length > MAX_HISTORY) state.history.length = MAX_HISTORY;
    sfx.chime(isTriple);
    persistState();
    render();
  });
}

function handlePlayerPick(pick) {
  if (state.phase !== "betting") return;

  if (playMode === "local") {
    if (!state.p1Locked) {
      state.p1Pick = pick;
      state.p1Locked = true;
      sfx.tick();
      render();
    } else if (!state.p2Locked) {
      state.p2Pick = pick;
      state.p2Locked = true;
      sfx.tick();
      resolveRoundAsAuthority();
    }
    return;
  }

  // LAN Mode
  if (lanStatus !== "connected") {
    showToast(t("needLan"));
    return;
  }

  if (lanRole === "host") {
    if (state.p1Locked) return;
    state.p1Pick = pick;
    state.p1Locked = true;
    sfx.tick();
    if (state.p2Locked) {
      resolveRoundAsAuthority();
    } else {
      broadcastState("sync");
      render();
    }
  } else if (lanRole === "guest") {
    if (state.p2Locked) return;
    localMyPick = pick;
    state.p2Locked = true;
    sfx.tick();
    peer?.send({ type: "guest-pick", pick });
    render();
  }
}

function startNextRound(fromRemote = false) {
  if (state.phase !== "revealed") return;

  if (playMode === "lan" && lanRole === "guest" && !fromRemote) {
    peer?.send({ type: "request-next-round" });
    return;
  }

  state.round += 1;
  state.phase = "betting";
  state.p1Pick = null;
  state.p2Pick = null;
  state.p1Locked = false;
  state.p2Locked = false;
  state.lastResult = null;
  localMyPick = null;
  persistState();
  if (playMode === "lan" && lanRole === "host") {
    broadcastState("sync");
  }
  render();
}

function handleLanMessage(msg) {
  if (!msg || typeof msg !== "object") return;

  if (lanRole === "host") {
    if (msg.type === "hello" && typeof msg.name === "string" && msg.name.trim()) {
      state.p2Name = msg.name.trim().slice(0, 12);
      persistState();
      broadcastState("sync");
      render();
    } else if (msg.type === "guest-pick" && (msg.pick === "small" || msg.pick === "big")) {
      if (state.phase !== "betting" || state.p2Locked) return;
      state.p2Pick = msg.pick;
      state.p2Locked = true;
      if (state.p1Locked) {
        resolveRoundAsAuthority();
      } else {
        broadcastState("sync");
        render();
      }
    } else if (msg.type === "request-next-round") {
      startNextRound(true);
    } else if (msg.type === "name-change" && typeof msg.name === "string" && msg.name.trim()) {
      state.p2Name = msg.name.trim().slice(0, 12);
      persistState();
      broadcastState("sync");
      render();
    }
    return;
  }

  // Guest handling messages from Host
  if (msg.type === "sync" && msg.state) {
    const incoming = msg.state;
    state.round = incoming.round;
    state.phase = incoming.phase;
    state.p1Name = incoming.p1Name;
    state.p2Name = incoming.p2Name;
    state.p1Score = incoming.p1Score;
    state.p2Score = incoming.p2Score;
    state.p1Streak = incoming.p1Streak;
    state.p2Streak = incoming.p2Streak;
    state.p1Locked = incoming.p1Locked;
    state.p2Locked = incoming.p2Locked;
    state.p1Pick = incoming.p1Pick;
    state.p2Pick = incoming.p2Pick;
    state.dice = incoming.dice || state.dice;
    state.lastResult = incoming.lastResult || null;
    state.history = incoming.history || [];
    if (state.phase === "betting" && !state.p2Locked) {
      localMyPick = null;
    }
    renderDice(state.dice);
    persistState();
    render();
  } else if (msg.type === "roll" && msg.result) {
    const r = msg.result;
    state.phase = "rolling";
    render();
    startRollAnimation(r.dice, () => {
      state.dice = r.dice;
      state.p1Score = msg.scores.p1Score;
      state.p2Score = msg.scores.p2Score;
      state.p1Streak = msg.scores.p1Streak;
      state.p2Streak = msg.scores.p2Streak;
      state.p1Pick = r.p1Pick;
      state.p2Pick = r.p2Pick;
      state.p1Locked = true;
      state.p2Locked = true;
      state.lastResult = r;
      state.phase = "revealed";
      state.history.unshift(r);
      if (state.history.length > MAX_HISTORY) state.history.length = MAX_HISTORY;
      sfx.chime(r.isTriple);
      persistState();
      render();
    });
  }
}

function resetPeer() {
  if (peer) {
    peer.close();
    peer = null;
  }
  lanRole = "none";
  lanStatus = "idle";
  el.signalIo.value = "";
}

function createPeerInstance(role) {
  resetPeer();
  lanRole = role;
  lanStatus = "waiting";
  peer = new LanPeer({
    onMessage: handleLanMessage,
    onStatus: (st) => {
      if (st === "connected") {
        lanStatus = "connected";
        lanCollapsed = true;
        showToast(t("toastConnected", { r: state.round }));
        if (lanRole === "host") {
          broadcastState("sync");
        } else {
          peer?.send({ type: "hello", name: el.p2Name.value.trim() || state.p2Name });
        }
      } else if (st === "disconnected" || st === "failed" || st === "closed") {
        if (lanStatus === "connected") {
          showToast(t("toastDisconnected"));
        }
        lanStatus = "idle";
        lanRole = "none";
        lanCollapsed = false;
      }
      render();
    },
  });
}

function renderHistory() {
  if (!state.history.length) {
    el.historyList.innerHTML = `<li class="history-empty">${t("historyEmpty")}</li>`;
    return;
  }

  el.historyList.innerHTML = state.history
    .map((h) => {
      const outcomeStr = h.outcome === "big" ? t("bigWord") : t("smallWord");
      const tripleBadge = h.isTriple ? ` · ${t("tripleTag")}` : "";
      const p1Mark = h.p1Hit
        ? `<span class="hit">${state.p1Name}:${pickLabel(h.p1Pick)} +${h.points}</span>`
        : `<span class="miss">${state.p1Name}:${pickLabel(h.p1Pick)}</span>`;
      const p2Mark = h.p2Hit
        ? `<span class="hit">${state.p2Name}:${pickLabel(h.p2Pick)} +${h.points}</span>`
        : `<span class="miss">${state.p2Name}:${pickLabel(h.p2Pick)}</span>`;
      return `
        <li class="history-item">
          <div class="history-left">
            <span class="history-round">#${h.round}</span>
            <span>🎲 ${h.dice.join("-")} = <strong>${h.sum} (${outcomeStr})</strong>${tripleBadge}</span>
          </div>
          <div class="history-right">${p1Mark} / ${p2Mark}</div>
        </li>
      `;
    })
    .join("");
}

function render() {
  // Static i18n text
  el.appTitle.textContent = t("title");
  el.appSubtitle.textContent = t("subtitle");
  el.btnLang.textContent = lang === "zh-CN" ? "EN" : "中";
  el.btnSound.textContent = sfx.enabled ? "🔊" : "🔇";

  document.querySelectorAll("[data-i18n]").forEach((node) => {
    const key = node.getAttribute("data-i18n");
    if (key) node.textContent = t(key);
  });

  el.lanGuide.textContent = t("lanGuide");
  el.btnCreateRoom.textContent = t("createRoom");
  el.btnJoinRoom.textContent = t("joinRoom");
  el.btnConfirmAnswer.textContent = t("confirmAnswer");
  el.btnDisconnect.textContent = t("disconnect");
  el.btnCopyCode.textContent = t("copyCode");
  el.btnPasteCode.textContent = t("pasteCode");
  el.btnClearCode.textContent = t("clearCode");
  el.btnNextRound.textContent = t("nextRound");
  el.btnExport.textContent = t("exportSave");
  el.btnReset.textContent = t("resetScore");
  el.btnToggleLan.textContent = lanCollapsed ? t("expand") : t("collapse");

  el.btnBetSmall.querySelector(".bet-range").textContent = t("smallRange");
  el.btnBetBig.querySelector(".bet-range").textContent = t("bigRange");

  // Mode tabs
  el.modeLan.classList.toggle("active", playMode === "lan");
  el.modeLocal.classList.toggle("active", playMode === "local");
  el.lanPanel.classList.toggle("hidden", playMode !== "lan");
  el.lanBody.classList.toggle("hidden", lanCollapsed);

  // LAN status badges & buttons
  el.lanDot.className = `dot ${lanStatus === "connected" ? "connected" : lanStatus === "waiting" ? "waiting" : ""}`;
  el.lanBadge.className = `badge ${
    lanStatus === "connected" ? "badge-ok" : lanStatus === "waiting" ? "badge-waiting" : "badge-idle"
  }`;
  el.lanBadge.textContent = t(lanStatus);

  const isLockedRoom = lanStatus === "connected";
  el.btnCreateRoom.disabled = isLockedRoom;
  el.btnJoinRoom.disabled = isLockedRoom;
  el.btnConfirmAnswer.classList.toggle("hidden", !(lanRole === "host" && lanStatus === "waiting"));
  el.btnDisconnect.classList.toggle("hidden", lanStatus === "idle");

  // Scoreboard
  el.roundNumber.textContent = String(state.round);
  el.p1RoleTag.textContent = playMode === "lan" ? t("host") : t("p1Tag");
  el.p2RoleTag.textContent = playMode === "lan" ? t("guest") : t("p2Tag");

  if (document.activeElement !== el.p1Name) el.p1Name.value = state.p1Name;
  if (document.activeElement !== el.p2Name) el.p2Name.value = state.p2Name;

  el.p1Name.disabled = playMode === "lan" && lanRole === "guest";
  el.p2Name.disabled = playMode === "lan" && lanRole === "host";

  el.p1Score.textContent = String(state.p1Score);
  el.p2Score.textContent = String(state.p2Score);

  el.p1Streak.textContent = `🔥 ${state.p1Streak}`;
  el.p1Streak.classList.toggle("hidden", state.p1Streak < 2);
  el.p2Streak.textContent = `🔥 ${state.p2Streak}`;
  el.p2Streak.classList.toggle("hidden", state.p2Streak < 2);

  el.cardP1.classList.toggle(
    "active-self",
    (playMode === "lan" && lanRole === "host") || (playMode === "local" && !state.p1Locked)
  );
  el.cardP2.classList.toggle(
    "active-self",
    (playMode === "lan" && lanRole === "guest") || (playMode === "local" && state.p1Locked && !state.p2Locked)
  );
  el.cardP1.classList.toggle("round-winner", Boolean(state.phase === "revealed" && state.lastResult?.p1Hit));
  el.cardP2.classList.toggle("round-winner", Boolean(state.phase === "revealed" && state.lastResult?.p2Hit));

  // Per-player pick status
  if (state.phase === "revealed" && state.lastResult) {
    const r = state.lastResult;
    el.p1Status.textContent = `${pickLabel(r.p1Pick)} ${r.p1Hit ? `✓ +${r.points}` : "✗"}`;
    el.p2Status.textContent = `${pickLabel(r.p2Pick)} ${r.p2Hit ? `✓ +${r.points}` : "✗"}`;
    el.p1Status.classList.toggle("locked", r.p1Hit);
    el.p2Status.classList.toggle("locked", r.p2Hit);
  } else {
    el.p1Status.textContent = state.p1Locked ? t("statusLocked") : t("statusThinking");
    el.p2Status.textContent =
      playMode === "lan" && lanStatus !== "connected"
        ? t("statusWaitJoin")
        : state.p2Locked
        ? t("statusLocked")
        : t("statusThinking");
    el.p1Status.classList.toggle("locked", state.p1Locked);
    el.p2Status.classList.toggle("locked", state.p2Locked);
  }

  // Turn banner & betting buttons
  let canBet = false;
  let mySelectedPick = null;

  if (state.phase === "rolling") {
    el.turnBanner.textContent = t("bannerRolling");
  } else if (state.phase === "revealed" && state.lastResult) {
    const r = state.lastResult;
    const outcomeWord = r.outcome === "big" ? t("bigWord") : t("smallWord");
    el.turnBanner.textContent = `${t("sumText", {
      sum: r.sum,
      dice: r.dice.join(" + "),
    })} → ${outcomeWord}${r.isTriple ? ` · ${t("tripleTag")}` : ""}`;
  } else if (playMode === "local") {
    canBet = true;
    if (!state.p1Locked) {
      el.turnBanner.textContent = t("bannerLocalP1", { r: state.round, p1: state.p1Name });
    } else {
      el.turnBanner.textContent = t("bannerLocalP2", { p1: state.p1Name, p2: state.p2Name });
    }
  } else if (lanStatus !== "connected") {
    el.turnBanner.textContent = t("needLan");
  } else {
    const iAmHost = lanRole === "host";
    const iLocked = iAmHost ? state.p1Locked : state.p2Locked;
    const oppLocked = iAmHost ? state.p2Locked : state.p1Locked;
    mySelectedPick = iAmHost ? state.p1Pick : localMyPick;

    if (iLocked) {
      el.turnBanner.textContent = t("bannerLanWaitOpp", { pick: pickLabel(mySelectedPick) });
    } else if (oppLocked) {
      canBet = true;
      el.turnBanner.textContent = t("bannerLanOppReady");
    } else {
      canBet = true;
      el.turnBanner.textContent = t("bannerLanPick", { r: state.round });
    }
  }

  el.btnBetSmall.disabled = !canBet;
  el.btnBetBig.disabled = !canBet;
  el.btnBetSmall.classList.toggle("selected", mySelectedPick === "small");
  el.btnBetBig.classList.toggle("selected", mySelectedPick === "big");
  el.nextRoundWrap.classList.toggle("hidden", state.phase !== "revealed");

  // Result strip
  if (state.phase === "revealed" && state.lastResult) {
    const r = state.lastResult;
    el.resultTotal.textContent = t("sumText", { sum: r.sum, dice: r.dice.join(" · ") });
    el.resultTag.classList.remove("hidden", "small", "big", "triple");
    if (r.isTriple) {
      el.resultTag.classList.add("triple");
      el.resultTag.textContent = `${r.outcome === "big" ? t("bigWord") : t("smallWord")} · ${t("tripleTag")}`;
    } else {
      el.resultTag.classList.add(r.outcome);
      el.resultTag.textContent = r.outcome === "big" ? t("bigWord") : t("smallWord");
    }
  } else {
    el.resultTotal.textContent = t("defaultResult");
    el.resultTag.classList.add("hidden");
  }

  renderHistory();
}

function bindEvents() {
  el.btnSound.addEventListener("click", () => {
    sfx.enabled = !sfx.enabled;
    render();
  });

  el.btnLang.addEventListener("click", () => {
    lang = lang === "zh-CN" ? "en-US" : "zh-CN";
    render();
  });

  el.modeLan.addEventListener("click", () => {
    if (playMode === "lan") return;
    playMode = "lan";
    loadSavedState();
    renderDice(state.dice);
    render();
  });

  el.modeLocal.addEventListener("click", () => {
    if (playMode === "local") return;
    playMode = "local";
    loadSavedState();
    renderDice(state.dice);
    render();
  });

  el.btnToggleLan.addEventListener("click", () => {
    lanCollapsed = !lanCollapsed;
    render();
  });

  // LAN Room Actions
  el.btnCreateRoom.addEventListener("click", async () => {
    try {
      createPeerInstance("host");
      render();
      const offerCode = await peer.createHostOffer();
      el.signalIo.value = offerCode;
      try {
        await navigator.clipboard.writeText(offerCode);
      } catch {
        // Clipboard permission optional
      }
      showToast(t("toastOfferReady"));
      render();
    } catch (err) {
      showToast(err.message);
    }
  });

  el.btnJoinRoom.addEventListener("click", async () => {
    const code = el.signalIo.value.trim();
    if (!code) {
      showToast(t("toastNeedCode"));
      return;
    }
    try {
      createPeerInstance("guest");
      render();
      const answerCode = await peer.joinWithOffer(code);
      el.signalIo.value = answerCode;
      try {
        await navigator.clipboard.writeText(answerCode);
      } catch {
        // Clipboard permission optional
      }
      showToast(t("toastAnswerReady"));
      render();
    } catch (err) {
      resetPeer();
      showToast(err.message);
      render();
    }
  });

  el.btnConfirmAnswer.addEventListener("click", async () => {
    const code = el.signalIo.value.trim();
    if (!code) {
      showToast(t("toastNeedCode"));
      return;
    }
    try {
      await peer.acceptHostAnswer(code);
    } catch (err) {
      showToast(err.message);
    }
  });

  el.btnDisconnect.addEventListener("click", () => {
    resetPeer();
    showToast(t("toastDisconnected"));
    render();
  });

  el.btnCopyCode.addEventListener("click", async () => {
    const code = el.signalIo.value.trim();
    if (!code) return;
    try {
      await navigator.clipboard.writeText(code);
      showToast(t("toastCopied"));
    } catch {
      el.signalIo.select();
      document.execCommand("copy");
      showToast(t("toastCopied"));
    }
  });

  el.btnPasteCode.addEventListener("click", async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (text) {
        el.signalIo.value = text.trim();
        showToast(t("toastPasted"));
      }
    } catch {
      el.signalIo.focus();
    }
  });

  el.btnClearCode.addEventListener("click", () => {
    el.signalIo.value = "";
  });

  // Nickname inputs
  el.p1Name.addEventListener("change", () => {
    state.p1Name = el.p1Name.value.trim().slice(0, 12) || "玩家 1";
    persistState();
    if (playMode === "lan" && lanRole === "host") broadcastState("sync");
    render();
  });

  el.p2Name.addEventListener("change", () => {
    state.p2Name = el.p2Name.value.trim().slice(0, 12) || "玩家 2";
    persistState();
    if (playMode === "lan" && lanRole === "guest") {
      peer?.send({ type: "name-change", name: state.p2Name });
    }
    render();
  });

  // Betting & Next Round
  el.btnBetSmall.addEventListener("click", () => handlePlayerPick("small"));
  el.btnBetBig.addEventListener("click", () => handlePlayerPick("big"));
  el.btnNextRound.addEventListener("click", () => startNextRound(false));

  // Keyboard shortcuts for desktop players
  window.addEventListener("keydown", (ev) => {
    if (ev.target && ["INPUT", "TEXTAREA"].includes(ev.target.tagName)) return;
    if (ev.key.toLowerCase() === "s" && !el.btnBetSmall.disabled) {
      handlePlayerPick("small");
    } else if (ev.key.toLowerCase() === "b" && !el.btnBetBig.disabled) {
      handlePlayerPick("big");
    } else if ((ev.key === "Enter" || ev.key === " ") && state.phase === "revealed") {
      ev.preventDefault();
      startNextRound(false);
    }
  });

  // Save Export / Import / Reset
  el.btnExport.addEventListener("click", () => {
    const blob = new Blob([storage.exportJSON({ ...state, history: state.history })], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `dice-high-low-${playMode}-save.json`;
    a.click();
    URL.revokeObjectURL(url);
    showToast(t("toastExported"));
  });

  el.inputImport.addEventListener("change", async (ev) => {
    const file = ev.target.files?.[0];
    if (!file) return;
    try {
      const imported = storage.parseImportJSON(await file.text());
      state = {
        ...createDefaultState(),
        round: Math.max(1, Number(imported.round) || 1),
        p1Name: imported.p1Name || state.p1Name,
        p2Name: imported.p2Name || state.p2Name,
        p1Score: Math.max(0, Number(imported.p1Score) || 0),
        p2Score: Math.max(0, Number(imported.p2Score) || 0),
        p1Streak: Math.max(0, Number(imported.p1Streak) || 0),
        p2Streak: Math.max(0, Number(imported.p2Streak) || 0),
        dice: Array.isArray(imported.dice) && imported.dice.length === 3 ? imported.dice : [3, 4, 5],
        history: Array.isArray(imported.history) ? imported.history.slice(0, MAX_HISTORY) : [],
      };
      persistState();
      renderDice(state.dice);
      if (playMode === "lan" && lanRole === "host") broadcastState("sync");
      showToast(t("toastImported"));
      render();
    } catch (err) {
      showToast(err.message);
    } finally {
      ev.target.value = "";
    }
  });

  el.btnReset.addEventListener("click", () => {
    if (!window.confirm(t("resetConfirm"))) return;
    const p1 = state.p1Name;
    const p2 = state.p2Name;
    state = createDefaultState();
    state.p1Name = p1;
    state.p2Name = p2;
    localMyPick = null;
    persistState();
    renderDice(state.dice);
    if (playMode === "lan" && lanRole === "host") broadcastState("sync");
    showToast(t("toastReset"));
    render();
  });
}

async function init() {
  const repoId = await resolveRepoId("./game.manifest.json");
  storage = new RepoStorage(repoId, SCHEMA_VERSION);
  loadSavedState();
  renderDice(state.dice);
  bindEvents();
  render();
}

init();
