const state = {
  apiBase: localStorage.getItem('dashboardApiBase') || 'https://bbwxz7zno4wc4u6rxw67tt4e3u0mjglw.lambda-url.ap-southeast-1.on.aws',
  apiToken: localStorage.getItem('dashboardApiToken') || '',
  activeView: 'overview',
  signalsSkip: 0,
  signalsLimit: 50,
  signalsLastCount: 0,
  runsSkip: 0,
  runsLimit: 100,
  runsLastCount: 0,
  showSriLankaTime: localStorage.getItem('dashboardShowSriLankaTime') === 'true'
};

const $ = (selector) => document.querySelector(selector);

function fmtDate(value) {
  if (!value) return '-';
  const date = parseUtcDate(value);
  if (Number.isNaN(date.getTime())) return '-';
  const options = state.showSriLankaTime
    ? { timeZone: 'Asia/Colombo', timeZoneName: 'short' }
    : { timeZone: 'UTC', timeZoneName: 'short' };
  return date.toLocaleString(undefined, options);
}

function parseUtcDate(value) {
  if (value instanceof Date) return value;
  if (typeof value !== 'string') return new Date(value);

  const hasTimezone = /(?:Z|[+-]\d{2}:?\d{2})$/.test(value);
  return new Date(hasTimezone ? value : `${value}Z`);
}

function fmtNum(value, digits = 2) {
  if (value === null || value === undefined || Number.isNaN(Number(value))) return '-';
  return Number(value).toLocaleString(undefined, { maximumFractionDigits: digits });
}

function directionBadge(direction) {
  const klass = direction === 'LONG' ? 'long' : direction === 'SHORT' ? 'short' : 'neutral';
  return `<span class="badge ${klass}">${direction || '-'}</span>`;
}

async function api(path) {
  const headers = {};
  if (state.apiToken) headers.Authorization = `Bearer ${state.apiToken}`;
  const response = await fetch(`${state.apiBase}${path}`, { headers });
  if (!response.ok) throw new Error(`${response.status} ${response.statusText}`);
  return response.json();
}

function setStatus(text, ok = true) {
  const el = $('#connection-status');
  el.textContent = text;
  el.style.color = ok ? '#168a4a' : '#c2413b';
}

function metric(label, value) {
  return `<div class="metric"><span>${label}</span><strong>${value}</strong></div>`;
}

async function loadOverview() {
  const data = await api('/overview');
  $('#overview-metrics').innerHTML = [
    metric('Last Run', fmtDate(data.last_run_at)),
    metric('Next Expected', fmtDate(data.next_expected_run_at)),
    metric('Open Trades', data.open_trades),
    metric('Signals Today', data.signals_today),
    metric('Closed Today', data.closed_trades_today),
    metric('Win Rate', `${fmtNum(data.win_rate)}%`),
    metric('Loss Rate', `${fmtNum(data.loss_rate)}%`),
    metric('TP1 Hits', data.tp_hit_counts?.tp1 || 0),
    metric('TP2 Hits', data.tp_hit_counts?.tp2 || 0),
    metric('TP3 Hits', data.tp_hit_counts?.tp3 || 0),
    metric('SL Count', data.sl_count),
    metric('Analysis Logs', data.analysis_log_count)
  ].join('');
}

async function loadOpenTrades() {
  const symbol = $('#open-symbol').value.trim();
  const query = symbol ? `?symbol=${encodeURIComponent(symbol)}` : '';
  const data = await api(`/open-trades${query}`);
  $('#open-trades-body').innerHTML = data.items.map((trade) => {
    const progress = Math.min(100, ((trade.tp_hit_count || 0) / 3) * 100);
    return `<tr data-trade-id="${trade._id}">
      <td><button class="link-button" data-open-trade="${trade._id}">${trade.symbol}</button></td>
      <td>${directionBadge(trade.direction)}</td>
      <td>${trade.status}</td>
      <td>${fmtNum(trade.entry_price, 6)}</td>
      <td>${fmtNum(trade.stop_loss, 6)}</td>
      <td><div class="progress"><span style="width:${progress}%"></span></div>${trade.tp_hit_count || 0}/3</td>
      <td>${fmtDate(trade.opened_at)}</td>
    </tr>`;
  }).join('') || '<tr><td colspan="7">No open trades</td></tr>';
}

