# 全国電力需給・広域予備率モニター

GitHub Pagesで公開する、沖縄を除く全国9エリアの電力需給・広域予備率・インバランス料金の監視画面です。

公開サイト: https://1442853592.github.io/POWER-GRID-MONITOR/

## 表示エリア

北海道、東北、東京、中部、北陸、関西、中国、四国、九州（沖縄は対象外）。

## 取得データとデータソース

### 1. エリア需要・発電実績

- 提供元：北海道・東北・東京・中部・北陸・関西・中国・四国・九州の各一般送配電事業者
- 各エリアの公式でんき予報／需給実績ページから、公式CSVを直接取得します。
- 取得先・URLテンプレート・取得間隔は `fetch_official_power.py` にエリア別に定義しています。
- 東京・関西などの月別需給実績CSV、日付指定CSV、本日の電力使用状況CSV、九州の1時間値CSVをそれぞれ取得します。
- 5分・30分・1時間の元の実績間隔を維持し、共通の30分値や全国同時刻データに加工しません。
- CSVに含まれない電源別項目は null のまま保持し、他エリアの比率や推計で補いません。
- 公表供給力は `publishedSupply` に分離し、発電実績やOCCTO広域予備率の代用にしません。

### 1-1. 需要予測（独自参考予測）

- 取得・生成：`fetch_demand_history.py` と `fetch_demand_forecast.py`（本体は `demand_forecast_engine.py`）→ `demand_forecast.json`。9エリアの今後72時間を1時間単位で推定します。
- 直近の需要実績は `data.json` と `power_history/YYYYMM.json` から1時間中央値へ集約し、`demand_history/YYYYMM.json.gz` に圧縮して最大1095日保持します。
- 長期履歴はOCCTO旧系統情報サービスの「需要実績（日別）」を取得します。2016年4月以降の1時間値をエリア・年単位のCSVで取得し、`occto_demand_history/YYYYMM.json.gz` に保存します。OCCTOの公表値はMWなので、1時間値を平均MWとして扱い、予測モデル用の万kWへ10分の1に換算します。最近の `demand_history` と同じ時刻に値がある場合は、詳細な最近の公式エリア実績を優先し、OCCTO値で上書きしません。
- 初回の過去データ取得は `.github/workflows/backfill-occto-demand-history.yml` が1時間ごとに分割実行し、エリア×年の取得済み状態を `occto_demand_history/index.json` に保存して途中から再開します。現行OCCTO画面のエリア選択欄と日別需要の項目を使い、1エリア・1年単位で取得します。取得に失敗した要求は完了扱いにせず、次回に再試行します。OCCTOの画面・CSV仕様が変わった場合は取得を中断し、既存アーカイブを保持します。
- 灰田武史（2009）の構造を明示的に取り込み、24時刻それぞれの独立回帰で WE（日射・気温・湿度・先行72時間平均気温の気象成分）、DTW（月〜金の曜日別加法成分）、TR（年次トレンド）、DTH（土曜・日曜・祝日・特別期間の乗数）を分離します。加法形 `P_h=(WE_h+DTW_h+TR_h)×DTH_h` と乗法形 `P_h=(WE_h+DTW_h)×TR_h×DTH_h` の2方式を、学習期間内の時系列ホールドアウトで比較し、誤差の小さい形をエリア別に採用します。WEは気温・湿度・日射の多項式／Gaussian応答候補を使います。必要な学習件数に達しない時刻はカレンダーモデルへフォールバックします。
- 複数候補は (1)日種別・暦・季節性モデル、(2)24/168/336時間ラグモデル、(3)需要ラグ＋気象のリッジ回帰、(4)灰田式の時刻別回帰です。9エリア別に候補を比較し、予測先（1〜24・25〜48・49〜72時間）に加えて、通常・寒冷・高温・祝日の状態区分でも配分を切り替えるMixture-of-Experts型のゲートを設けます。状態区分ごとに検証誤差サンプルが48時間分未満の場合は条件別配分を作らず、全体または予測先別配分へ戻します。
- リッジ回帰には曜日・4時間帯の区分、暖房／冷房需要の非線形しきい値、直近24・72時間の平均気温、直近24時間とその前24時間の需要水準・変化、4時間帯別の暖房／冷房感応度を追加します。各説明変数は対象時刻より前の実績だけから作り、予測時は予測済み需要を順次ラグへ反映します。特徴量数に応じた最低学習件数と強めの正則化を適用し、履歴不足のときは回帰候補を無理に学習しません。
- 灰田式の24時刻別気象回帰は19個の気象説明変数に対し、各時刻で最低90件の学習観測（または特徴量数×4の大きい方）を要求します。短い履歴で過剰適合したモデルを「学習済み」と扱わず、件数未達は未学習としてカレンダー候補へフォールバックします。
- 直近のローリング検証誤差が長期平均との差を示した場合は、短期側のモデル配分を増やして分布変化へ適応します。予測先別・気象状態別の配分は、検証対象時刻の実績気象と候補別誤差から推定します。過去の検証foldだけを使って前向きに重みを評価し、未来のfoldを過去の予測へ流用しません。
- 過去気象はOpen-Meteo Historical Weather APIのERA5再解析から取得し、`weather_history_archive/YYYYMM.json.gz` に月別圧縮保存します。需要アーカイブと重なる期間（予測エンジンの上限4500日）を90日単位で取得し、直近再解析値も定期更新します。将来はOpen-Meteoの利用可能な数値予報モデルの中央値を使用し、モデル間の気温差は予測幅にも反映します。
- 検証は未来の需要実績を学習に混ぜない72時間ローリング方式です。履歴が1年を超えた場合は直近の複数週間だけでなく、過去約11か月に季節別の検証起点を配置し、季節をまたぐ予測誤差で候補モデルの重みを評価します。各foldのモデル配分は過去foldだけで学習し、予測区間の残差分位点も過去foldの予測残差だけで作って次のfoldで被覆率を測定します。MAE・RMSE・MAPE・sMAPE・WAPE・平均予測バイアス、カレンダー基準モデルに対するMAE改善率、予測先別誤差、90%目標の有限標本補正残差幅と外側foldでの実測被覆率を保存します。外側foldでアンサンブルが暦基準モデルを上回らない場合、実運用のモデル配分は暦基準モデルだけに安全フォールバックします。信頼度「高・中」の判定にも暦基準以上の精度を要求します。検証開始には最低17日・384時間値・直近14日75%以上の実績カバレッジが必要で、各72時間foldは3つの24時間帯それぞれ18点以上、合計3fold以上を満たさなければ「検証済み」にしません。時間依存・分布変化があるため90%被覆は保証されず、検証実績で実測値を常に表示します。
- 灰田式の加法／乗法トレンド比較は、ローリング検証fold内でも未来側の内側ホールドアウトに対して学習期間だけで選択します。履歴が短い場合は式の選択結果が不安定なので、その値も診断情報として表示します。
- 検証時の気象にはERA5の実現値を使うため、過去の検証値には当時の気象予報誤差が完全には再現されません。将来の実運用では気象予報のずれ、公表需要の欠測・修正も誤差要因になります。履歴日数と検証fold数の基準に達するまで信頼度は「低」のままです。
- 主な参考文献：
  - 灰田武史「日種別・日射量を考慮した時刻別回帰型トレンド調整項付き需要モデリングによる電力ロードカーブ予測手法」電気学会論文誌B, 129(12), 1477–1485 (2009), [DOI: 10.1541/ieejpes.129.1477](https://doi.org/10.1541/ieejpes.129.1477)
  - Qin et al., “Load forecasting under distribution shift: An online quantile ensembling approach”, Applied Energy (2025), [DOI: 10.1016/j.apenergy.2025.126812](https://doi.org/10.1016/j.apenergy.2025.126812)
  - Torres-Sánchez et al., “Short-Term Electricity Demand Forecasting: A Comparative Evaluation of Models Based on Performance Criteria and Future Research Directions”, Processes (2026), [DOI: 10.3390/pr14142265](https://doi.org/10.3390/pr14142265)
  - Hussain et al., “Short-Term Load Forecasting in Smart Distribution Networks: A Systematic Review of Data Analytics, Clustering Techniques, and Forecasting Models”, Energies (2026), [DOI: 10.3390/en19194571](https://doi.org/10.3390/en19194571)
- 気象データの出典は [Open-Meteo](https://open-meteo.com/) です。Open-Meteoの気象データには [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) の帰属表示を行います。
- この予測は独自の参考値であり、一般送配電事業者・OCCTOの公式需要予測ではありません。供給力・予備率・運用判断の公式値として使用しないでください。

### 1-2. 電源別発電実績・品質照合

- 取得・保存先：`fetch_generation_mix.py` → `generation_mix.json`、日別履歴は `generation_history/YYYY-MM-DD.json`。
- 北海道・東北・東京・中部・北陸・関西・中国・四国・九州の公式燃料別CSVを優先して照会し、公式値が取得できない場合や観測時刻が集約CSVより古い場合は、Japanese Electricity Market Data Hubの値へ切り替えます。採用した取得元と観測時刻は各レコードに保存します。
- 公式・代替ソースとも、観測時刻が異なる値を同じコマのように扱いません。発電内訳の鮮度は対象時刻から90分を基準に判定し、経過時間・取得時刻・公表更新時刻を分けて保持します。
- 東京・関西・中国の月別公式CSVは、生データの数値がMWであるため、万kWへ0.1倍して保存します。画面上の単位表示とCSVの元単位を混同しないよう、取得パーサーの既定単位をエリア別に設定しています。
- 修正前に保存した同3エリアの月別需給履歴も、出典・30分値・旧データであることを確認したうえで一度だけ0.1倍し、`unitNormalization` を記録します。新規取得済みの正規化データは再補正しません。
- 九州のCSVは30分コマを終了時刻で表すため、開始時刻へ30分戻して保存します。また、連系線の符号は他エリアとそろえるため反転します。
- 燃料別内訳と発電合計、火力合計と燃料別火力内訳を照合します。不一致は警告として残し、数値を自動補正しません。
- 需要との照合は同一エリア・同一対象時刻かつ同一の実績間隔の値だけで行います。5分値と30分値など異なる間隔は比較対象外にし、差が2.5%を超えた場合のみ要確認とします。異なる時間や間隔の値を補間して比較しません。
- 同一エリア・同一対象時刻の公表値が後日変わった場合は、変更前後の値と検知時刻を `revisionChanges` および日別履歴に保存します。公表元が修正前の値を提供しない場合、検知できるのはこのモニターが過去に取得・保存した値との差分に限られます。

### 2. 広域予備率（OCCTO公式）

- 提供元：電力広域的運営推進機関（OCCTO）
- [広域予備率Web公表システム](https://web-kohyo.occto.or.jp/kks-web-public/)
- [情報ダウンロード画面](https://web-kohyo.occto.or.jp/kks-web-public/download)
- 情報種別：広域予備率ブロック情報（翌日・当日）、データ種別コード `jhSybt=02`
- 取得先：OCCTO公式の `/kks-web-public/download/downloadCsv`。第三者の中継APIは使用しません。
- 対象日：取得実行日の日本時間当日。現在時刻以前の最新30分コマを表示します。
- 広域予備率履歴はブロック番号ではなく、北海道・東北・東京など構成エリア名を行見出しにして表示します。同一ブロックに属するエリアは同じ公表広域予備率になります。
- エリア別予備率は参考値として `エリア予備力(MW) ÷ エリア需要(MW) × 100` で算出します。広域予備率はOCCTO公表CSVの値をそのまま表示し、再計算しません。
- 沖縄のブロック・エリアは表示対象外です。
- 過去の02履歴は `.github/workflows/backfill-occto-reserve-history.yml` と `backfill_occto_reserve_history.py` で月単位に取得します。1回のCSV要求は31日以内に分割し、`occto_reserve_history/YYYY-MM-DD.json` の `sources.02` に保存します。取得済み月と失敗月を `backfill_02_state.json` に記録し、次回は未完了月から再開します。既存の `sources.05`（翌々日）履歴は上書きしません。
- 取得済み日付は広域予備率タブの「表示対象日」から選択できます。履歴索引だけを先に読み込み、選択した日付のJSONだけを遅延取得するため、全期間の履歴をブラウザーへ一括ダウンロードしません。
- 現行web-kohyoのCSVバックフィルは、公式ダウンロード画面の選択可能期間（前年度4月以降）に限定して実行します。1要求31日以内で月別取得し、全日・全10エリア・48コマ（1日480行）の完全性を検証します。2022〜2023年の過去分は旧「系統情報サービス」に別の公式CSV履歴があり、翌日断面は2020/08/12〜2023/11/06、翌々日断面は2022/03/31〜2023/12/10とマニュアルに記載されています。旧サービスの画面遷移・CSV取得手順を解析中で、現行web-kohyo APIへ旧期間を再試行しないよう分離しています。取得済みの実際の範囲は `backfill_02_state.json` と `occto_reserve_history/index.json` を正とします。

### 3. インバランス料金（ICS公式）

- 提供元：インバランス料金情報公表ウェブサイト（ICS）
- [インバランス料金グラフ](https://www.imbalanceprices-cs.jp/imbalance-graph)
- [WebAPI利用マニュアル](https://www.imbalanceprices-cs.jp/show/footer/webapi_manual.pdf)
- [システムマニュアル](https://www.imbalanceprices-cs.jp/show/footer/system_manual.pdf)
- 公式WebAPIの価格CSV（`price/{YYYYMM}`）と算定根拠CSV（`basis/{YYYYMM}`）を取得します。
- 余剰単価・不足単価は税抜円/kWh、インバランス量はkWhです。インバランス量は正が余剰、負が不足です。
- 日付、9エリア選択、選択エリアのみ表示、余剰・不足・インバランス量の表示切替、3時間単位の時間移動、30分コマの詳細表示に対応します。
- 2022年4月以降の月別データを保存し、当月・前月は定期的に更新します。過去月は取得済みデータをキャッシュし、月単位で再取得します。
- 画面起動時は索引JSONのみを取得し、選択した月のJSONだけを追加取得します。全期間の巨大なJSONを毎回ダウンロードしない構成です。
- ICS APIはCSV生成中に不完全なファイルを返す場合があります。最終行の `E` を確認し、不完全な場合は30秒間隔で最大5回まで再取得します。

## 自動更新

`.github/workflows/updata.yml` が5分間隔で実行します。広域予備率02の過去履歴は `.github/workflows/backfill-occto-reserve-history.yml` が時間分割で取得します。

- 9エリアの公式CSVをエリア別に取得・検証（実績間隔は元データを保持）
- OCCTO公式CSV（情報種別02）を取得・検証
- ICS公式WebAPIからインバランス価格・算定根拠を取得・検証
- Pythonパーサーの自己テストと画面JavaScriptの構文チェック
- データに変更がある場合のみJSONデータをコミット
- 同時実行を抑止し、Push競合時は再試行
- 手動実行はGitHub Actionsの `workflow_dispatch` から可能
- OCCTO需要過去履歴のバックフィルは専用ワークフローで時間分割して実行

ワークフローの実行間隔はデータ元の公表間隔とは異なります。エリア需給・OCCTO・ICSそれぞれの公表更新時刻に依存するため、5分ごとに新しい値が公表されるわけではありません。

## ファイル構成

```
index.html                       # 全国モニター画面
fetch_power.py                   # 9エリアの需要・発電実績取得
fetch_demand_history.py         # 長期需要実績の圧縮アーカイブ更新
fetch_demand_forecast.py         # 72時間需要予測の互換エントリーポイント
demand_forecast_engine.py       # 9エリア別モデル・ローリング検証・予測エンジン
demand_forecast.json             # エリア別1時間予測・検証誤差・予測幅
demand_history/YYYYMM.json.gz   # 時間別需要実績の月別圧縮アーカイブ（最大3年）
weather_history_archive/*.json.gz # ERA5の複数気象要素・月別圧縮アーカイブ
weather_history.json             # 気象履歴アーカイブの範囲・更新メタデータ
demand-forecast.js               # 需要予測タブのグラフ・一覧表示
demand-forecast.css              # 需要予測画面のレスポンシブUI
fetch_generation_mix.py          # 9エリアの電源別発電実績・品質照合
generation_mix.json              # 採用ソース・鮮度・品質・修正検知
generation_history/YYYY-MM-DD.json # 発電実績の日別履歴と修正履歴
fetch_occto_reserve.py           # OCCTO公式広域予備率CSV取得
backfill_occto_reserve_history.py # OCCTO 02広域予備率履歴の月別バックフィル
fetch_imbalance.py               # ICS公式インバランスCSV取得
data.json                        # 9エリアの需給・発電データ
occto_reserve.json                # OCCTO広域予備率・取得元メタデータ
imbalance_index.json              # 月別データの索引・更新情報
imbalance_data/YYYYMM.json        # 月別インバランス価格・量データ
.github/workflows/updata.yml     # 自動更新・検証ワークフロー
```

## 手動テスト

Python 3.12以上とNode.jsを使用します。OCCTO過去需要実績を実取得するときだけ `requests` が必要です（`pip install requests`）。

```bash
python fetch_power.py --self-test
python fetch_demand_history.py --self-test
python fetch_demand_forecast.py --self-test
python fetch_demand_history.py --self-test
python fetch_demand_forecast.py --self-test
python fetch_occto_reserve.py --self-test
python fetch_imbalance.py --self-test

python fetch_power.py
python fetch_occto_reserve.py
python fetch_imbalance.py

python - <<'PY'
import re
from pathlib import Path
html = Path('index.html').read_text(encoding='utf-8')
scripts = re.findall(r'<script[^>]*>(.*?)</script>', html, flags=re.S | re.I)
Path('/tmp/dashboard.js').write_text('\n'.join(scripts), encoding='utf-8')
PY
node --check /tmp/dashboard.js
```

GitHub Actionsにはデータファイルのコミット用に `contents: write` 権限が必要です。


## テプコン AI チャット（文字チャット）

テプコンの「チャット」ボタンから、監視画面の最新データを参照した質問ができます。GitHub Pagesは静的ホスティングのため、OpenAI APIキーを保護するCloudflare Workers等のバックエンドが別途必要です。

### 初回接続設定

1. Cloudflareにログインし、Workers & PagesでWorkerを新規作成します。
2. リポジトリの `worker/tepcon-chat.js` をWorkerのコードとして配置してデプロイします。
3. WorkerのSettings → Variables and Secretsで、Secret `OPENAI_API_KEY` にOpenAI APIキーを登録します。
4. 通常の環境変数 `TEPCON_ALLOWED_ORIGIN` に `https://1442853592.github.io` を設定します。必要に応じて `TEPCON_MODEL` を設定できます（既定値：`gpt-6.3-astra`）。
5. 発行されたWorker URLを `tepcon-chat-config.js` の `TEPCON_CHAT_API_URL` に設定してGitHubへコミットします。
6. Pagesの再デプロイ後、テプコンの「チャット」から接続を確認します。

APIキーはWorkerのSecretにのみ保存し、GitHubリポジトリやブラウザ側JavaScriptには記載しないでください。チャットは会話履歴をブラウザ内で保持し、APIリクエストごとに現在の需給・広域予備率・当日インバランス価格・太陽光抑制見通しの要約を送ります。Worker側ではResponses APIの `store:false` を指定します。

### 連携データ

- `data.json`：エリア別需要・発電実績と元データ更新時刻
- `occto_reserve.json`：エリア別・広域予備率
- `imbalance_index.json` と当月 `imbalance_data/YYYYMM.json`：当日インバランス価格
- `solar_outlook.json`：当日・翌日・翌々日の太陽光出力制御見通し

取得できない項目は推測で補わず、未取得・公表待ちとして回答するよう指示しています。




#### 気象庁・高解像度降水ナウキャスト
- 雨雲レーダーはYahoo!天気画面のスクレイピングではなく、気象庁の高解像度降水ナウキャストを直接参照します。
- 気象庁ページで利用される時刻一覧JSONとPNGタイルをブラウザーで取得し、選択エリアの代表地点を中心に地図表示します。安定保証された公開APIではなく、内部タイル経路の仕様変更時は気象庁公式ページへフォールバックします。
- 公式仕様は5分ごと更新、250m格子で30分先まで、35～60分先は1km格子です。
- 背景地図は国土地理院タイルを利用し、気象庁・国土地理院の出典を画面に表示します。

## 天気データの取得・外部APIについて

Yahoo!気象情報APIはClient ID（アプリケーションID）が必須で、取得対象は主に地点の降水強度（実測および60分先までの予測）です。ウェザーニュースWxTech Data APIもAPIキー認証が必要です。WxTechには30日間の無料トライアルがありますが、申込み・キー発行が必要です。APIキーなしでYahoo!天気／ウェザーニュースの独自データを直接取得する方式は採用しません。代わりに、気象庁の公式予報・警報、Open-Meteo経由の数値予報モデル、MET Norwayのデータを使用します。Yahoo!天気画面やウェザーニュース画面の無断スクレイピングは行いません。

## ホーム画面アプリ（PWA）

GitHub Pages の公開URLを iPhone の Safari で開き、共有メニューから「ホーム画面に追加」を選択すると、アプリのように起動できます。対応ブラウザーでは画面上部の「ホーム画面に追加」からインストール操作を開始できます。

オンライン時は最新データを取得し、オフライン時は端末に保存済みの画面・小容量データを表示します。広域予備率の大型JSONは容量負荷を避けるためオフライン保存の対象外です。

## 高度分析・需給リスク指数

高度分析センターでは、OCCTO広域予備率、インバランス価格、太陽光出力制御見通し、直近30分の需要変動、需給データの更新状態を横断して確認できます。

- 総合需給リスク指数は、上記の取得済みデータを重み付けした0〜100の独自参考値です。OCCTO等の公式指標、需給予測、運用指令ではありません。
- 取得できない指標は評価対象から除外し、評価材料が不足する場合は数値を表示しません。
- 太陽光出力制御見通しは「正常・公表遅延・取得失敗」を分け、古い値を正常扱いしないようにしています。
- 公表元の更新間隔が異なるため、同一時刻の全国一括評価ではありません。最終判断は各公式公表元で確認してください。

## データ鮮度と公式公表先

需給実績は各エリアの公式CSVを自動取得し、取得元URL・取得時刻・元データの公表更新時刻・対象時刻・実績間隔を分けて表示します。データ健全性パネルから各エリアの公式公表ページとCSVを直接開けます。取得失敗、公表待ち、更新遅延を区別します。


## パスワード付き全データ更新（Cloudflare Worker）

Webサイト上の「全データ更新」は、ブラウザー内にパスワードやGitHubトークンを保存せず、Cloudflare Workerで認証してからGitHub Actionsの `updata.yml` を起動します。

### 初回設定

1. Cloudflare Dashboard → Workers & Pages で新しいWorkerを作成します。
2. Cloudflare DashboardのStorage & databases → KVからKV namespaceを作成し、WorkerのBindingsで `UPDATE_RATE_LIMIT_KV` という名前のKV namespace bindingを追加します。
3. `worker/manual-update.js` の内容をWorkerのコードとして貼り付けてデプロイします。
4. Workerの Settings → Variables and Secrets に次を設定します。
   - Secret `UPDATE_PASSWORD_PBKDF2`: PBKDF2-SHA256のソルト・反復回数・派生キー
   - Secret `GITHUB_TOKEN`: 対象リポジトリだけに権限を絞ったFine-grained personal access token
   - Variable `GITHUB_OWNER`: `1442853592`
   - Variable `GITHUB_REPO`: `POWER-GRID-MONITOR`
   - Variable `GITHUB_WORKFLOW`: `updata.yml`
   - Variable `ALLOWED_ORIGIN`: `https://1442853592.github.io`
5. GitHub tokenは対象リポジトリに対する `Actions: Read and write` 権限を付けます。トークンはWorkerのSecretにのみ保存してください。
6. 管理用パスワードのPBKDF2情報は、ローカル端末で次のPythonコマンドを実行して作成し、結果だけをWorkerのSecretに登録します。入力したパスワード自体はコードやGitHubへ登録しません。 Cloudflare WorkersのPBKDF2は反復回数100000を超える設定を拒否するため、必ず100000回を使用してください。
   ```bash
   python -c 'import getpass,hashlib,secrets; p=getpass.getpass("更新パスワード: ").encode("utf-8"); s=secrets.token_bytes(24); n=100000; h=hashlib.pbkdf2_hmac("sha256",p,s,n,dklen=32); print(chr(36).join(["pbkdf2-sha256",str(n),s.hex(),h.hex()]))'
   ```
7. Workerの公開URLを `manual-update-config.js` の `PGM_UPDATE_GATEWAY_URL` に設定してGitHubへ反映します。例：`https://<worker-name>.<account>.workers.dev`
8. WorkerはIPアドレスごとに5分間で5回までの要求に制限します。CloudflareのRate Limitingルールも併用すると、さらに強固になります。KV bindingがない場合、Workerは更新要求を受け付けません。

#### 管理者システム管理センター

サイト内の「高度分析・監視 → データ・設定 → 管理者専用システム管理センター」は、Cloudflare Workerの `/admin-status` エンドポイントを使用します。管理用パスワードで認証した後、Workerの認証・KV・Workers AI BindingとGitHub Actionsの最新5件の状態を確認します。パスワード・GitHub Token・PBKDF2派生キーなどのSecret値はブラウザーへ返しません。

この機能を使うには、リポジトリの最新版 `worker/manual-update.js` をCloudflare Dashboardの対象Worker（`eit-manual-update`）へ再デプロイしてください。GitHub Pagesへの反映だけでは、Cloudflare上で稼働しているWorkerコードは自動更新されません。既存の `UPDATE_PASSWORD_PBKDF2`、`GITHUB_TOKEN`、`UPDATE_RATE_LIMIT_KV`、`GITHUB_OWNER`、`GITHUB_REPO`、`GITHUB_WORKFLOW`、`ALLOWED_ORIGIN` の設定値は変更不要です。

管理センターは状態確認専用です。取得元URL・GitHub Actionsの定期実行間隔・Worker Secrets・権限をブラウザーから変更する機能ではありません。これらは誤設定による全エリアの取得停止やSecret漏えいを避けるため、Cloudflare／GitHubの管理画面で変更します。

## テプコンAI（Cloudflare Workers AI）

テプコンのチャットパネルから、電力監視データについてだけでなく、日常生活・勉強・科学・歴史・語学・旅行・仕事・趣味・IT・プログラミング・文章作成・雑談など一般的な質問もできます。質問に関係するときだけ `tepcon_snapshot.json` の需給・OCCTO予備率・太陽光見通し・更新状態を参考にし、関係のない質問では電力データを無理に使いません。現在のWorkers AIモデルにはリアルタイムWeb検索機能がないため、最新ニュース・相場・価格・制度などは未確認であることを明示します。

初回のみCloudflareでWorkers AI Bindingを追加してください。

1. Cloudflare Dashboard → Workers & Pages → `eit-manual-update` → Settings → Bindings。
2. Productionを選択し、Add → Workers AIを選択。
3. Variable nameを `AI` に設定して追加。
4. Deployを実行。

使用モデル： `@cf/google/gemma-4-26b-a4b-it`。ブラウザにはAPIキーを置かず、Workerの `env.AI` Bindingから実行します。AI質問はIPごとに5分間12回までに制限します。

AIに送信するのは質問文、直近の会話履歴、公開監視データの要約です。パスワードやGitHubトークンは送信しません。回答は参考情報であり、公式運用判断の代わりにはなりません。

### セキュリティ上の注意

- パスワードそのものとGitHubトークンは、HTML・JavaScript・GitHubリポジトリへ絶対に記載しないでください。
- `UPDATE_PASSWORD_PBKDF2` と `GITHUB_TOKEN` はCloudflare WorkerのSecretとして管理します。
- `manual-update-config.js` に登録してよいのはWorkerの公開URLだけです。
- Workerが未設定の場合、画面は更新要求を送らず、設定未完了の案内を表示します。
- GitHub Actionsが要求を受け付けた時点で「受付」と表示します。データ取得・公開の完了とは区別してください。


## アクセシビリティとブラウザーテスト

- 文字サイズは4段階で切り替えでき、表の数値・セル内テキストにも反映します。
- 高コントラスト表示と、アニメーション・画面遷移の動きを抑える設定を利用できます。表示設定はブラウザー内に保存されます。
- 「本文へスキップ」で主要コンテンツへ移動できます。
- メイン画面タブはスクリーンリーダー向けの選択状態を提供し、左右矢印キー、Home、Endで移動できます。
- `.github/workflows/browser-smoke.yml` はPlaywright/Chromiumで、9画面の切り替え、キーボード操作、表示設定の保存、全国マップのエリア選択、未処理JavaScript例外を検査します。コード変更時・手動実行・毎日1回の定期実行で動作します。
- ブラウザーテストは実データの正しさや各公表元の稼働を保証するものではありません。データ取得検証は既存の更新ワークフローで別に実施します。
