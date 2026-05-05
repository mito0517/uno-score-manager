# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## プロジェクト概要

UNOの成績管理用シングルページWebアプリ。ビルドツール・依存ライブラリ・テストフレームワークなし、フレームワークなしのVanilla JS/HTML/CSS。

## 動作確認

ビルドコマンドもテストフレームワークもない。`index.html` をブラウザで直接開けば動作する（file:// でも可）。動作確認は手動。自動で走るチェックは構文チェックのみ:

```sh
node -c app.js   # 構文チェック（テスト相当はこれだけ）
```

データは `localStorage` キー `uno-score-manager-v1` に保存。ブラウザの DevTools > Application > Local Storage で内容確認・クリアが可能。

## デプロイ

GitHub Pages で公開中。

- **公開URL**: https://mito0517.github.io/uno-score-manager/
- **リポジトリ**: https://github.com/mito0517/uno-score-manager （public）
- **デプロイ方法**: `main` ブランチに push すれば GitHub Pages が自動で再ビルド・公開（通常1〜2分）。ビルド設定なし、リポジトリ直下を静的配信
- **想定運用**: 各端末で同じ公開URLをブラウザで開き、ホーム画面のJSONエクスポート/インポート機能（Googleドライブ等経由）でデータを共有。localStorage はオリジン単位で端末ごとに独立する

### ローカル git 設定の注意
このリポジトリのみ `user.email` をローカル設定で `188682876+mito0517@users.noreply.github.com`（GitHubのnoreply形式）に上書き済み。グローバル設定の実メールアドレスをそのまま使うと GitHub の email privacy 保護で push が拒否されるための回避策。**追加コミットを作る際もこのローカル設定をそのまま使うこと**（`git config user.email` を上書きしない）。グローバル設定には影響していないので他リポジトリでは通常のメールが使われる。

## アーキテクチャ

ソースは 3 ファイルのみ（`index.html` / `app.js` / `styles.css`）。`app.js` 単一ファイルにストレージ層・ドメインロジック・全ビューがまとまっており、`// ========== Storage / Game / UI ==========` 等のセクションコメントで区切られている。

### 状態管理
全状態は `app.js` の `state` オブジェクト（`{ players, games, currentGame }`）。**変更後は必ず `persist()` を呼ぶこと**（呼ばないと再読込で消える）。`loadData()` でモジュール初期化時にロード。

### ビュー切替
ルーター類は使わずグローバル変数 `currentView` + `render()` の switch ディスパッチ。画面遷移は `navigate('viewName', params)` で行い、`params` はそのビュー限定で `viewParams` 経由参照。

ビュー名は `home` / `players` / `newGame` / `play` / `result` / `history` / `gameDetail` / `stats` / `playerStat` の9種。新規ビューを追加する場合は `render()` の switch とナビ（`renderNav()`）両方を更新する。

各 `renderXxx()` は HTML 文字列を組み立てて `appEl.innerHTML = html` で置換 → DOM が刷新されるので **イベントリスナーは毎レンダー後に再アタッチ必須**。ユーザ入力を HTML に埋め込むときは必ず `esc()` でエスケープ（プレイヤー名等）。

### ドメインルール（複数関数にまたがるので注意）
- 1ゲーム = `ROUNDS_PER_GAME` (=10) ラウンド固定、参加者 `MIN_PLAYERS`〜`MAX_PLAYERS` (=2〜8) 人
- **1ラウンドの点数合計は必ず 0**: 勝者1人がプラス点、他は 0 または負。入力UIでは負けた人が **失点（0以上の正の数）** を入力し、勝者の点数は失点合計として自動計算される。`setupRoundForm()` の submit 時に負けた人の値を符号反転して `scoresMap` に格納（保存スキーマは従来どおり負数で固定）。勝者の格納値は失点合計のプラス値
- **過去ラウンドの修正**: 進行中ゲームに限り、`renderPlay()` のラウンド一覧に「修正」ボタンが出る。`viewParams.editingRoundIndex` を介して `editRound()` で当該ラウンドのスコアを上書きでき、上書き時に `editedAt` が付く。完了済みゲーム（`state.games`）の編集UIはない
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
- 数値入力欄: 負・小数も許容する場合は `step="any"`、ラウンド失点入力は `min="0"`（ユーザは正の数で失点を入力し、保存時に符号反転）
- ストレージスキーマを破壊的に変える場合は `STORAGE_KEY` のサフィックス (`-v1`) を上げて旧データと分離する
