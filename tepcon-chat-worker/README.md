# Tepcon Chat Worker

GitHub Pages上の電力需給監視画面からOpenAI Responses APIを呼び出すCloudflare Workerです。OpenAI APIキーはブラウザへ公開せず、Worker Secretとして保管します。

## 1. Workerをデプロイ
Cloudflare DashboardでWorkers & Pages → Create → Workerを作成し、\`src/index.js\`の内容を貼り付けてデプロイします。Wranglerを使う場合は、このフォルダーで \`npx wrangler deploy\` を実行します。

## 2. APIキーをSecretとして登録
\`\`\`bash
npx wrangler secret put OPENAI_API_KEY
\`\`\`
プロンプトにOpenAI Platformで発行したAPIキーを入力します。キーをHTML、JavaScript、GitHubへ書き込まないでください。

## 3. 接続元を制限
WorkerのVariablesに以下を設定します。
- \`ALLOWED_ORIGIN\` = \`https://1442853592.github.io\`
- \`OPENAI_MODEL\` = \`gpt-5.4-mini\`（任意。利用可能なモデルに変更可）

## 4. ダッシュボードで接続先を登録
Worker URLに \`/api/chat\` を付けたURLをテプコンの「✉ テプコンに相談」→「⚙」→「AI接続先」に入力して保存します。
例：\`https://your-worker.workers.dev/api/chat\`

## データ連携
チャット送信時に以下の公開JSONを読み込み、必要な範囲に絞ってWorkerへ渡します。
- \`data.json\`：9エリアの需給実績と取得鮮度
- \`occto_reserve.json\`：広域予備率・エリア別予備率
- \`occto_reserve_dayafter.json\`：翌々日の広域予備率
- \`imbalance_index.json\` と \`imbalance_data/YYYYMM.json\`：インバランス価格
- \`solar_outlook.json\`：太陽光出力制御見通し

取得できないデータは欠損のまま送信し、AIに推測させない指示を付けています。

## 注意
- GitHub Pages単体ではAPIキーを安全に隠せないため、Workerが必要です。
- OpenAI APIはChatGPTの月額プランとは別料金です。
- 公開ページ上の需給データのみをAIに送ります。APIキーや個人情報は送信しません。
