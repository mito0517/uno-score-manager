'use strict';

// ========== Constants ==========
const STORAGE_KEY = 'uno-score-manager-v1';
const ROUNDS_PER_GAME = 10;
const MIN_PLAYERS = 2;
const MAX_PLAYERS = 8;

// ========== Storage ==========
function loadData() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    return {
      players: Array.isArray(parsed.players) ? parsed.players : [],
      games: Array.isArray(parsed.games) ? parsed.games : [],
      currentGame: parsed.currentGame || null,
    };
  } catch {
    return { players: [], games: [], currentGame: null };
  }
}

const state = loadData();

function persist() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
}

// ========== Utils ==========
function uid() {
  return Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
}

function fmtDate(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  const pad = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}/${pad(d.getMonth() + 1)}/${pad(d.getDate())} ` +
    `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
  ));
}

function getPlayer(id) {
  return state.players.find(p => p.id === id);
}

function playerName(id) {
  const p = getPlayer(id);
  return p ? p.name : '(削除済み)';
}

// ========== Player management ==========
function addPlayer(name) {
  name = String(name || '').trim();
  if (!name) throw new Error('名前を入力してください');
  if (name.length > 30) throw new Error('名前は30文字以内で入力してください');
  if (state.players.some(p => p.name === name)) {
    throw new Error('同じ名前のプレイヤーが既にいます');
  }
  const player = { id: uid(), name, createdAt: new Date().toISOString() };
  state.players.push(player);
  persist();
  return player;
}

function deletePlayer(id) {
  state.players = state.players.filter(p => p.id !== id);
  persist();
}

// ========== Game ==========
function startGame(playerIds, scoringMode) {
  if (playerIds.length < MIN_PLAYERS || playerIds.length > MAX_PLAYERS) {
    throw new Error(`プレイヤーは${MIN_PLAYERS}〜${MAX_PLAYERS}人で開始してください`);
  }
  state.currentGame = {
    id: uid(),
    startedAt: new Date().toISOString(),
    finishedAt: null,
    playerIds: [...playerIds],
    scoringMode: scoringMode === 'low-wins' ? 'low-wins' : 'high-wins',
    rounds: [],
  };
  persist();
}

function recordRound(scoresMap) {
  const game = state.currentGame;
  if (!game) throw new Error('進行中のゲームがありません');
  if (game.rounds.length >= ROUNDS_PER_GAME) {
    throw new Error('既に10ラウンド完了しています');
  }
  const scores = {};
  for (const pid of game.playerIds) {
    const v = scoresMap[pid];
    if (!Number.isFinite(v)) {
      throw new Error('すべてのプレイヤーの点数を数値で入力してください');
    }
    scores[pid] = v;
  }
  game.rounds.push({
    roundNumber: game.rounds.length + 1,
    scores,
    recordedAt: new Date().toISOString(),
  });
  if (game.rounds.length >= ROUNDS_PER_GAME) {
    game.finishedAt = new Date().toISOString();
    state.games.push(game);
    const finished = state.currentGame;
    state.currentGame = null;
    persist();
    return { finished: true, game: finished };
  }
  persist();
  return { finished: false };
}

function editRound(roundIndex, scoresMap) {
  const game = state.currentGame;
  if (!game) throw new Error('進行中のゲームがありません');
  if (!Number.isInteger(roundIndex) ||
      roundIndex < 0 || roundIndex >= game.rounds.length) {
    throw new Error('対象のラウンドが見つかりません');
  }
  const scores = {};
  for (const pid of game.playerIds) {
    const v = scoresMap[pid];
    if (!Number.isFinite(v)) {
      throw new Error('すべてのプレイヤーの点数を数値で入力してください');
    }
    scores[pid] = v;
  }
  game.rounds[roundIndex] = {
    ...game.rounds[roundIndex],
    scores,
    editedAt: new Date().toISOString(),
  };
  persist();
}

function abandonGame() {
  state.currentGame = null;
  persist();
}

function deleteGame(id) {
  state.games = state.games.filter(g => g.id !== id);
  persist();
}

// ========== Export / Import ==========
const EXPORT_VERSION = 1;

function buildExportPayload() {
  return {
    version: EXPORT_VERSION,
    exportedAt: new Date().toISOString(),
    players: state.players,
    games: state.games,
    // 進行中ゲームは含めない（取込側で扱いが曖昧になるため）
  };
}

function exportData() {
  const payload = buildExportPayload();
  const json = JSON.stringify(payload, null, 2);
  const blob = new Blob([json], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const d = new Date();
  const pad = n => String(n).padStart(2, '0');
  const stamp = `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}` +
    `-${pad(d.getHours())}${pad(d.getMinutes())}`;
  const a = document.createElement('a');
  a.href = url;
  a.download = `uno-data-${stamp}.json`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 500);
}