async function loadTradeDetail(idFromTable) {
  const tradeId = idFromTable || $('#trade-id').value.trim();
  if (!tradeId) return;
  const trade = await api(`/trades/${encodeURIComponent(tradeId)}`);
  $('#trade-id').value = tradeId;
  const targets = (trade.take_profits || []).map((tp) => {
    return `<li>TP${tp.level}: ${fmtNum(tp.price, 6)} - ${tp.hit ? `hit at ${fmtDate(tp.hit_time)}` : 'open'}</li>`;
  }).join('');
  const decisions = (trade.management_decisions || []).map((item) => {
    return `<li><strong>${item.event}</strong><br>${fmtDate(item.timestamp)}<br>${item.message || ''}</li>`;
  }).join('');
  $('#trade-detail-content').innerHTML = `
    <h2>${trade.symbol} ${trade.direction}</h2>
    <p>Status: ${trade.status}</p>
    <p>Entry: ${fmtNum(trade.entry_price, 6)} | Stop: ${fmtNum(trade.stop_loss, 6)}</p>
    <p>PnL: ${fmtNum(trade.pnl_percent)}% | Leveraged: ${fmtNum(trade.leveraged_pnl_percent)}%</p>
    <h2>Targets</h2>
    <ul>${targets}</ul>
    <h2>Timeline</h2>
    <ul class="timeline">${decisions}</ul>
  `;
  switchView('trade-detail');
}

async function loadSignals() {
  const params = new URLSearchParams();
  const symbol = $('#signals-symbol').value.trim();
  const direction = $('#signals-direction').value;
  if (symbol) params.set('symbol', symbol);
  if (direction) params.set('direction', direction);
  params.set('skip', state.signalsSkip);
  params.set('limit', state.signalsLimit);
  const data = await api(`/signals?${params.toString()}`);
  state.signalsLastCount = data.items.length;
  $('#signals-body').innerHTML = data.items.map((signal) => {
    const targets = (signal.targets || []).slice(0, 3).map((target, idx) => `TP${idx + 1}: ${fmtNum(target, 6)}`).join('<br>');
    return `<tr>
      <td>${fmtDate(signal.timestamp)}</td>
      <td>${signal.symbol}</td>
      <td>${directionBadge(signal.direction)}</td>
      <td>${fmtNum(signal.confidence)}%</td>
      <td>${fmtNum(signal.entry_low, 6)} - ${fmtNum(signal.entry_high, 6)}</td>
      <td>${fmtNum(signal.stop_loss, 6)}</td>
      <td>${targets}</td>
    </tr>`;
  }).join('') || '<tr><td colspan="7">No signals found</td></tr>';
  updatePagination(
    'signals',
    state.signalsSkip,
    state.signalsLimit,
    state.signalsLastCount
  );
}

async function loadPerformance() {
  const data = await api('/performance');
  $('#performance-metrics').innerHTML = [
    metric('Closed Trades', data.total_closed),
    metric('Wins', data.wins),
    metric('Losses', data.losses),
    metric('Win Rate', `${fmtNum(data.win_rate)}%`),
    metric('Average PnL', `${fmtNum(data.avg_pnl_percent)}%`),
    metric('Total PnL', `${fmtNum(data.total_pnl_percent)}%`)
  ].join('');

  const maxSymbolCount = Math.max(1, ...Object.values(data.by_symbol || {}).map((item) => item.count));
  $('#performance-symbols').innerHTML = Object.entries(data.by_symbol || {}).map(([symbol, item]) => {
    return barRow(symbol, item.count, maxSymbolCount, `${fmtNum(item.pnl_percent)}%`);
  }).join('') || '<p>No closed trades yet</p>';

  const maxReasonCount = Math.max(1, ...Object.values(data.close_reasons || {}));
  $('#performance-reasons').innerHTML = Object.entries(data.close_reasons || {}).map(([reason, count]) => {
    return barRow(reason, count, maxReasonCount, count);
  }).join('') || '<p>No close reasons yet</p>';
}

function barRow(label, value, max, tail) {
  const width = Math.max(4, (value / max) * 100);
  return `<div class="bar-row"><span>${label}</span><div class="bar"><span style="width:${width}%"></span></div><strong>${tail}</strong></div>`;
}

async function loadBotRuns() {
  const params = new URLSearchParams();
  const symbol = $('#runs-symbol').value.trim();
  if (symbol) params.set('symbol', symbol);
  if ($('#runs-signals-only').checked) params.set('signal_generated_only', 'true');
  params.set('skip', state.runsSkip);
  params.set('limit', state.runsLimit);
  const data = await api(`/bot-runs?${params.toString()}`);
  state.runsLastCount = data.items.length;
  $('#bot-runs-body').innerHTML = data.items.map((run) => {
    const reason = (run.reasons || [])[0] || run.error || '';
    return `<tr>
      <td>${fmtDate(run.timestamp)}</td>
      <td>${run.symbol}</td>
      <td>${run.direction}</td>
      <td>${fmtNum(run.confidence)}%</td>
      <td>${run.signal_generated ? 'yes' : 'no'}</td>
      <td>${reason}</td>
      <td>${fmtNum(run.execution_time_ms, 0)} ms</td>
    </tr>`;
  }).join('') || '<tr><td colspan="7">No bot runs found</td></tr>';
  updatePagination(
    'runs',
    state.runsSkip,
    state.runsLimit,
    state.runsLastCount
  );
}

