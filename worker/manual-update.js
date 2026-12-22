/* Password-gated GitHub Actions dispatcher for the EIT Power Grid Monitor.
 * Required Worker secrets: UPDATE_PASSWORD_PBKDF2, GITHUB_TOKEN.
 * Required variables: GITHUB_OWNER, GITHUB_REPO, GITHUB_WORKFLOW, ALLOWED_ORIGIN.
 * Required KV binding: UPDATE_RATE_LIMIT_KV (5 attempts per 5-minute window).
 * Credential format: pbkdf2-sha256, 100000 iterations, salt hex, derived key hex, separated by dollar signs.
 * Cloudflare Workers currently rejects PBKDF2 iteration counts above 100000.
 */
const DEFAULT_ORIGIN = 'https://1442853592.github.io';
const MAX_BODY_BYTES = 2048;

function json(data, status, cors = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store, max-age=0',
      'X-Content-Type-Options': 'nosniff',
      ...cors
    }
  });
}

function toHex(buffer) {
  return Array.from(new Uint8Array(buffer), (value) => value.toString(16).padStart(2, '0')).join('');
}

function constantTimeEqual(left, right) {
  const a = String(left || '');
  const b = String(right || '');
  let difference = a.length ^ b.length;
  const length = Math.max(a.length, b.length);
  for (let index = 0; index < length; index += 1) {
    difference |= (a.charCodeAt(index) || 0) ^ (b.charCodeAt(index) || 0);
  }
  return difference === 0;
}

async function isRateLimited(request, env) {
  if (!env.UPDATE_RATE_LIMIT_KV) return false;
  const ip = request.headers.get('CF-Connecting-IP') || 'unknown';
  const key = 'manual-update:' + ip;
  const current = Number(await env.UPDATE_RATE_LIMIT_KV.get(key) || 0);
  if (current >= 5) return true;
  await env.UPDATE_RATE_LIMIT_KV.put(key, String(current + 1), { expirationTtl: 300 });
  return false;
}

function fromHex(hex) {
  const matches = String(hex).match(/.{2}/g) || [];
  return new Uint8Array(matches.map((part) => parseInt(part, 16)));
}

async function verifyPassword(password, credentialText) {
  const separator = String.fromCharCode(36);
  const parts = String(credentialText || '').trim().split(separator);
  // Distinguish a malformed Cloudflare Secret from a genuinely incorrect password.
  // Never include the secret, salt, or derived key in an error response or log.
  if (parts.length !== 4 || parts[0] !== 'pbkdf2-sha256') {
    throw new Error('INVALID_PASSWORD_CREDENTIAL_FORMAT');
  }
  const iterations = Number(parts[1]);
  const saltHex = parts[2].toLowerCase();
  const expectedKey = parts[3].toLowerCase();
  if (!Number.isInteger(iterations) || iterations < 1) {
    throw new Error('INVALID_PASSWORD_CREDENTIAL_FORMAT');
  }
  if (iterations !== 100000) {
    throw new Error('UNSUPPORTED_PASSWORD_CREDENTIAL_ITERATIONS');
  }
  if (!/^(?:[a-f0-9]{2}){16,64}$/.test(saltHex) || !/^[a-f0-9]{64}$/.test(expectedKey)) {
    throw new Error('INVALID_PASSWORD_CREDENTIAL_FORMAT');
  }
  const keyMaterial = await crypto.subtle.importKey(
    'raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']
  );
  const derivedBits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt: fromHex(saltHex), iterations },
    keyMaterial,
    256
  );
  return constantTimeEqual(toHex(derivedBits), expectedKey);
}