function validateImported(data) {
  if (!data || typeof data !== 'object') return 'JSONの形式が不正です';
  if (!Array.isArray(data.players)) return 'players配列がありません';
  if (!Array.isArray(data.games)) return 'games配列がありません';
  for (const p of data.players) {
    if (!p || typeof p.id !== 'string' || typeof p.name !== 'string') {
      return 'プレイヤーデータが不正です';
    }
  }
  for (const g of data.games) {
    if (!g || typeof g.id !== 'string' ||
      !Array.isArray(g.playerIds) || !Array.isArray(g.rounds)) {
      return 'ゲームデータが不正です';
    }
  }
  return null;
}

function mergeImport(data) {
  const existingIds = new Set(state.players.map(p => p.id));
  const existingNames = new Set(state.players.map(p => p.name));
  let addedPlayers = 0;
  for (const p of data.players) {
    if (existingIds.has(p.id)) continue;
    let name = p.name;
    if (existingNames.has(name)) {
      let n = 2;
      while (existingNames.has(`${p.name} (${n})`)) n++;
      name = `${p.name} (${n})`;
    }
    state.players.push({ ...p, name });
    existingIds.add(p.id);
    existingNames.add(name);
    addedPlayers++;
  }

  const existingGameIds = new Set(state.games.map(g => g.id));
  let addedGames = 0;
  for (const g of data.games) {
    if (existingGameIds.has(g.id)) continue;
    state.games.push(g);
    existingGameIds.add(g.id);
    addedGames++;
  }

  persist();
  return { addedPlayers, addedGames };
}

function resetAllData() {
  state.players = [];
  state.games = [];
  state.currentGame = null;
  persist();
}

function totalsForGame(game) {
  const totals = {};
  for (const pid of game.playerIds) totals[pid] = 0;
  for (const r of game.rounds) {
    for (const pid of game.playerIds) {
      totals[pid] += Number(r.scores[pid]) || 0;
    }
  }
  return totals;
}

function rankingForGame(game) {
  const totals = totalsForGame(game);
  const entries = game.playerIds.map(pid => ({ pid, total: totals[pid] }));
  if (game.scoringMode === 'low-wins') {
    entries.sort((a, b) => a.total - b.total);
  } else {
    entries.sort((a, b) => b.total - a.total);
  }
  let rank = 1;
  return entries.map((e, i) => {
    if (i > 0 && e.total !== entries[i - 1].total) rank = i + 1;
    return { ...e, rank };
  });
}

function winnersOf(game) {
  return rankingForGame(game).filter(r => r.rank === 1).map(r => r.pid);
}

// ========== Stats ==========
function statsForPlayer(pid) {
  const games = state.games.filter(g => g.playerIds.includes(pid));
  const out = {
    gameCount: games.length,
    winCount: 0,
    totalPoints: 0,
    roundCount: 0,
    bestRound: null,
    worstRound: null,
    bestGameTotal: null,
    worstGameTotal: null,
    placementCounts: {},
  };
  for (const g of games) {
    const ranking = rankingForGame(g);
    const me = ranking.find(r => r.pid === pid);
    if (!me) continue;
    if (me.rank === 1) out.winCount++;
    out.placementCounts[me.rank] = (out.placementCounts[me.rank] || 0) + 1;
    if (out.bestGameTotal === null || me.total < out.bestGameTotal) out.bestGameTotal = me.total;
    if (out.worstGameTotal === null || me.total > out.worstGameTotal) out.worstGameTotal = me.total;
    for (const r of g.rounds) {
      const s = Number(r.scores[pid]);
      if (!Number.isFinite(s)) continue;
      out.totalPoints += s;
      out.roundCount++;
      if (out.bestRound === null || s < out.bestRound) out.bestRound = s;
      if (out.worstRound === null || s > out.worstRound) out.worstRound = s;
    }
  }
  out.avgPerRound = out.roundCount ? out.totalPoints / out.roundCount : 0;
  out.avgPerGame = out.gameCount ? out.totalPoints / out.gameCount : 0;
  out.winRate = out.gameCount ? out.winCount / out.gameCount : 0;
  return out;
}

// ========== UI ==========
const appEl = document.getElementById('app');
const navEl = document.getElementById('nav');

let currentView = 'home';
let viewParams = {};

function navigate(view, params = {}) {
  currentView = view;
  viewParams = params;
  render();
  window.scrollTo(0, 0);
}

function renderNav() {
  const items = [
    { view: 'home', label: 'ホーム' },
    { view: 'players', label: 'プレイヤー' },
    { view: 'history', label: '履歴' },
    { view: 'stats', label: '統計' },
  ];
  navEl.innerHTML = items.map(it =>
    `<button data-view="${it.view}" class="${currentView === it.view ? 'active' : ''}">${it.label}</button>`
  ).join('');
  navEl.querySelectorAll('button').forEach(btn => {
    btn.addEventListener('click', () => navigate(btn.dataset.view));
  });
}

function render() {
  renderNav();
  switch (currentView) {
    case 'home': return renderHome();
    case 'players': return renderPlayers();
    case 'newGame': return renderNewGame();
    case 'play': return renderPlay();
    case 'result': return renderResult();
    case 'history': return renderHistory();
    case 'gameDetail': return renderGameDetail();
    case 'stats': return renderStats();
    case 'playerStat': return renderPlayerStat();
    default: return renderHome();
  }
}