function updatePagination(prefix, skip, limit, count) {
  const page = Math.floor(skip / limit) + 1;
  const label = $(`#${prefix}-page`);
  const prev = document.querySelector(`[data-action="${prefix === 'signals' ? 'signals-prev' : 'runs-prev'}"]`);
  const next = document.querySelector(`[data-action="${prefix === 'signals' ? 'signals-next' : 'runs-next'}"]`);

  if (label) label.textContent = `Page ${page} - showing ${count}`;
  if (prev) prev.disabled = skip === 0;
  if (next) next.disabled = count < limit;
}

function resetSignalsPagination() {
  state.signalsSkip = 0;
}

function resetRunsPagination() {
  state.runsSkip = 0;
}

function switchView(view) {
  state.activeView = view;
  document.querySelectorAll('.tab').forEach((tab) => tab.classList.toggle('active', tab.dataset.view === view));
  document.querySelectorAll('.view').forEach((el) => el.classList.toggle('active', el.id === view));
  refreshActiveView().catch((error) => setStatus(error.message, false));
}

async function refreshActiveView() {
  if (state.activeView === 'overview') await loadOverview();
  if (state.activeView === 'open-trades') await loadOpenTrades();
  if (state.activeView === 'signals') await loadSignals();
  if (state.activeView === 'performance') await loadPerformance();
  if (state.activeView === 'bot-runs') await loadBotRuns();
  setStatus(`Connected to ${state.apiBase}`);
}

function saveSettings() {
  state.apiBase = $('#api-base').value.trim().replace(/\/$/, '') || state.apiBase;
  state.apiToken = $('#api-token').value.trim();
  state.showSriLankaTime = $('#sl-time-toggle').checked;
  localStorage.setItem('dashboardApiBase', state.apiBase);
  localStorage.setItem('dashboardApiToken', state.apiToken);
  localStorage.setItem('dashboardShowSriLankaTime', String(state.showSriLankaTime));
  refreshActiveView().catch((error) => setStatus(error.message, false));
}

document.addEventListener('click', (event) => {
  const tab = event.target.closest('.tab');
  if (tab) {
    event.preventDefault();
    switchView(tab.dataset.view);
    return;
  }

  if (event.target.id === 'save-settings') {
    event.preventDefault();
    saveSettings();
    return;
  }

  if (event.target.id === 'refresh') {
    event.preventDefault();
    refreshActiveView().catch((error) => setStatus(error.message, false));
    return;
  }

  const actionTarget = event.target.closest('[data-action]');
  const action = actionTarget?.dataset.action;
  if (!action) {
    const openTradeTarget = event.target.closest('[data-open-trade]');
    if (openTradeTarget) {
      event.preventDefault();
      loadTradeDetail(openTradeTarget.dataset.openTrade).catch((error) => setStatus(error.message, false));
    }
    return;
  }

  event.preventDefault();

  if (action === 'load-open-trades') {
    loadOpenTrades().catch((error) => setStatus(error.message, false));
  }
  if (action === 'load-trade-detail') {
    loadTradeDetail().catch((error) => setStatus(error.message, false));
  }
  if (action === 'load-signals') {
    resetSignalsPagination();
    loadSignals().catch((error) => setStatus(error.message, false));
  }
  if (action === 'load-bot-runs') {
    resetRunsPagination();
    loadBotRuns().catch((error) => setStatus(error.message, false));
  }
  if (action === 'signals-prev') {
    state.signalsSkip = Math.max(0, state.signalsSkip - state.signalsLimit);
    loadSignals().catch((error) => setStatus(error.message, false));
  }
  if (action === 'signals-next') {
    state.signalsSkip += state.signalsLimit;
    loadSignals().catch((error) => setStatus(error.message, false));
  }
  if (action === 'runs-prev') {
    state.runsSkip = Math.max(0, state.runsSkip - state.runsLimit);
    loadBotRuns().catch((error) => setStatus(error.message, false));
  }
  if (action === 'runs-next') {
    state.runsSkip += state.runsLimit;
    loadBotRuns().catch((error) => setStatus(error.message, false));
  }
});

$('#api-base').value = state.apiBase;
$('#api-token').value = state.apiToken;
$('#sl-time-toggle').checked = state.showSriLankaTime;
refreshActiveView().catch((error) => setStatus(error.message, false));
