/* Weather-assisted 72-hour demand forecast view. */
(() => {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const AREAS = ['北海道', '東北', '東京', '中部', '北陸', '関西', '中国', '四国', '九州'];
  const state = { payload: null, area: '東京', hours: 24, loading: false, lastLoad: 0, error: '' };
  const number = (value, digits = 1) => {
    const n = Number(value);
    return Number.isFinite(n) ? n.toLocaleString('ja-JP', {
      minimumFractionDigits: digits, maximumFractionDigits: digits
    }) : '—';
  };
  const stampLabel = (value) => {
    const text = String(value || '');
    const match = text.match(/^(\d{4})-(\d{2})-(\d{2})T?(\d{2}):(\d{2})/);
    return match ? match[2] + '/' + match[3] + ' ' + match[4] + ':' + match[5] : text || '—';
  };
  const setText = (id, value) => {
    const node = $(id);
    if (node) node.textContent = value == null ? '—' : String(value);
  };
  const currentArea = () => state.payload?.areas?.find((row) => row.area === state.area) || null;

  function showMessage(message, isError = false) {
    const node = $('dfStatus');
    if (!node) return;
    node.textContent = message;
    node.dataset.state = isError ? 'error' : 'normal';
  }

  function populateAreaSelect() {
    const select = $('dfAreaSelect');
    if (!select || !state.payload) return;
    const available = state.payload.areas.filter((row) => AREAS.includes(row.area));
    if (!available.some((row) => row.area === state.area)) {
      state.area = available.some((row) => row.area === '東京') ? '東京' : (available[0]?.area || '東京');
    }
    select.replaceChildren();
    available.forEach((row) => {
      const option = document.createElement('option');
      option.value = row.area;
      option.textContent = row.area;
      select.appendChild(option);
    });
    select.value = state.area;
  }

  function drawChart(historyRows, forecastRows) {
    const canvas = $('dfChart');
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const width = Math.max(300, Math.floor(rect.width || 600));
    const height = Math.max(220, Math.floor(rect.height || 300));
    const ratio = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.scale(ratio, ratio);
    ctx.clearRect(0, 0, width, height);

    const actual = Array.isArray(historyRows) ? historyRows : [];
    const forecasts = Array.isArray(forecastRows) ? forecastRows : [];
    canvas.dataset.historyPoints = String(actual.length);
    canvas.dataset.forecastPoints = String(forecasts.length);
    const points = [...actual, ...forecasts];
    const values = [
      ...actual.map((row) => Number(row.demand)),
      ...forecasts.flatMap((row) => [
        Number(row.predictedDemand), Number(row.lowerBound), Number(row.upperBound)
      ])
    ].filter(Number.isFinite);
    if (!values.length) {
      ctx.fillStyle = '#9bb0c4';
      ctx.font = '12px system-ui';
      ctx.fillText('予測データがありません', 16, 28);
      return;
    }
    const minValue = Math.max(0, Math.floor(Math.min(...values) * 0.94 / 10) * 10);
    const maxValue = Math.ceil(Math.max(...values) * 1.04 / 10) * 10;
    const span = Math.max(10, maxValue - minValue);
    const pad = { left: 58, right: 14, top: 16, bottom: 38 };
    const plotW = width - pad.left - pad.right;
    const x = (index) => pad.left + (points.length <= 1 ? 0 : (index / (points.length - 1)) * plotW);
    const y = (value) => pad.top + (1 - (value - minValue) / span) * (height - pad.top - pad.bottom);

    ctx.font = '10px system-ui';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    for (let tick = 0; tick <= 4; tick++) {
      const value = minValue + span * tick / 4;
      const yy = y(value);
      ctx.strokeStyle = 'rgba(148,166,186,.16)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(pad.left, yy);
      ctx.lineTo(width - pad.right, yy);
      ctx.stroke();
      ctx.fillStyle = '#95a9bd';
      ctx.fillText(number(value, 0), pad.left - 8, yy);
    }

    const labelsEvery = points.length <= 48 ? 6 : 12;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    points.forEach((row, index) => {
      if (index % labelsEvery !== 0 && index !== points.length - 1) return;
      const xx = x(index);
      ctx.strokeStyle = 'rgba(148,166,186,.10)';
      ctx.beginPath();
      ctx.moveTo(xx, pad.top);
      ctx.lineTo(xx, height - pad.bottom);
      ctx.stroke();
      ctx.fillStyle = '#95a9bd';
      ctx.fillText(stampLabel(row.time).replace(/^\d{2}\/\d{2} /, ''), xx, height - pad.bottom + 9);
    });

    const boundaryX = x(Math.max(0, actual.length - 0.5));
    if (actual.length && forecasts.length) {
      ctx.save();
      ctx.setLineDash([3, 4]);
      ctx.strokeStyle = 'rgba(148,166,186,.55)';
      ctx.beginPath();
      ctx.moveTo(boundaryX, pad.top);
      ctx.lineTo(boundaryX, height - pad.bottom);
      ctx.stroke();
      ctx.restore();
    }

    if (forecasts.length) {
      ctx.beginPath();
      forecasts.forEach((row, index) => {
        const value = Number(row.upperBound);
        if (!Number.isFinite(value)) return;
        const xx = x(actual.length + index), yy = y(value);
        if (index === 0) ctx.moveTo(xx, yy); else ctx.lineTo(xx, yy);
      });
      for (let index = forecasts.length - 1; index >= 0; index--) {
        const value = Number(forecasts[index].lowerBound);
        if (!Number.isFinite(value)) continue;
        ctx.lineTo(x(actual.length + index), y(value));
      }
      ctx.closePath();
      ctx.fillStyle = 'rgba(104,182,217,.16)';
      ctx.fill();
    }

    if (actual.length) {
      ctx.beginPath();
      actual.forEach((row, index) => {
        const value = Number(row.demand);
        if (!Number.isFinite(value)) return;
        const xx = x(index), yy = y(value);
        if (index === 0) ctx.moveTo(xx, yy); else ctx.lineTo(xx, yy);
      });
      ctx.strokeStyle = '#b7c6d8';
      ctx.lineWidth = 2;
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      ctx.setLineDash([5, 4]);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    if (forecasts.length) {
      ctx.beginPath();
      forecasts.forEach((row, index) => {
        const value = Number(row.predictedDemand);
        if (!Number.isFinite(value)) return;
        const xx = x(actual.length + index), yy = y(value);
        if (index === 0) ctx.moveTo(xx, yy); else ctx.lineTo(xx, yy);
      });
      ctx.strokeStyle = '#68b6d9';
      ctx.lineWidth = 2.5;
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      ctx.stroke();

      const peak = forecasts.reduce((best, row) =>
        !best || Number(row.predictedDemand) > Number(best.predictedDemand) ? row : best, null);
      if (peak) {
        const index = forecasts.indexOf(peak);
        ctx.beginPath();
        ctx.arc(x(actual.length + index), y(Number(peak.predictedDemand)), 4, 0, Math.PI * 2);
        ctx.fillStyle = '#e6f4ff';
        ctx.fill();
        ctx.strokeStyle = '#2c8bb6';
        ctx.lineWidth = 2;
        ctx.stroke();
      }
    }
  }

  function addCell(row, value, className = '') {
    const cell = document.createElement('td');
    if (className) cell.className = className;
    cell.textContent = value;
    row.appendChild(cell);
  }

  function renderTable(rows) {
    const body = $('dfRows');
    if (!body) return;
    body.replaceChildren();
    rows.forEach((item) => {
      const row = document.createElement('tr');
      addCell(row, stampLabel(item.time));
      addCell(row, number(item.predictedDemand), 'num');
      addCell(row, number(item.lowerBound), 'num');
      addCell(row, number(item.upperBound), 'num');
      addCell(row, item.temperature == null ? '—' : number(item.temperature) + '℃', 'num');
      addCell(row, item.precipitationProbability == null ? '—' : number(item.precipitationProbability, 0) + '%', 'num');
      addCell(row, item.weatherDisagreementC == null ? '—' : number(item.weatherDisagreementC, 1) + '℃', 'num');
      body.appendChild(row);
    });
    if (!rows.length) {
      const row = document.createElement('tr');
      const cell = document.createElement('td');
      cell.colSpan = 7;
      cell.textContent = '表示できる予測データがありません';
      row.appendChild(cell);
      body.appendChild(row);
    }
    setText('dfTableCount', rows.length + '時間');
  }

  function render() {
    if (!state.payload) return;
    populateAreaSelect();
    const area = currentArea();
    if (!area) return;
    const allRows = Array.isArray(area.forecasts) ? area.forecasts : [];
    const rows = allRows.slice(0, state.hours);
    const peak = rows.reduce((best, row) =>
      !best || Number(row.predictedDemand) > Number(best.predictedDemand) ? row : best, null);
    const low = rows.reduce((best, row) =>
      !best || Number(row.predictedDemand) < Number(best.predictedDemand) ? row : best, null);
    const validation = area.validation || {};
    const mape = validation.mape == null ? NaN : Number(validation.mape);
    const mae = validation.mae == null ? NaN : Number(validation.mae);
    const wape = validation.wape == null ? NaN : Number(validation.wape);
    const smape = validation.smape == null ? NaN : Number(validation.smape);
    const bias = validation.bias == null ? NaN : Number(validation.bias);
    const baselineSkill = validation.skillVsCalendarMaePercent == null ? NaN : Number(validation.skillVsCalendarMaePercent);
    const validationReason = validation.reason || '必要な履歴・検証foldが不足しています';
    const temperatures = rows.filter((row) => row.temperature != null).map((row) => Number(row.temperature)).filter(Number.isFinite);
    const humidities = rows.filter((row) => row.relativeHumidity != null).map((row) => Number(row.relativeHumidity)).filter(Number.isFinite);

    setText('dfLatestDemand', area.lastActualDemand == null ? '—' : number(area.lastActualDemand) + ' 万kW');
    setText('dfLatestTime', '対象時刻 ' + stampLabel(area.lastActualTime));
    setText('dfPeakDemand', peak ? number(peak.predictedDemand) + ' 万kW' : '—');
    setText('dfPeakTime', peak ? stampLabel(peak.time) : '発生時刻 —');
    setText('dfLowDemand', low ? number(low.predictedDemand) + ' 万kW' : '—');
    setText('dfLowTime', low ? stampLabel(low.time) : '発生時刻 —');
    setText('dfAccuracy', Number.isFinite(mape) ? number(mape, 1) + '%' : '検証中');
    const rmse = validation.rmse == null ? NaN : Number(validation.rmse);
    const intervalRadius = rows.filter((row) => Number.isFinite(Number(row.conformalError90))).map((row) => Number(row.conformalError90));
    const avgRadius = intervalRadius.length ? intervalRadius.reduce((sum, value) => sum + value, 0) / intervalRadius.length : NaN;
    const intervalCalibration = validation.intervalCalibration || {};
    const observedCoverage = intervalCalibration.observedCoverage == null ? NaN : Number(intervalCalibration.observedCoverage) * 100;
    const coverageText = Number.isFinite(observedCoverage) ? ' · 過去被覆率 ' + number(observedCoverage, 0) + '%' : ' · 過去被覆率は検証データ不足';
    const skillText = Number.isFinite(baselineSkill) ? ' · 暦基準比MAE ' + (baselineSkill >= 0 ? '改善 ' : '悪化 ') + number(Math.abs(baselineSkill), 1) + '%' : '';
    setText('dfAccuracyNote', Number.isFinite(mae) ? 'MAE ' + number(mae, 1) + ' / RMSE ' + number(rmse, 1) + ' 万kW · WAPE ' + (Number.isFinite(wape) ? number(wape, 2) + '%' : '—') + ' · sMAPE ' + (Number.isFinite(smape) ? number(smape, 2) + '%' : '—') + skillText + ' · 平均偏差 ' + (Number.isFinite(bias) ? (bias > 0 ? '+' : '') + number(bias, 1) + ' 万kW' : '—') + ' · 目標90%幅 ±' + number(avgRadius, 1) + coverageText + ' · ' + (validation.folds || 0) + '回検証' : '検証用の過去データが不足' + coverageText);
    setText('dfTempRange', temperatures.length ? number(Math.min(...temperatures)) + '〜' + number(Math.max(...temperatures)) + '℃' : '気温データなし');
    setText('dfWeatherFit', area.weatherCalibrated ? '多要素学習済み' : '学習データ蓄積中');
    setText('dfHumidityRange', humidities.length ? number(Math.min(...humidities), 0) + '〜' + number(Math.max(...humidities), 0) + '%' : 'データなし');
    setText('dfWeatherVariables', (state.payload.model?.weatherVariables || []).length + '項目');
    setText('dfHistoryDays', (area.historyDays || 0) + '日 / ' + (area.historyHours || 0) + '時間');
    setText('dfTrend', number(area.trendAdjustmentPercent || 0, 1) + '%');
    const horizonText = Object.entries(validation.byHorizon || {}).map(([key, value]) => key + ' MAPE ' + (value.mape == null ? '—' : number(value.mape, 1) + '%')).join(' / ');
    setText('dfValidation', validation.status === 'validated'
      ? '時系列順の72時間ローリング検証。' + (validation.folds || 0) + '回 / ' + (validation.samples || 0) + '時間。MAE ' + number(mae, 1) + ' 万kW / RMSE ' + number(rmse, 1) + ' 万kW / MAPE ' + number(mape, 1) + '% / sMAPE ' + (Number.isFinite(smape) ? number(smape, 2) + '%' : '—') + ' / WAPE ' + (Number.isFinite(wape) ? number(wape, 2) + '%' : '—') + '。暦基準モデル比MAE ' + (Number.isFinite(baselineSkill) ? (baselineSkill >= 0 ? '改善 ' : '悪化 ') + number(Math.abs(baselineSkill), 1) + '%' : '比較不能') + ' / 平均偏差 ' + (Number.isFinite(bias) ? (bias > 0 ? '+' : '') + number(bias, 1) + ' 万kW' : '—') + '。過去foldだけで作った90%目標区間の被覆率 ' + (Number.isFinite(observedCoverage) ? number(observedCoverage, 0) + '%' : '検証サンプル不足') + '。90%は目標であり保証値ではありません。' + (validation.distributionShiftDetected ? ' 直近の誤差増加を検知し、短期データの比重を引き上げています。' : '') + (horizonText ? ' 予測先別：' + horizonText + '。' : '')
      : 'バックテスト未確定：' + validationReason + '。実績が蓄積し、全72時間帯の欠損条件を満たすまでは予測値・予測幅を参考値として扱います。');
    const summary = $('dfModelSummary');
    if (summary) {
      const names = {calendar:'日種別・暦', lag:'前日・前週ラグ', ridge:'気象・需要回帰', haida:'灰田式24時刻回帰'};
      const keys = ['calendar','lag','ridge','haida'];
      const weights = area.modelWeights || validation.ensembleWeights || {};
      const mix = keys.map((key) => names[key] + ' ' + (Number.isFinite(Number(weights[key])) ? number(Number(weights[key]) * 100, 0) + '%' : '—')).join(' / ');
      const candidates = validation.candidateMetrics || {};
      const candidateText = keys.map((key) => {
        const item = candidates[key];
        return names[key] + ' ' + (item?.mape == null ? '検証待ち' : 'MAPE ' + number(item.mape, 1) + '% / WAPE ' + (item.wape == null ? '—' : number(item.wape, 2) + '%'));
      }).join(' · ');
      const horizonWeights = area.modelWeightsByHorizon || validation.weightsByHorizon || {};
      const horizonMix = Object.entries(horizonWeights).map(([horizon, values]) => {
        const winner = keys.reduce((best, key) => Number(values?.[key] || 0) > Number(values?.[best] || 0) ? key : best, keys[0]);
        return horizon + '：' + names[winner] + ' ' + number(Number(values?.[winner] || 0) * 100, 0) + '%';
      }).join(' / ');
      const regimeLabels = {normal:'通常', cold:'寒冷', hot:'高温', holiday:'祝日・祝前'};
      const activeRegime = area.forecasts?.[0]?.modelRegime;
      const regimeNote = activeRegime ? '先頭予測の状態区分：' + (regimeLabels[activeRegime] || activeRegime) + '。' : '';
      const trendForm = area.haidaTrendForm === 'multiplicative' ? '乗法トレンド型' : (area.haidaTrendForm === 'additive' ? '加法トレンド型' : '未学習（実績不足）');
      const haidaMetrics = area.haidaSelectionMetrics || {};
      const haidaSelection = '灰田式の内側時系列検証：加法 ' + (haidaMetrics.additive == null ? '—' : number(haidaMetrics.additive, 1) + ' MAE') + ' / 乗法 ' + (haidaMetrics.multiplicative == null ? '—' : number(haidaMetrics.multiplicative, 1) + ' MAE') + '。採用 ' + trendForm + '。時刻別最低学習90件。';
      const ridgeInfo = area.ridgeTrainingSamples ? 'リッジ回帰学習 ' + number(area.ridgeTrainingSamples, 0) + '件 / 特徴量 ' + number(area.ridgeFeatureCount || 0, 0) + '個。' : 'リッジ回帰は実績蓄積中。';
      summary.textContent = '採用配分：' + mix + '。候補別精度：' + candidateText + '。予測先別：' + (horizonMix || '検証待ち') + '。' + ridgeInfo + regimeNote + haidaSelection + '灰田式は P=(WE+DTW+TR)×DTH または P=(WE+DTW)×TR×DTH を時刻別に比較し、気温・湿度・日射・先行72時間の平均気温・曜日成分を分離します。通常・寒冷・高温・祝日で十分な検証サンプルがある区分は配分を条件別に調整します。';
    }
    const warning = $('dfAreaWarning');
    if (warning) {
      warning.hidden = !area.warning;
      warning.textContent = area.warning || '';
    }
    const badge = $('dfModelBadge');
    if (badge) {
      const confidenceLabel = area.confidence === 'high' ? '信頼度 高' : (area.confidence === 'medium' ? '信頼度 中' : '信頼度 低');
      const modelLabel = area.weatherCalibrated ? '複数気象要素 学習済み' : '気象学習データ蓄積中';
      badge.textContent = confidenceLabel + ' · ' + modelLabel;
      badge.dataset.state = area.confidence === 'high' || area.confidence === 'medium' ? 'ready' : 'partial';
      badge.setAttribute('aria-label', confidenceLabel + '。' + modelLabel);
    }
    const generated = stampLabel(state.payload.generatedAt);
    showMessage('更新 ' + generated + ' JST · 予測 ' + state.payload.horizonHours + '時間 · ' + (area.historyDays || 0) + '日分の需要履歴');
    const historyRows = Array.isArray(area.history) ? area.history.slice(-48) : [];
    drawChart(historyRows, rows);
    renderTable(rows);
    document.querySelectorAll('.df-horizon').forEach((button) => {
      const selected = Number(button.dataset.hours) === state.hours;
      button.classList.toggle('is-active', selected);
      button.setAttribute('aria-pressed', String(selected));
    });
  }

  async function load(force = false) {
    if (state.loading || (!force && Date.now() - state.lastLoad < 300000)) return;
    state.loading = true;
    try {
      const response = await fetch('./demand_forecast.json', { cache: 'no-store' });
      if (!response.ok) throw new Error('demand_forecast.json HTTP ' + response.status);
      const payload = await response.json();
      if (payload?.schemaVersion !== 1 || !Array.isArray(payload.areas) || !payload.areas.length) {
        throw new Error('予測データの形式が不正です');
      }
      state.payload = payload;
      state.lastLoad = Date.now();
      state.error = '';
      render();
    } catch (error) {
      state.error = error?.message || String(error);
      showMessage('予測データを取得できません：' + state.error, true);
      const body = $('dfRows');
      if (body) body.innerHTML = '<tr><td colspan="6" class="small">予測データ未公開。次回の自動更新後に再読み込みしてください。</td></tr>';
    } finally {
      state.loading = false;
    }
  }

  function bind() {
    $('dfAreaSelect')?.addEventListener('change', (event) => {
      state.area = event.target.value;
      render();
    });
    document.querySelectorAll('.df-horizon').forEach((button) => {
      button.addEventListener('click', () => {
        state.hours = Number(button.dataset.hours) || 24;
        render();
      });
    });
    $('mainTabs')?.addEventListener('click', (event) => {
      if (event.target.closest('.tab[data-view="demand-forecast"]')) load(true);
    });
    window.addEventListener('resize', () => {
      if (document.querySelector('.view.active')?.id === 'demand-forecast') render();
    }, { passive: true });
    window.addEventListener('pgm:data-updated', () => {
      if (document.querySelector('.view.active')?.id === 'demand-forecast') load(true);
    });
    window.addEventListener('pgm:weather-updated', () => {
      if (document.querySelector('.view.active')?.id === 'demand-forecast') load(true);
    });
    window.setInterval(() => {
      if (document.querySelector('.view.active')?.id === 'demand-forecast') load(true);
    }, 300000);
  }

  window.PGM_DEMAND_FORECAST_RENDER = () => {
    load().then(render).catch(() => {});
  };
  bind();
})();