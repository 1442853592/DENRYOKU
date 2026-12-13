# 電力需給モニター 自動更新キット

東京電力パワーグリッドの公開CSVを GitHub Actions で30分ごとに取得し、
`data.json` を自動更新します。`index.html` はそのJSONを読み込んで表示します。

## ファイル構成
```
fetch_power.py                  # CSV取得→data.json生成
data.json                       # 生成物（初回は空。Actionsが作る）
index.html                      # 自動読込版の画面
.github/workflows/update.yml    # 30分ごとの定期実行
```

## セットアップ手順
1. GitHubで新しいリポジトリを作成（Public推奨）。
2. このフォルダの中身をそのままpushする。
   ```
   git init
   git add .
   git commit -m "init"
   git branch -M main
   git remote add origin https://github.com/<ユーザー>/<リポジトリ>.git
   git push -u origin main
   ```
3. リポジトリの Settings → Actions → General → Workflow permissions で
   **Read and write permissions** を選択して保存。
4. Actionsタブ →「Update power grid data」→ Run workflow で手動実行して動作確認。
5. Settings → Pages で Branch: main / root を選び公開。
   公開URL: `https://<ユーザー>.github.io/<リポジトリ>/`

## 仕組み
- Actionsが30分ごとに起動（cronはUTC基準。日本時間と9時間ずれる点に注意）。
- `fetch_power.py` が当日CSVを取得し、需要・供給力を `data.json` に整形。
- 差分があれば自動コミット＆push。
- `index.html` はページ表示時と30分ごとに `data.json` を再取得。

## カスタマイズ
- 対象エリア変更: `fetch_power.py` の `AREA` と `URL` を変更。
  他エリアは各一般送配電事業者の需給実績CSVに差し替え。
- 月次ファイルにしたい場合は `URL` を月別CSVのURLへ変更。
- 実行間隔は `.github/workflows/update.yml` の `cron` を変更。
  GitHub Actionsの最短間隔は5分、ただし負荷・無料枠に注意。

## 注意
- GitHub Actionsのスケジュールは混雑時に数分〜十数分遅延することがあります。
- 公開データの利用条件・更新頻度は各社の公表内容に従ってください。
- 本番運用では取得失敗時の通知（メール/Slack）追加を推奨します。