// ----- Home -----
function renderHome() {
  const inProgress = state.currentGame;
  let html = `<div class="card"><h2>ホーム</h2>`;
  if (inProgress) {
    html += `
      <div class="banner">
        進行中のゲームがあります（${inProgress.rounds.length} / ${ROUNDS_PER_GAME} ラウンド完了）
      </div>
      <div class="row">
        <button class="primary" id="resume">続きをプレイ</button>
        <button class="danger" id="abandon">中断（破棄）</button>
      </div>
    `;
  } else {
    html += `
      <p>UNOのスコアを記録・管理します。1ゲーム = 10ラウンド、2〜8人でプレイ可能。</p>
      <div class="row"><button class="primary" id="new">新しいゲームを始める</button></div>
    `;
  }
  html += `</div>
    <div class="card">
      <h2>メニュー</h2>
      <div class="row">
        <button class="secondary" data-go="players">プレイヤー管理</button>
        <button class="secondary" data-go="history">ゲーム履歴</button>
        <button class="secondary" data-go="stats">プレイヤー統計</button>
      </div>
    </div>
    <div class="card">
      <h2>データのエクスポート / インポート</h2>
      <p class="muted">
        現在のデータをJSONファイルとして書き出し、別端末で取り込めます。
        Googleドライブ等を経由した端末間共有を想定。
        インポートはマージ方式（IDが同じプレイヤー/ゲームは重複追加されません。
        進行中のゲームは書き出されません）。
      </p>
      <div class="row">
        <button class="secondary" id="export-btn">エクスポート</button>
        <button class="secondary" id="import-btn">インポート</button>
        <input type="file" id="import-file" accept="application/json,.json" hidden>
      </div>
      <hr class="sep">
      <div class="row">
        <button class="danger" id="reset-btn">全データを削除</button>
      </div>
    </div>
  `;
  appEl.innerHTML = html;
  appEl.querySelector('#new')?.addEventListener('click', () => navigate('newGame'));
  appEl.querySelector('#resume')?.addEventListener('click', () => navigate('play'));
  appEl.querySelector('#abandon')?.addEventListener('click', () => {
    if (confirm('進行中のゲームを破棄しますか？\n（履歴には残りません）')) {
      abandonGame();
      render();
    }
  });
  setupDataManagement();
  appEl.querySelectorAll('[data-go]').forEach(b =>
    b.addEventListener('click', () => navigate(b.dataset.go))
  );
}

function setupDataManagement() {
  const exportBtn = appEl.querySelector('#export-btn');
  const importBtn = appEl.querySelector('#import-btn');
  const fileInput = appEl.querySelector('#import-file');
  const resetBtn = appEl.querySelector('#reset-btn');

  exportBtn.addEventListener('click', () => {
    if (state.players.length === 0 && state.games.length === 0) {
      alert('エクスポートできるデータがありません');
      return;
    }
    try {
      exportData();
    } catch (err) {
      alert('エクスポートに失敗しました: ' + err.message);
    }
  });

  importBtn.addEventListener('click', () => fileInput.click());

  fileInput.addEventListener('change', e => {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const data = JSON.parse(reader.result);
        const errMsg = validateImported(data);
        if (errMsg) {
          alert('インポート失敗: ' + errMsg);
          return;
        }
        const ok = confirm(
          `ファイル: ${file.name}\n` +
          `プレイヤー: ${data.players.length}件\n` +
          `ゲーム: ${data.games.length}件\n\n` +
          `現在のデータにマージします。よろしいですか？`
        );
        if (!ok) return;
        const result = mergeImport(data);
        alert(
          `インポート完了\n` +
          `追加プレイヤー: ${result.addedPlayers}件\n` +
          `追加ゲーム: ${result.addedGames}件`
        );
        render();
      } catch {
        alert('インポート失敗: JSONの解析に失敗しました');
      } finally {
        e.target.value = '';
      }
    };
    reader.onerror = () => alert('ファイルの読み込みに失敗しました');
    reader.readAsText(file);
  });

  resetBtn.addEventListener('click', () => {
    const hasData = state.players.length > 0 || state.games.length > 0 || state.currentGame;
    if (!hasData) {
      alert('削除できるデータがありません');
      return;
    }
    if (!confirm(
      'すべてのデータ（プレイヤー・ゲーム履歴・進行中ゲーム）を削除します。\n' +
      '本当によろしいですか？\nこの操作は取り消せません。'
    )) return;
    if (!confirm('もう一度確認します。本当にすべて削除しますか？')) return;
    resetAllData();
    render();
  });
}

