# 全国電力需給・広域予備率モニター

沖縄を除く全国9エリアの30分値と、OCCTOが公表する広域予備率を取得し、GitHub Pages上に表示するモニターです。

## 表示エリア

北海道、東北、東京、中部、北陸、関西、中国、四国、九州（沖縄は対象外）。

## 取得データとデータソース

### 1. エリア需要・発電実績

- 提供元：Japanese Electricity Market Data Hub
- データページ：[Regional Half-Hourly Demand and Generation Mix](https://japanesepower.org/downloadJapanesePowerMarketData.html)
- 9エリア別のCSVから需要、電源別発電実績、太陽光・風力出力制御などを取得。
- 元データの単位はMW。画面表示は万kWに換算。
- このデータは発電実績であり、供給力（発電可能な最大出力）ではありません。供給力・予備率を発電実績から推定しません。

### 2. 広域予備率（OCCTO公式）

- 提供元：電力広域的運営推進機関（OCCTO）
- 取得ページ：[広域予備率Web公表システム](https://web-kohyo.occto.or.jp/kks-web-public/)
- ダウンロード画面：[情報ダウンロード](https://web-kohyo.occto.or.jp/kks-web-public/download)
- 画面名：広域予備率情報表示（翌日・当日）
- 情報種別：広域予備率ブロック情報（翌日・当日）
- データ種別コード：`jhSybt=02`
- 取得先：OCCTO公式の `/kks-web-public/download/downloadCsv`。第三者の中継APIは使用しません。
- 対象日：取得実行日の日本時間当日。現在時刻以前の最新30分コマを画面に表示。
- 沖縄のブロック・エリアは表示対象外。

#### OCCTO CSVの列

公式操作マニュアルの「広域予備率ブロック情報（翌日・当日）」CSV出力項目に基づきます。

| No. | CSV項目 | 用途 |
|---:|---|---|
| 1 | 更新日時 | CSV先頭行のデータ更新日時 |
| 2 | 対象年月日 | データ対象日 |
| 3 | 時刻 | 30分コマ |
| 4 | ブロックNo | 広域ブロック番号 |
| 5 | エリア名 | ブロック構成エリア |
| 6 | 広域ブロック需要(MW) | ブロック需要 |
| 7 | 広域ブロック供給力(MW) | ブロック供給力 |
| 8 | 広域ブロック予備力(MW) | ブロック予備力 |
| 9 | 広域予備率(%) | 画面に表示するOCCTO公表値 |
| 10 | 広域使用率(%) | ブロック使用率 |
| 11 | エリア需要(MW) | エリア需要 |
| 12 | エリア供給力(MW) | エリア供給力 |
| 13 | エリア予備力(MW) | エリア予備力 |

CSVの実ファイル名はHTTP `Content-Disposition` ヘッダーから取得して `occto_reserve.json` に保存します。ヘッダーにファイル名がない場合は、情報種別と対象日から表示用ファイル名を生成し、その旨も記録します。画面の「取得元・ファイル情報」にページ名、情報種別、ファイル名、列名、OCCTO公表更新日時、取得時刻を表示します。

エリア別予備率はOCCTOのCSVにあるエリア需要・エリア予備力から参考値として算出します。広域予備率の表示値はCSVの「広域予備率(%)」をそのまま使用し、再計算しません。

参照マニュアル：[広域予備率Web公表システム 操作マニュアル（OCCTO公式PDF）](https://www.occto.or.jp/assets/various/occtosystem/manual/20260313_koikiyobiritsuwebkohyo.pdf)

## 自動更新

`.github/workflows/updata.yml` が5分ごとに実行します。

- 日本時間の5分間隔（`*/5 * * * *`）
- GitHub Actionsから手動実行可能
- パーサー自己テストと画面JavaScript構文チェック
- 9エリアの需要・発電実績CSVを取得
- OCCTO公式CSV（情報種別02）を取得・検証
- 取得失敗時は最大3回リトライ
- データに変更がある場合のみ `data.json` と `occto_reserve.json` をコミット
- 同時実行抑止とPush競合時の再試行

GitHub Actionsのスケジュールは5分間隔で設定していますが、GitHub側の混雑等により開始が遅れる場合があります。また、OCCTOの公表データ更新・画面反映にもタイムラグがあります。5分ごとの実行が5分ごとの新データ公表を意味するものではありません。

## ファイル構成

```
fetch_power.py                  # 9エリアの需要・発電実績取得
fetch_occto_reserve.py           # OCCTO公式広域予備率CSV取得
data.json                       # 9エリアの需給・発電データ
occto_reserve.json               # OCCTO広域予備率・取得元メタデータ
index.html                      # 全国モニター画面
.github/workflows/updata.yml    # 5分ごとの自動更新
```

## 手動テスト

Python 3.12以上で以下を実行できます。

```bash
python fetch_power.py --self-test
python fetch_occto_reserve.py --self-test
python fetch_power.py
python fetch_occto_reserve.py
```

GitHub Actionsに書き込み権限が必要です。Settings → Actions → General → Workflow permissions で `Read and write permissions` を有効にしてください。
