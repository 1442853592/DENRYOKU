'use strict';
(() => {
  const ACTIONS_URL = 'https://github.com/1442853592/POWER-GRID-MONITOR/actions/workflows/updata.yml';
  const $ = (id) => document.getElementById(id);
  const dialog = $('manualUpdateDialog');
  const form = $('manualUpdateForm');
  const password = $('manualUpdatePassword');
  const status = $('manualUpdateStatus');
  const submit = $('manualUpdateSubmit');
  const link = $('manualUpdateRunLink');
  if (!dialog || !form || !password || !status || !submit) return;

  const gatewayUrl = String(window.PGM_UPDATE_GATEWAY_URL || 'https://eit-manual-update.1442853592fan.workers.dev').trim();
  const setStatus = (message, type = '') => {
    status.textContent = message;
    status.className = 'update-status' + (type ? ' ' + type : '');
  };
  const closeDialog = () => {
    if (typeof dialog.close === 'function' && dialog.open) dialog.close();
    else dialog.removeAttribute('open');
    password.value = '';
  };
  const openDialog = () => {
    password.value = '';
    if (link) link.hidden = true;
    submit.disabled = !gatewayUrl;
    setStatus(
      gatewayUrl
        ? 'パスワードは保存されず、認証要求時のみ送信されます。'
        : '更新ゲートウェイが未設定です。管理者によるCloudflare Workerの接続設定が必要です。',
      gatewayUrl ? '' : 'warning'
    );
    if (typeof dialog.showModal === 'function') dialog.showModal();
    else dialog.setAttribute('open', '');
    if (gatewayUrl) password.focus();
  };

  $('manualUpdateBtn')?.addEventListener('click', openDialog);
  $('manualUpdateCancel')?.addEventListener('click', closeDialog);
  $('manualUpdateClose')?.addEventListener('click', closeDialog);
  dialog.addEventListener('click', (event) => {
    if (event.target === dialog) closeDialog();
  });
  dialog.addEventListener('close', () => { password.value = ''; });

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!gatewayUrl) {
      setStatus('更新ゲートウェイが未設定です。READMEの「パスワード付き全データ更新」の設定が必要です。', 'warning');
      return;
    }
    if (!/^https:\/\//i.test(gatewayUrl)) {
      setStatus('更新ゲートウェイURLが正しくありません。HTTPSのWorker URLを設定してください。', 'error');
      return;
    }
    const secret = password.value;
    if (!secret) {
      setStatus('パスワードを入力してください。', 'warning');
      password.focus();
      return;
    }

    submit.disabled = true;
    if ($('manualUpdateCancel')) $('manualUpdateCancel').disabled = true;
    setStatus('認証中です。更新要求を送信しています…');
    try {
      const response = await fetch(gatewayUrl, {
        method: 'POST',
        mode: 'cors',
        credentials: 'omit',
        cache: 'no-store',
        redirect: 'error',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: secret })
      });
      let payload = {};
      try { payload = await response.json(); } catch (_) {}
      if (response.status === 202 && payload.accepted === true) {
        password.value = '';
        setStatus('認証に成功しました。全データ更新をGitHub Actionsへ依頼しました。反映には取得元の公表状況と処理時間がかかります。', 'success');
        if (link) {
          link.href = ACTIONS_URL;
          link.hidden = false;
        }
      } else if (response.status === 401) {
        password.value = '';
        setStatus('パスワードが一致しません。もう一度入力してください。', 'error');
        password.focus();
      } else if (response.status === 429) {
        password.value = '';
        setStatus('試行回数の上限に達しました。しばらくしてから再度お試しください。', 'error');
      } else {
        setStatus(payload.message || '更新要求を受け付けられませんでした。Worker設定とGitHub Actionsの権限を確認してください。', 'error');
      }
    } catch (_) {
      setStatus('更新ゲートウェイに接続できません。WorkerのURL・CORS・公開状態を確認してください。', 'error');
    } finally {
      submit.disabled = !gatewayUrl;
      if ($('manualUpdateCancel')) $('manualUpdateCancel').disabled = false;
    }
  });
})();