// ----- Players -----
function renderPlayers() {
  let html = `
    <div class="card">
      <h2>プレイヤー登録</h2>
      <form id="add-form" class="row">
        <input type="text" id="new-player-name" placeholder="プレイヤー名" maxlength="30" required>
        <button class="primary" type="submit">追加</button>
      </form>
      <div class="error" id="add-error"></div>
    </div>
    <div class="card">
      <h2>登録済みプレイヤー（${state.players.length}人）</h2>
  `;
  if (state.players.length === 0) {
    html += `<div class="empty">プレイヤーが登録されていません</div>`;
  } else {
    html += `<table>
      <thead><tr><th>名前</th><th>登録日</th><th></th></tr></thead><tbody>`;
    for (const p of state.players) {
      html += `<tr>
        <td>${esc(p.name)}</td>
        <td class="muted">${fmtDate(p.createdAt)}</td>
        <td><button class="danger" data-del="${p.id}">削除</button></td>
      </tr>`;
    }
    html += `</tbody></table>`;
  }
  html += `</div>`;
  appEl.innerHTML = html;

  appEl.querySelector('#add-form').addEventListener('submit', e => {
    e.preventDefault();
    const input = appEl.querySelector('#new-player-name');
    const errEl = appEl.querySelector('#add-error');
    errEl.textContent = '';
    try {
      addPlayer(input.value);
      render();
    } catch (err) {
      errEl.textContent = err.message;
    }
  });
  appEl.querySelectorAll('[data-del]').forEach(btn => {
    btn.addEventListener('click', () => {
      const p = getPlayer(btn.dataset.del);
      if (!p) return;
      if (confirm(`「${p.name}」を削除しますか？\n過去のゲーム記録には「(削除済み)」と表示されます。`)) {
        deletePlayer(btn.dataset.del);
        render();
      }
    });
  });
}

// ----- New Game -----
function renderNewGame() {
  if (state.currentGame) {
    appEl.innerHTML = `<div class="card">
      <div class="banner">既に進行中のゲームがあります。</div>
      <div class="row"><button class="primary" id="goto-play">続きをプレイ</button></div>
    </div>`;
    appEl.querySelector('#goto-play').addEventListener('click', () => navigate('play'));
    return;
  }
  const selected = viewParams.selected instanceof Set ? viewParams.selected : new Set();

  let html = `
    <div class="card">
      <h2>新しいゲームを始める</h2>
      <p>参加プレイヤーを ${MIN_PLAYERS}〜${MAX_PLAYERS}人 選んでください
        （現在: <strong>${selected.size}</strong>人）</p>
  `;
  if (state.players.length > 0) {
    html += `<div class="player-grid">`;
    for (const p of state.players) {
      const sel = selected.has(p.id);
      html += `<div class="player-card ${sel ? 'selected' : ''}" data-pid="${p.id}">
        ${esc(p.name)}
      </div>`;
    }
    html += `</div>`;
  } else {
    html += `<div class="empty">登録済みプレイヤーがいません。下のフォームから追加してください。</div>`;
  }
  html += `
      <h3>新規プレイヤーを追加</h3>
      <form id="quick-add" class="row">
        <input type="text" id="quick-name" placeholder="新規プレイヤー名" maxlength="30">
        <button class="secondary" type="submit">追加して選択</button>
      </form>
      <div class="error" id="quick-error"></div>

      <h3>得点ルール</h3>
      <div class="rule-hint">
        各ラウンド、勝者は1人。勝者はプラス点、その他は0以下の点数。<br>
        勝者の点数 = 負けた人の点数の合計の符号反転（1ラウンドの合計は必ず0点）。
      </div>

      <hr class="sep">
      <div class="row">
        <button class="primary" id="start-btn"
          ${selected.size < MIN_PLAYERS || selected.size > MAX_PLAYERS ? 'disabled' : ''}>
          ゲーム開始
        </button>
        <button class="secondary" id="cancel-btn">キャンセル</button>
      </div>
      <div class="error" id="start-error"></div>
    </div>
  `;
  appEl.innerHTML = html;

  appEl.querySelectorAll('[data-pid]').forEach(card => {
    card.addEventListener('click', () => {
      const pid = card.dataset.pid;
      if (selected.has(pid)) {
        selected.delete(pid);
      } else {
        if (selected.size >= MAX_PLAYERS) {
          alert(`最大${MAX_PLAYERS}人までです`);
          return;
        }
        selected.add(pid);
      }
      navigate('newGame', { selected });
    });
  });

  appEl.querySelector('#quick-add').addEventListener('submit', e => {
    e.preventDefault();
    const input = appEl.querySelector('#quick-name');
    const errEl = appEl.querySelector('#quick-error');
    errEl.textContent = '';
    try {
      const p = addPlayer(input.value);
      if (selected.size < MAX_PLAYERS) selected.add(p.id);
      navigate('newGame', { selected });
    } catch (err) {
      errEl.textContent = err.message;
    }
  });

  appEl.querySelector('#cancel-btn').addEventListener('click', () => navigate('home'));
  appEl.querySelector('#start-btn').addEventListener('click', () => {
    const errEl = appEl.querySelector('#start-error');
    errEl.textContent = '';
    try {
      startGame([...selected], 'high-wins');
      navigate('play');
    } catch (err) {
      errEl.textContent = err.message;
    }
  });
}

// ----- Play -----
function detectWinnerPid(round, playerIds) {
  let bestPid = playerIds[0];
  let bestScore = -Infinity;
  for (const pid of playerIds) {
    const s = Number(round.scores[pid]);
    if (Number.isFinite(s) && s > bestScore) {
      bestScore = s;
      bestPid = pid;
    }
  }
  return bestPid;
}

