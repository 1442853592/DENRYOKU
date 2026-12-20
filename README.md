# 全国電力需給・発電実績モニター

沖縄を除く全国9エリアの30分値を取得し、電力需給モニター用の `data.json` を生成します。

## 対象エリア

- 北海道
- 東北
- 東京
- 中部
- 北陸
- 関西
- 中国
- 四国
- 九州

## 取得データ

- エリア需要
- 発電実績合計
- 電源別発電実績（原子力、火力、水力、地熱、バイオマス、太陽光、風力など）
- 太陽光・風力の出力制御実績
- エリア別の最終データ時刻

取得元のCSVはMW単位です。画面表示は `万kW` に変換しています（1 MW = 0.1 万kW）。

**注意：発電実績合計は供給力（発電可能な最大出力）ではありません。** このデータセットには供給力が含まれないため、供給力・予備率は未算出として表示します。発電実績を供給力として扱うことはしません。

## データソース

- [Japanese Electricity Market Data Hub – Regional Half-Hourly Demand and Generation Mix](https://japanesepower.org/downloadJapanesePowerMarketData.html)
- 同ページ掲載の9エリア別CSV（HokkaidoHalfHourlyData.csv など）

公開ページの説明では、各CSVは2024年初め以降の30分値を収録し、エリアごとに収録期間・最新時刻が異なる場合があります。データの更新頻度・提供可用性・正確性は配信元に依存します。画面上では各エリアの最終データ時刻を表示します。

取得元の案内には、情報提供目的であり商用利用を意図しない旨の免責が記載されています。商用利用や外部公開を行う前に、提供元の利用条件を確認してください。

## 自動更新

`.github/workflows/updata.yml` が次の処理を行います。

- 日本時間の毎時05分・35分に実行
- GitHub Actionsから手動実行可能
- 取得前に英語・日本語CSVのパーサー自己テスト
- 9エリアすべてのデータ取得とJSON検証
- 取得失敗時は最大3回リトライ
- データに変更がある場合のみ `data.json` をコミット
- 同時実行を抑止

## ファイル構成

```
fetch_power.py                  # 9エリアのCSV取得・共通形式への変換
data.json                       # 自動生成データ
index.html                      # 全国9エリアの監視画面
.github/workflows/updata.yml    # 自動更新ワークフロー
```

## 手動テスト

Python 3.12 以上で次を実行できます。

```bash
python fetch_power.py --self-test
python fetch_power.py
```

GitHub Actionsを手動実行する場合は、リポジトリの Actions → Update power grid data → Run workflow を選択してください。

GitHub Actionsに書き込み権限が必要です。Settings → Actions → General → Workflow permissions で `Read and write permissions` を有効にしてください。
