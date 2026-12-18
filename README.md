# Gironza（AI討論アプリ）

役割を決めたAI同士に議論させるアプリです。

| | |
|---|---|
| アプリ | https://gironza.vercel.app/ |
| 作品ページ | https://hiromu-works.vercel.app/P03.html （操作できるデモと、使い方・仕組みの説明） |
| 作り方 | 何を作るかと、できたものの確認は自分で受け持ち、設計・実装は生成AIに依頼しました。 |
| このリポジトリ | 公開用コピーです。履歴は1つのコミットにまとめています。 |

## 2つのモード

ひとつのビルドが2つのモードを持ちます。

| 開き方 | モード | 中身 |
|---|---|---|
| `https://<デプロイ先>/` | アプリ | 空の端末データから始まり、最初にチュートリアルが出ます。モデル選び、自分の API キー（接続テスト付き）、AI による議題・参加者・人物の補完・アイコン画像・介入のアイデア・まとめ、Wikipedia の肖像、手動進行、履歴、書き出し・読み込み、リセット。ホーム画面に追加できます（PWA）。 |
| `https://<デプロイ先>/?mode=demo` | デモ | AIに送らずに試せる版。サンプルの議題3つと登場人物、上の帯、「デモ用アカウント」。同じタブの中では `sessionStorage` の `app-mode=demo` で覚えます。 |

- `?mode=` にほかの値（例 `?mode=app`）を付けて開くと、同じタブでもアプリに戻ります。
- 保存場所は分かれています。デモは `localStorage` のキーが `demo:` で始まり、IndexedDB は `keyval-store-demo` を使います。アプリは元のキー名（`debate_state` など、IndexedDB は `keyval-store`）のままです。
- サービスワーカーとインストールの案内はアプリのときだけです。
- 作品ページには、アプリそのもの（`?mode=demo` なし）を埋め込んでいます。

### AI の呼び先

- アプリで自分の API キーを登録した人: ブラウザから Gemini に直接（元のアプリと同じ）。
- キーが無い人: このアプリの `api/generate.js` を通して、入力を Cloudflare Workers AI に送ります。Cloudflare Workers AI の通常の処理では、入力と出力はリクエストの完了後に保存されず、学習にも使われません。最初に送る前に確認し、断った場合はAIを使う機能が止まります（設定の「AIの使い方」で変えられます）。アバター画像の検索では参加者の名前を Wikipedia に送ります。
- デモ: 発言、まとめ、提案、アイコンはブラウザ内のサンプルデータで応答します。

`api/generate.js` は、アプリ自身が使う形の生成（テキストと人物アイコン）だけを通し、入力の大きさ・出力の長さ・回数に上限をかけます。課金の要るモデルを指定されたときは無料の既定モデルに置き換えます。

## 環境変数

| 名前 | どこで | 用途 |
|---|---|---|
| `CLOUDFLARE_ACCOUNT_ID` | Vercel の環境変数（サーバーだけ） | Workers AI を使う Cloudflare アカウントの ID。 |
| `CLOUDFLARE_AI_TOKEN` | Vercel の環境変数（サーバーだけ） | Workers AI を呼び出す API トークン。どちらかが無いと、キーの無い人には AI が「いま使えません」と表示されます。 |
| `VITE_SUPABASE_URL` | Vercel の環境変数（ビルド時に画面へ入る） | ログインと同期に使う Supabase プロジェクトの URL。 |
| `VITE_SUPABASE_ANON_KEY` | Vercel の環境変数（ビルド時に画面へ入る） | 同じプロジェクトの Publishable / anon key。公開されても、下の行単位のアクセス制御の中でしか使えません。2つのどちらかが無いと、設定の「ログインと同期」は「準備中」と出て、今までどおり端末にだけ保存します。 |

## ログインと同期（任意）

ログインしなくても全部使えます。ログインすると、議論の履歴・保存した参加者・追加したジャンル（バックアップのファイルと同じ3つ）を、アカウントのほかの端末と同期します。APIキーと「話者ごとのAI」の接続は送りません。ログインは Google と GitHub です。

準備は Supabase で一度だけ: `supabase/schema.sql` を SQL Editor で実行し（表 `p03_state` と、本人しか読み書きできない行単位のアクセス制御）、Authentication → URL Configuration の Redirect URLs に配信先を足し、Authentication → Providers で Google と GitHub を有効にします。

端末の中の保存先は、ログインしていないときと、アカウントごとに分かれています（`src/storage.ts` の `setAccountScope`）。同じブラウザでアカウントを切り替えても、前のアカウントやログイン前のデータが別のアカウントへ送られることはありません。ログイン前のデータは、本人が設定で「このアカウントに移す」を選んだときだけ移します。ログアウトすると、まだ送れていない変更を送ってから、そのアカウントの分を端末から消し、ログインしていないときのデータに戻ります。

起動するとき、ログイン中なら先にそのアカウントのクラウドの分を端末に取り込みます。そのあとの変更は数秒後に送ります。ほかの端末が先に保存していたときは両方を合わせて保存し、「再読み込みすると表示されます」と出します。`tests/cloud-accounts.test.mjs` が、別のアカウントには移らないことと、同じアカウントの別の端末には届くことを、行単位の制御をまねた偽の Supabase で確かめます。

値は `.env.example` を写して `.env.local` に書きます（リポジトリには入れません）。

## Vercel

- Framework Preset: Vite
- Build Command: `npm run build`
- Output Directory: `dist`
- Install Command: `npm ci`
- `api/generate.js` は Node の関数として自動で配備されます（`vercel.json` で最大 30 秒）。

## 手元で

```sh
npm ci
npm run lint    # 型チェック
npm test        # api の入力チェックのテスト
npm run build
npx vite preview   # http://localhost:4173/ と http://localhost:4173/?mode=demo
```

`npm run dev` では `api/` は動きません。キーの無い AI を手元で試すときは `vercel dev` を使います。