function renderPlay() {
  const game = state.currentGame;
  if (!game) {
    navigate('home');
    return;
  }
  const rawIdx = viewParams.editingRoundIndex;
  const editingIdx =
    Number.isInteger(rawIdx) && rawIdx >= 0 && rawIdx < game.rounds.length
      ? rawIdx : null;

  const totals = totalsForGame(game);
  const completed = game.rounds.length;
  const nextRoundNum = completed + 1;
  const isFinalRound = nextRoundNum === ROUNDS_PER_GAME;

  let html = `
    <div class="card">
      <h2>ゲーム進行中（ラウンド ${nextRoundNum} / ${ROUNDS_PER_GAME}）</h2>
      <div class="muted">
        ${game.scoringMode === 'high-wins' ? '高得点が勝ち' : '低得点が勝ち'}
        ・ 開始: ${fmtDate(game.startedAt)}
      </div>
    </div>

    <div class="card">
      <div class="card-head">
        <h3>累計スコア</h3>
        <button class="secondary" id="big-score-btn" type="button">大画面で表示</button>
      </div>
      <table>
        <thead><tr><th>プレイヤー</th><th>合計</th></tr></thead>
        <tbody>
  `;
  for (const pid of game.playerIds) {
    html += `<tr><td>${esc(playerName(pid))}</td><td>${totals[pid]}</td></tr>`;
  }
  html += `</tbody></table></div>`;

  if (game.rounds.length > 0) {
    html += `<div class="card"><h3>これまでのラウンド</h3>${
      roundsTable(game, { editable: editingIdx === null })
    }</div>`;
  }

  if (editingIdx !== null) {
    const round = game.rounds[editingIdx];
    const winnerPid = detectWinnerPid(round, game.playerIds);
    html += `
      <div class="card">
        <h3>ラウンド ${round.roundNumber} の点数を修正</h3>
        <div class="rule-hint">
          勝者を1人選択し、負けた人の失点（0以上）を入力してください。<br>
          勝者の点数は自動計算されます（1ラウンド合計は0点）。
        </div>
        <form id="round-form">
          <table>
            <thead><tr><th class="center">勝者</th><th>プレイヤー</th><th>失点</th></tr></thead>
            <tbody>
    `;
    for (const pid of game.playerIds) {
      const isWinner = pid === winnerPid;
      const stored = Number(round.scores[pid]);
      const initial = isWinner ? 0 : Math.abs(Number.isFinite(stored) ? stored : 0);
      html += `<tr data-row="${pid}">
        <td class="center">
          <input type="radio" name="winner" value="${pid}" ${isWinner ? 'checked' : ''}>
        </td>
        <td>${esc(playerName(pid))}</td>
        <td><input type="number" class="score-input" data-pid="${pid}"
          step="any" min="0" inputmode="numeric" value="${initial}"></td>
      </tr>`;
    }
    html += `
            </tbody>
          </table>
          <div class="row" style="margin-top: 1rem;">
            <button class="primary" type="submit">修正を保存</button>
            <button class="secondary" type="button" id="cancel-edit-btn">キャンセル</button>
          </div>
          <div class="error" id="round-error"></div>
        </form>
      </div>
    `;
  } else {
    html += `
      <div class="card">
        <h3>ラウンド ${nextRoundNum} の点数を入力</h3>
        <div class="rule-hint">
          勝者を1人選択し、負けた人の失点（0以上）を入力してください。<br>
          勝者の点数は自動計算されます（1ラウンド合計は0点）。
        </div>
        <form id="round-form">
          <table>
            <thead><tr><th class="center">勝者</th><th>プレイヤー</th><th>失点</th></tr></thead>
            <tbody>
    `;
    for (let i = 0; i < game.playerIds.length; i++) {
      const pid = game.playerIds[i];
      html += `<tr data-row="${pid}">
        <td class="center">
          <input type="radio" name="winner" value="${pid}" ${i === 0 ? 'checked' : ''}>
        </td>
        <td>${esc(playerName(pid))}</td>
        <td><input type="number" class="score-input" data-pid="${pid}"
          step="any" min="0" inputmode="numeric" value="0"></td>
      </tr>`;
    }
    html += `
            </tbody>
          </table>
          <div class="row" style="margin-top: 1rem;">
            <button class="primary" type="submit">
              ${isFinalRound ? '記録して結果へ' : '次のラウンドへ'}
            </button>
            <button class="danger" type="button" id="abandon-btn">ゲームを中断</button>
          </div>
          <div class="error" id="round-error"></div>
        </form>
      </div>
    `;
  }
  appEl.innerHTML = html;

  setupRoundForm(game, { editingIndex: editingIdx });
  appEl.querySelectorAll('[data-edit-round]').forEach(btn => {
    btn.addEventListener('click', () => {
      navigate('play', { editingRoundIndex: Number(btn.dataset.editRound) });
    });
  });
  appEl.querySelector('#cancel-edit-btn')?.addEventListener('click', () => {
    navigate('play');
  });
  appEl.querySelector('#abandon-btn')?.addEventListener('click', () => {
    if (confirm('ゲームを中断して破棄しますか？\n途中までの記録は履歴に残りません。')) {
      abandonGame();
      navigate('home');
    }
  });
  appEl.querySelector('#big-score-btn').addEventListener('click', showBigScoreOverlay);
}

