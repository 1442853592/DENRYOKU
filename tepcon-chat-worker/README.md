# Tepcon Chat Worker（Cloudflare Workers AI・無料枠対応）

GitHub Pages上の電力需給監視画面からCloudflare Workers AIを呼び出すテプコン用バックエンドです。OpenAI APIキーは不要です。AIモデルは `@cf/zai-org/glm-4.7-flash` を使用します。

## 1. Cloudflareへデプロイ

Cloudflareアカウントにログインし、Node.jsが使える環境でリポジトリを取得して、このフォルダーへ移動します。

```bash
cd tepcon-chat-worker
npx wrangler login
npx wrangler deploy
```

このフォルダーの `wrangler.toml` にはWorkers AI binding（`AI`）と接続元制限を設定済みです。初回デプロイ後、次の形式のURLが発行されます。

`https://tepcon-chat.<あなたのCloudflareサブドメイン>.workers.dev`

チャットの接続先は末尾に `/api/chat` を付けます。

## 2. 無料枠

Cloudflare Workers AIにはFreeプランで1日10,000 Neuronsの無料割当があります。無料割当を超えた場合、Freeプランではその日の追加実行が失敗します。日次上限・利用可能モデル・料金は変更される場合があるため、Cloudflareダッシュボードで確認してください。

公式料金：https://developers.cloudflare.com/workers-ai/platform/pricing/

## 3. テプコンで接続

1. 公開されたWorkerのURLに `/api/chat` を付けます。
2. 電力需給監視サイトでテプコンのチャットを開き、歯車（⚙）を押します。
3. 「AI接続先（Cloudflare Worker URL）」にURLを貼り付け、「接続先を保存」を押します。
4. 接続状態が「Cloudflare Workers AI接続済み」になれば利用できます。

例：`https://tepcon-chat.example.workers.dev/api/chat`

## 4. セキュリティ・データ連携

- OpenAI APIキーやCloudflare APIトークンをブラウザ・GitHubへ保存しません。
- CORSで `https://1442853592.github.io` からのアクセスだけを許可します。
- チャット送信時に公開JSONから需給実績、広域予備率、翌々日予備率、インバランス価格、太陽光出力制御見通しを取得し、Workerへ渡します。
- データが取得できない場合は欠損として扱い、AIに値を推測させない指示を付けています。

## 5. 動作確認

Worker URLの `/api/chat` をブラウザで開き、`{"ok":true,"provider":"Cloudflare Workers AI",...}` が返ることを確認してください。続いてサイトのテプコンから質問を送信してください。
