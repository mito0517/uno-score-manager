# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## プロジェクト概要

UNOの成績管理用シングルページWebアプリ。ビルドツール・依存ライブラリ・テストフレームワークなし、フレームワークなしのVanilla JS/HTML/CSS。

## 動作確認

ビルドコマンドはない。`index.html` をブラウザで直接開けば動作する。

```sh
node -c app.js   # 構文チェック（テストはこれだけ）
```

データは `localStorage` キー `uno-score-manager-v1` に保存。ブラウザの DevTools > Application > Local Storage で内容確認・クリアが可能。

## アーキテクチャ

### 状態管理
全状態は `app.js` の `state` オブジェクト（`{ players, games, currentGame }`）。**変更後は必ず `persist()` を呼ぶこと**（呼ばないと再読込で消える）。`loadData()` でモジュール初期化時にロード。

### ビュー切替
ルーター類は使わずグローバル変数 `currentView` + `render()` の switch ディスパッチ。画面遷移は `navigate('viewName', params)` で行い、`params` はそのビュー限定で `viewParams` 経由参照。

各 `renderXxx()` は HTML 文字列を組み立てて `appEl.innerHTML = html` で置換 → DOM が刷新されるので **イベントリスナーは毎レンダー後に再アタッチ必須**。ユーザ入力を HTML に埋め込むときは必ず `esc()` でエスケープ（プレイヤー名等）。

### ドメインルール（複数関数にまたがるので注意）
- 1ゲーム = `ROUNDS_PER_GAME` (=10) ラウンド固定、参加者 `MIN_PLAYERS`〜`MAX_PLAYERS` (=2〜8) 人
- **1ラウンドの点数合計は必ず 0**: 勝者1人がプラス点、他は 0 または負。勝者のスコアは `setupRoundForm()` 内で「負けた人の合計の符号反転」として自動計算され、`recordRound()` 提出時にマップに格納される
- `state.currentGame` は進行中ゲーム。`recordRound()` で 10 ラウンド目が記録された瞬間に自動で `finishedAt` を入れて `state.games` に push し `currentGame = null` になる（ここで初めて履歴扱い）
- 中断（`abandonGame()`）すると `currentGame` を破棄、履歴には残らない
- `scoringMode` は `rankingForGame()` のソート方向に使う。新規ゲームは常に `'high-wins'` をハードコード。`'low-wins'` は旧データ互換用に残しているだけで UI からは選択できない
- プレイヤー削除は論理削除をしない。`state.players` から除去するだけで、過去ゲームの `playerIds` には残り `playerName()` が `(削除済み)` を返す。統計関数 (`statsForPlayer`) は player ID ベースで集計するので削除済みプレイヤーの過去成績も計算可能
- 同名プレイヤー登録は `addPlayer()` で reject

### 集計関数
`totalsForGame` / `rankingForGame` / `winnersOf` / `statsForPlayer` は副作用なしの純粋関数。順位は同点を同順位扱いする競合ランキング (1, 2, 2, 4)。

### スタイル
`styles.css` は手書き。テーマ色は UNO 赤 `#d62828`。ダーク背景の全画面オーバーレイ（`.big-score-overlay`）はプレイ中の累計スコア大画面表示用で、`showBigScoreOverlay()` が動的に DOM 生成・Esc/閉じるボタンで除去する。

### エクスポート / インポート
ホーム画面のデータ管理セクションから JSON 書き出し・取り込み可能。エクスポート形式は `{ version, exportedAt, players, games }`（`currentGame` は意図的に除外）。`mergeImport()` は ID で重複排除、名前衝突時は `(2)` 等のサフィックスを自動付与。フォーマットを破壊的に変える場合は `EXPORT_VERSION` を上げ、`validateImported()` 側で旧バージョンを判別すること。

## コーディング上の注意

- 言語: UI 文字列・コメント・ユーザ向けメッセージはすべて日本語
- 数値入力欄: 負・小数も許容する場合は `step="any"`、損失点入力は `max="0"`
- ストレージスキーマを破壊的に変える場合は `STORAGE_KEY` のサフィックス (`-v1`) を上げて旧データと分離する