function setupRoundForm(game, opts = {}) {
  const editingIdx = Number.isInteger(opts.editingIndex) ? opts.editingIndex : null;
  const form = appEl.querySelector('#round-form');
  const radios = Array.from(form.querySelectorAll('input[name="winner"]'));
  const inputs = {};
  for (const pid of game.playerIds) {
    inputs[pid] = form.querySelector(`input[data-pid="${pid}"]`);
  }

  const getWinner = () => radios.find(r => r.checked)?.value || null;

  function recompute() {
    const winnerPid = getWinner();
    if (!winnerPid) return;
    let sum = 0;
    let valid = true;
    for (const pid of game.playerIds) {
      if (pid === winnerPid) continue;
      const v = Number(inputs[pid].value);
      if (!Number.isFinite(v)) { valid = false; break; }
      sum += v;
    }
    inputs[winnerPid].value = valid ? String(sum) : '';
  }

  let prevWinner = getWinner();
  function applyWinner() {
    const winnerPid = getWinner();
    if (prevWinner && prevWinner !== winnerPid && inputs[prevWinner]) {
      inputs[prevWinner].value = '0';
    }
    for (const pid of game.playerIds) {
      const isWinner = pid === winnerPid;
      inputs[pid].disabled = isWinner;
      inputs[pid].classList.toggle('winner-auto', isWinner);
      const row = form.querySelector(`tr[data-row="${pid}"]`);
      row.classList.toggle('winner-row', isWinner);
    }
    prevWinner = winnerPid;
    recompute();
  }

  radios.forEach(r => r.addEventListener('change', applyWinner));
  for (const pid of game.playerIds) {
    inputs[pid].addEventListener('input', () => {
      if (pid !== getWinner()) recompute();
    });
    inputs[pid].addEventListener('focus', () => inputs[pid].select());
  }

  form.addEventListener('submit', e => {
    e.preventDefault();
    const errEl = appEl.querySelector('#round-error');
    errEl.textContent = '';
    const winnerPid = getWinner();
    if (!winnerPid) {
      errEl.textContent = '勝者を選択してください';
      return;
    }
    const map = {};
    let loserSum = 0;
    for (const pid of game.playerIds) {
      if (pid === winnerPid) continue;
      const raw = inputs[pid].value.trim();
      const v = raw === '' ? NaN : Number(raw);
      if (!Number.isFinite(v)) {
        errEl.textContent = `${playerName(pid)} の失点を数値で入力してください`;
        return;
      }
      if (v < 0) {
        errEl.textContent = `${playerName(pid)} の失点は 0 以上にしてください`;
        return;
      }
      map[pid] = -v;
      loserSum += v;
    }
    map[winnerPid] = loserSum;

    try {
      if (editingIdx !== null) {
        editRound(editingIdx, map);
        navigate('play');
      } else {
        const result = recordRound(map);
        if (result.finished) {
          navigate('result', { gameId: result.game.id });
        } else {
          render();
        }
      }
    } catch (err) {
      errEl.textContent = err.message;
    }
  });

  applyWinner();
  // フォーカスは勝者以外の最初の入力欄へ
  const firstLoserPid = game.playerIds.find(pid => pid !== getWinner());
  if (firstLoserPid) inputs[firstLoserPid].focus();
}

function showBigScoreOverlay() {
  const game = state.currentGame;
  if (!game) return;
  const ranking = rankingForGame(game);

  const overlay = document.createElement('div');
  overlay.className = 'big-score-overlay';
  overlay.innerHTML = `
    <div class="big-score-header">
      <h2>累計スコア</h2>
      <button class="big-score-close" type="button">閉じる</button>
    </div>
    <div class="big-score-list">
      ${ranking.map(r => `
        <div class="big-score-row big-rank-${r.rank}">
          <div class="big-rank">${r.rank}</div>
          <div class="big-name">${esc(playerName(r.pid))}</div>
          <div class="big-total">${r.total}</div>
        </div>
      `).join('')}
    </div>
    <div class="big-score-footer">
      ${game.rounds.length} / ${ROUNDS_PER_GAME} ラウンド完了 ・
      ${game.scoringMode === 'high-wins' ? '高得点が勝ち' : '低得点が勝ち'}
    </div>
  `;
  document.body.appendChild(overlay);

  const close = () => {
    overlay.remove();
    document.removeEventListener('keydown', onKey);
  };
  const onKey = (e) => { if (e.key === 'Escape') close(); };
  document.addEventListener('keydown', onKey);
  overlay.querySelector('.big-score-close').addEventListener('click', close);
}

