import requireEnv from '../configs/env';

// 日志服务地址只允许通过 Vue 环境文件注入，不在源码中提供回退地址。
const LOG_SERVER_BASE_URL = requireEnv('VUE_APP_LOG_SERVER_BASE_URL');

function trimTrailingSlash(value = '') {
  return value.replace(/\/$/, '');
}

export async function fetchLogs(params, token) {
  const endpoint = new URL(`${trimTrailingSlash(LOG_SERVER_BASE_URL)}/api/logs/query`);
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(endpoint.hostname);
  if (token && (!window.isSecureContext || (endpoint.protocol !== 'https:' && !local))) {
    throw new Error('请使用 HTTPS 访问日志页和日志服务。');
  }
  const response = await fetch(endpoint.href, {
    method: 'POST',
    credentials: 'omit',
    cache: 'no-store',
    redirect: 'error',
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(params),
  });
  if (response.status === 401 || response.status === 403) {
    throw new Error('管理员令牌无效，请重新输入。');
  }
  if (response.status === 503) {
    throw new Error('日志服务暂不可用，请检查服务器的管理员令牌配置。');
  }
  if (!response.ok) throw new Error(`日志查询失败（HTTP ${response.status}）。`);
  const payload = await response.json();
  if (payload.code !== 0 || !payload.data || !Array.isArray(payload.data.records)) {
    throw new Error('日志服务返回的数据格式不正确。');
  }
  if (payload.data.ipVisible !== Boolean(token)) {
    throw new Error('日志服务未确认当前权限，请检查服务版本。');
  }
  return payload;
}

export function normalizeLogResponse(payload = {}) {
  const data = payload.data || payload.result || payload;
  const sourceRecords = data.records || data.lines || [];

  return {
    service: data.service || '',
    total: Number(data.total || sourceRecords.length || 0),
    page: Number(data.page || 1),
    pageSize: Number(data.pageSize || 10),
    truncated: Boolean(data.truncated),
    generatedAt: data.generatedAt || data.queryTime || data.timestamp || '',
    records: sourceRecords.map((item, index) => ({
      id: item.id || `${item.source || item.fileName || 'log'}-${item.lineNo || index}`,
      source: item.source || item.fileName || item.service || '--',
      level: String(item.level || item.logLevel || 'INFO').toUpperCase(),
      time: item.timestamp || item.time || item.datetime || '--',
      lineNo: item.lineNo || item.line || '--',
      content: item.content || item.message || item.raw || '',
    })),
  };
}