export default {
  async fetch(request, env) {
    const rawAllowedOrigin = String(env.ALLOWED_ORIGIN || DEFAULT_ORIGIN);
    const allowedOrigin = rawAllowedOrigin.endsWith('/') ? rawAllowedOrigin.slice(0, -1) : rawAllowedOrigin;
    const origin = request.headers.get('Origin') || '';
    const cors = {
      'Access-Control-Allow-Origin': allowedOrigin,
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
      'Access-Control-Max-Age': '600',
      'Vary': 'Origin'
    };
    const requestUrl = new URL(request.url);
    if (origin !== allowedOrigin) return json({ message: 'Origin not allowed.' }, 403);
    if (requestUrl.pathname !== '/' && requestUrl.pathname !== '/manual-update') {
      return json({ message: 'Not found.' }, 404, cors);
    }
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    if (request.method !== 'POST') return json({ message: 'Method not allowed.' }, 405, cors);
    const contentType = (request.headers.get('Content-Type') || '').split(';')[0].trim().toLowerCase();
    if (contentType !== 'application/json') return json({ message: 'JSON required.' }, 415, cors);
    const declaredLength = Number(request.headers.get('Content-Length') || 0);
    if (declaredLength > MAX_BODY_BYTES) return json({ message: 'Request too large.' }, 413, cors);
    if (!env.UPDATE_PASSWORD_PBKDF2 || !env.GITHUB_TOKEN || !env.UPDATE_RATE_LIMIT_KV) {
      return json({ message: '認証情報・GitHub権限・試行回数制限の設定が未完了です。' }, 503, cors);
    }
    if (await isRateLimited(request, env)) return json({ message: '試行回数の上限に達しました。' }, 429, cors);

    let body;
    try {
      const rawBody = await request.text();
      if (new TextEncoder().encode(rawBody).length > MAX_BODY_BYTES) {
        return json({ message: 'Request too large.' }, 413, cors);
      }
      body = JSON.parse(rawBody);
    } catch (_) {
      return json({ message: 'Invalid JSON.' }, 400, cors);
    }
    const password = typeof body.password === 'string' ? body.password : '';
    if (!password || password.length > 256) return json({ message: 'Invalid password.' }, 401, cors);
    let valid = false;
    try {
      valid = await verifyPassword(password, env.UPDATE_PASSWORD_PBKDF2);
    } catch (error) {
      if (error && error.message === 'INVALID_PASSWORD_CREDENTIAL_FORMAT') {
        return json({ message: 'CloudflareのUPDATE_PASSWORD_PBKDF2 Secretの形式が不正です。PBKDF2文字列を先頭から末尾まで再登録してください。' }, 503, cors);
      }
      if (
        (error && error.message === 'UNSUPPORTED_PASSWORD_CREDENTIAL_ITERATIONS') ||
        (error && error.name === 'NotSupportedError')
      ) {
        return json({ message: 'PBKDF2の反復回数がCloudflare Workersの上限を超えています。100000回で照合文字列を再生成し、ProductionのUPDATE_PASSWORD_PBKDF2 Secretを更新してください。' }, 503, cors);
      }
      // Log only the exception class, never the password or credential string.
      console.error('Manual update password verification failed:', error && error.name ? error.name : 'UnknownError');
      return json({ message: 'パスワード照合処理で実行エラーが発生しました。Cloudflare WorkerのDeploy状態とPBKDF2設定を確認してください。' }, 503, cors);
    }
    if (!valid) return json({ message: 'パスワードが一致しません。照合データの形式は正常ですが、入力パスワードと一致しません。' }, 401, cors);

    const owner = String(env.GITHUB_OWNER || '1442853592');
    const targetRepo = String(env.GITHUB_REPO || 'POWER-GRID-MONITOR');
    const workflow = String(env.GITHUB_WORKFLOW || 'updata.yml');
    if (!/^[A-Za-z0-9_.-]+$/.test(owner) || !/^[A-Za-z0-9_.-]+$/.test(targetRepo) || !/^[A-Za-z0-9_.-]+$/.test(workflow)) {
      return json({ message: '管理者側のリポジトリ設定が不正です。' }, 503, cors);
    }
    let dispatch;
    try {
      dispatch = await fetch('https://api.github.com/repos/' + owner + '/' + targetRepo + '/actions/workflows/' + workflow + '/dispatches', {
        method: 'POST',
        headers: {
          'Authorization': 'Bearer ' + env.GITHUB_TOKEN,
          'Accept': 'application/vnd.github+json',
          'X-GitHub-Api-Version': '2022-11-28',
          'Content-Type': 'application/json',
          'User-Agent': 'EIT-Power-Grid-Monitor-Manual-Update'
        },
        body: JSON.stringify({ ref: 'main' })
      });
    } catch (_) {
      return json({ message: 'GitHub Actionsへの接続に失敗しました。' }, 502, cors);
    }
    if (dispatch.status !== 200 && dispatch.status !== 204) {
      return json({ message: 'GitHub Actionsが更新要求を受け付けませんでした。権限とワークフロー状態を確認してください。' }, 502, cors);
    }
    return json({ accepted: true }, 202, cors);
  }
}