// ----- Result -----
function renderResult() {
  const game = state.games.find(g => g.id === viewParams.gameId);
  if (!game) {
    navigate('home');
    return;
  }
  const ranking = rankingForGame(game);
  let html = `
    <div class="card">
      <h2>ゲーム結果</h2>
      <div class="muted">
        ${fmtDate(game.startedAt)} 〜 ${fmtDate(game.finishedAt)}<br>
        ${game.scoringMode === 'high-wins' ? '高得点が勝ち' : '低得点が勝ち'}
      </div>
    </div>
    <div class="card">
      <h3>順位</h3>
      <table>
        <thead><tr><th>順位</th><th>プレイヤー</th><th>合計</th></tr></thead>
        <tbody>
  `;
  for (const r of ranking) {
    const cls = r.rank <= 3 ? `rank-${r.rank}` : '';
    html += `<tr class="${cls}">
      <td>${r.rank}位</td>
      <td>${esc(playerName(r.pid))}</td>
      <td>${r.total}</td>
    </tr>`;
  }
  html += `</tbody></table></div>
    <div class="card">
      <h3>ラウンド詳細</h3>
      ${roundsTable(game)}
    </div>
    <div class="row">
      <button class="primary" id="home-btn">ホームへ</button>
      <button class="secondary" id="hist-btn">履歴を見る</button>
    </div>
  `;
  appEl.innerHTML = html;
  appEl.querySelector('#home-btn').addEventListener('click', () => navigate('home'));
  appEl.querySelector('#hist-btn').addEventListener('click', () => navigate('history'));
}

function roundsTable(game, { editable = false } = {}) {
  const totals = totalsForGame(game);
  let html = `<table>
    <thead><tr><th>R</th>
      ${game.playerIds.map(pid => `<th>${esc(playerName(pid))}</th>`).join('')}
      ${editable ? '<th></th>' : ''}
    </tr></thead><tbody>`;
  for (let i = 0; i < game.rounds.length; i++) {
    const r = game.rounds[i];
    html += `<tr><td>${r.roundNumber}</td>${
      game.playerIds.map(pid => `<td>${r.scores[pid] ?? ''}</td>`).join('')
    }${editable
      ? `<td><button class="secondary" data-edit-round="${i}" type="button">修正</button></td>`
      : ''}</tr>`;
  }
  html += `<tr class="totals-row"><td>合計</td>
    ${game.playerIds.map(pid => `<td>${totals[pid]}</td>`).join('')}
    ${editable ? '<td></td>' : ''}
  </tr></tbody></table>`;
  return html;
}

// ----- History -----
function renderHistory() {
  const games = [...state.games].sort((a, b) =>
    new Date(b.finishedAt || b.startedAt) - new Date(a.finishedAt || a.startedAt)
  );
  let html = `<div class="card"><h2>ゲーム履歴（${games.length}件）</h2>`;
  if (games.length === 0) {
    html += `<div class="empty">まだゲーム履歴がありません</div>`;
  } else {
    html += `<table>
      <thead><tr><th>日時</th><th>プレイヤー</th><th>勝者</th><th></th></tr></thead><tbody>`;
    for (const g of games) {
      const winners = winnersOf(g).map(playerName).join('・');
      html += `<tr>
        <td class="muted">${fmtDate(g.finishedAt || g.startedAt)}</td>
        <td>${g.playerIds.map(pid =>
          `<span class="tag">${esc(playerName(pid))}</span>`
        ).join('')}</td>
        <td><strong>${esc(winners)}</strong></td>
        <td>
          <button class="secondary" data-detail="${g.id}">詳細</button>
          <button class="danger" data-delg="${g.id}">削除</button>
        </td>
      </tr>`;
    }
    html += `</tbody></table>`;
  }
  html += `</div>`;
  appEl.innerHTML = html;
  appEl.querySelectorAll('[data-detail]').forEach(b =>
    b.addEventListener('click', () => navigate('gameDetail', { gameId: b.dataset.detail }))
  );
  appEl.querySelectorAll('[data-delg]').forEach(b =>
    b.addEventListener('click', () => {
      if (confirm('このゲーム記録を削除しますか？')) {
        deleteGame(b.dataset.delg);
        render();
      }
    })
  );
}

// ----- Game Detail -----
function renderGameDetail() {
  const game = state.games.find(g => g.id === viewParams.gameId);
  if (!game) {
    navigate('history');
    return;
  }
  const ranking = rankingForGame(game);
  let html = `
    <div class="card">
      <h2>ゲーム詳細</h2>
      <div class="muted">
        開始: ${fmtDate(game.startedAt)}<br>
        終了: ${fmtDate(game.finishedAt)}<br>
        ${game.scoringMode === 'high-wins' ? '高得点が勝ち' : '低得点が勝ち'}
      </div>
    </div>
    <div class="card">
      <h3>順位</h3>
      <table>
        <thead><tr><th>順位</th><th>プレイヤー</th><th>合計</th></tr></thead>
        <tbody>
  `;
  for (const r of ranking) {
    const cls = r.rank <= 3 ? `rank-${r.rank}` : '';
    html += `<tr class="${cls}">
      <td>${r.rank}位</td>
      <td>${esc(playerName(r.pid))}</td>
      <td>${r.total}</td>
    </tr>`;
  }
  html += `</tbody></table></div>
    <div class="card"><h3>ラウンド詳細</h3>${roundsTable(game)}</div>
    <div class="row"><button class="secondary" id="back">履歴に戻る</button></div>
  `;
  appEl.innerHTML = html;
  appEl.querySelector('#back').addEventListener('click', () => navigate('history'));
}

// ----- Stats -----
function renderStats() {
  let html = `<div class="card"><h2>プレイヤー統計</h2>`;
  if (state.players.length === 0) {
    html += `<div class="empty">プレイヤーが登録されていません</div>`;
  } else if (state.games.length === 0) {
    html += `<div class="empty">まだゲーム記録がありません</div>`;
  } else {
    const rows = state.players
      .map(p => ({ p, s: statsForPlayer(p.id) }))
      .filter(r => r.s.gameCount > 0)
      .sort((a, b) => b.s.winRate - a.s.winRate || b.s.gameCount - a.s.gameCount);
    if (rows.length === 0) {
      html += `<div class="empty">対象プレイヤーの記録がまだありません</div>`;
    } else {
      html += `<table>
        <thead><tr>
          <th>プレイヤー</th>
          <th>ゲーム数</th>
          <th>勝利</th>
          <th>勝率</th>
          <th>平均/ゲーム</th>
          <th>平均/ラウンド</th>
          <th></th>
        </tr></thead><tbody>`;
      for (const { p, s } of rows) {
        html += `<tr>
          <td>${esc(p.name)}</td>
          <td>${s.gameCount}</td>
          <td>${s.winCount}</td>
          <td>${(s.winRate * 100).toFixed(1)}%</td>
          <td>${s.avgPerGame.toFixed(1)}</td>
          <td>${s.avgPerRound.toFixed(1)}</td>
          <td><button class="secondary" data-pstat="${p.id}">詳細</button></td>
        </tr>`;
      }
      html += `</tbody></table>`;
    }
  }
  html += `</div>`;
  appEl.innerHTML = html;
  appEl.querySelectorAll('[data-pstat]').forEach(b =>
    b.addEventListener('click', () => navigate('playerStat', { playerId: b.dataset.pstat }))
  );
}

// ----- Player Stat -----
function renderPlayerStat() {
  const p = getPlayer(viewParams.playerId);
  if (!p) { navigate('stats'); return; }
  const s = statsForPlayer(p.id);
  let html = `
    <div class="card">
      <h2>${esc(p.name)} の成績</h2>
      <table>
        <tr><th>参加ゲーム数</th><td>${s.gameCount}</td></tr>
        <tr><th>勝利数</th><td>${s.winCount}</td></tr>
        <tr><th>勝率</th><td>${(s.winRate * 100).toFixed(1)}%</td></tr>
        <tr><th>総得点</th><td>${s.totalPoints}</td></tr>
        <tr><th>平均得点（ゲームあたり）</th><td>${s.avgPerGame.toFixed(2)}</td></tr>
        <tr><th>平均得点（ラウンドあたり）</th><td>${s.avgPerRound.toFixed(2)}</td></tr>
        <tr><th>1ラウンド最高点</th><td>${s.bestRound ?? '-'}</td></tr>
        <tr><th>1ラウンド最低点</th><td>${s.worstRound ?? '-'}</td></tr>
        <tr><th>1ゲーム最高合計</th><td>${s.bestGameTotal ?? '-'}</td></tr>
        <tr><th>1ゲーム最低合計</th><td>${s.worstGameTotal ?? '-'}</td></tr>
      </table>
    </div>
  `;

  const placements = Object.keys(s.placementCounts).map(Number).sort((a, b) => a - b);
  if (placements.length > 0) {
    html += `<div class="card"><h3>順位の内訳</h3><table>
      <thead><tr><th>順位</th><th>回数</th></tr></thead><tbody>`;
    for (const r of placements) {
      html += `<tr><td>${r}位</td><td>${s.placementCounts[r]}回</td></tr>`;
    }
    html += `</tbody></table></div>`;
  }

  const games = state.games
    .filter(g => g.playerIds.includes(p.id))
    .sort((a, b) => new Date(b.finishedAt || b.startedAt) - new Date(a.finishedAt || a.startedAt));
  if (games.length > 0) {
    html += `<div class="card"><h3>参加したゲーム</h3><table>
      <thead><tr><th>日時</th><th>順位</th><th>合計</th><th></th></tr></thead><tbody>`;
    for (const g of games) {
      const ranking = rankingForGame(g);
      const me = ranking.find(r => r.pid === p.id);
      html += `<tr>
        <td class="muted">${fmtDate(g.finishedAt || g.startedAt)}</td>
        <td>${me ? me.rank + '位' : '-'}</td>
        <td>${me ? me.total : '-'}</td>
        <td><button class="secondary" data-detail="${g.id}">詳細</button></td>
      </tr>`;
    }
    html += `</tbody></table></div>`;
  }

  html += `<div class="row"><button class="secondary" id="back">統計に戻る</button></div>`;
  appEl.innerHTML = html;
  appEl.querySelector('#back').addEventListener('click', () => navigate('stats'));
  appEl.querySelectorAll('[data-detail]').forEach(b =>
    b.addEventListener('click', () => navigate('gameDetail', { gameId: b.dataset.detail }))
  );
}

// ========== Boot ==========
render();
