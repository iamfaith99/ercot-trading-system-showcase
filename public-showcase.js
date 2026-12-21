/* Public Showcase UI — ERCOT Systematic Carry (Energy Offers & Ancillary Services).
   Strictly sanitized, zero-server standalone view for GitHub Pages / public distribution.
   Clearly separates Ex-Ante Expected P&L from Actual Realized P&L (showing "Pending RT" prior to delivery). */
(() => {
  'use strict';

  const BUNDLE = window.ERCOT_MODEL_PUBLIC_SHOWCASE || null;
  const $ = (id) => document.getElementById(id);
  const view = $('model-view');
  if (!view || !BUNDLE) return;

  const COLORS = {
    combined: '#5ad2ff',
    eo: '#f6c876',
    eb: '#c084fc',
    as: '#79dcb9',
    asBar: '#5ad2ff',
    replay: '#79dcb9',
    live: '#5ad2ff',
    expLine: '#f6c876',
    expMarker: '#ffffff',
    neg: '#ff858c',
  };

  const STAGE_LABEL = {
    SETTLED: 'Settled',
    INTRADAY_LIVE: 'Partial RT',
    DAM_CLEARED: 'DA cleared',
    PRE_DAM_PENDING: 'Pre-DAM',
    STANDBY_OR_EMPTY: 'Standby',
    NOT_STARTED: 'Not active',
  };

  const num2 = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const mwFmt = new Intl.NumberFormat('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 1 });
  const shortDayFmt = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
  const fullDayFmt = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
  const ctClock = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Chicago',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });

  const finite = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
  const parseIso = (iso) => new Date(iso + 'T00:00:00Z');
  const fmtDayShort = (iso) => (iso ? shortDayFmt.format(parseIso(iso)) : '—');
  const fmtDayFull = (iso) => (iso ? fullDayFmt.format(parseIso(iso)) : '—');
  const fmtUsd = (v) => {
    const n = finite(v);
    if (n === null) return '—';
    return (n < 0 ? '−$' : '$') + num2.format(Math.abs(n));
  };
  const fmtSignedUsd = (v) => {
    const n = finite(v);
    if (n === null) return '—';
    if (Math.abs(n) < 0.005) return '$0.00';
    return (n > 0 ? '+$' : '−$') + num2.format(Math.abs(n));
  };
  const fmtPct = (v, digits = 2) => {
    const n = finite(v);
    if (n === null) return '—';
    if (Math.abs(n) < 1e-6) return `${(0).toFixed(digits)}%`;
    return (n > 0 ? '+' : '−') + Math.abs(n).toFixed(digits) + '%';
  };
  const toneClass = (v) => {
    const n = finite(v);
    if (n === null || Math.abs(n) < 0.005) return '';
    return n > 0 ? 'positive' : 'negative';
  };
  const el = (tag, text, cls) => {
    const node = document.createElement(tag);
    if (text !== undefined && text !== null) node.textContent = String(text);
    if (cls) node.className = cls;
    return node;
  };
  const svgNS = 'http://www.w3.org/2000/svg';
  const svgEl = (tag, attrs, text) => {
    const node = document.createElementNS(svgNS, tag);
    Object.entries(attrs || {}).forEach(([k, v]) => node.setAttribute(k, String(v)));
    if (text !== undefined && text !== null) node.textContent = String(text);
    return node;
  };

  const summary = BUNDLE.summary || {};
  const daysMap = BUNDLE.days || {};
  const series = summary.series || [];
  const totals = summary.totals || {};
  // Public actuals include partial real-time observations. The credit engine's
  // settled-only return has a different numerator and stays in the ledger.
  const returnPct = (pnl, capital) =>
    finite(pnl) !== null && finite(capital) > 0 ? 100 * pnl / capital : null;
  const posted = summary.account_config?.total_posted_usd;

  // Format ERCOT 0-indexed Central delivery hour (hb 0..23 = HE 01..24) into plain clock time + HE badge.
  function fmtClockBound(h24) {
    const mod = ((h24 % 24) + 24) % 24;
    return { num: String(mod % 12 || 12), mer: mod < 12 ? 'AM' : 'PM' };
  }
  function fmtHourRange(hb) {
    const s = fmtClockBound(hb);
    const e = fmtClockBound(hb + 1);
    return s.mer === e.mer ? `${s.num}–${e.num} ${e.mer}` : `${s.num} ${s.mer}–${e.num} ${e.mer}`;
  }
  function fmtHourRangeHe(hb) {
    const h = Number(hb);
    if (!Number.isFinite(h)) return '—';
    const he = String(h + 1).padStart(2, '0');
    return `${fmtHourRange(h)} (HE ${he})`;
  }
  function fmtHourTick(hb) {
    const h = ((Number(hb) % 24) + 24) % 24;
    return `${h % 12 || 12}${h < 12 ? 'a' : 'p'}`;
  }

  function axisLabels(count, step, minWidth, selected) {
    const labels = new Set();
    const stride = Math.max(2, Math.ceil(minWidth / step));
    const add = i => {
      if (i >= 0 && i < count && [...labels].every(j => Math.abs(i - j) * step >= minWidth)) labels.add(i);
    };
    if (Number.isInteger(selected)) add(selected);
    add(0);
    add(count - 1);
    for (let i = stride; i < count; i += stride) add(i);
    return labels;
  }

  const state = {
    day: null,
    sleeve: 'all', // 'all' | 'energy_offer' | 'energy_bid' | 'as_offer'
    hour: null, // null (all 24h) | 0..23
    chartMode: 'hourly', // 'hourly' | 'cumulative'
    tableTab: 'hourly', // 'hourly' | 'locations' | 'receipts'
    sortCol: 'hour',
    sortAsc: true,
    locSortCol: 'mw',
    locSortAsc: false,
  };

  const chicagoDayFmt = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Chicago',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });

  function effectiveTodayCt() {
    // An exported snapshot can still be cached after midnight in Texas.
    const parts = Object.fromEntries(chicagoDayFmt.formatToParts(new Date()).map(p => [p.type, p.value]));
    return `${parts.year}-${parts.month}-${parts.day}`;
  }

  function hasBook(item) {
    const pack = daysMap[item.day];
    return Boolean(item.available && pack?.available && pack.book && pack.stage !== 'NOT_STARTED');
  }

  function pickCurrentOperatingDay(today = effectiveTodayCt()) {
    return series.find(x => x.day === today && hasBook(x))?.day || null;
  }

  function pickNextDayDam(today = effectiveTodayCt()) {
    const next = parseIso(today);
    next.setUTCDate(next.getUTCDate() + 1);
    const tomorrow = next.toISOString().slice(0, 10);
    return series.find(x => x.day === tomorrow && x.regime === 'prospective_live' &&
      hasBook(x) && daysMap[x.day].regime === 'prospective_live')?.day || null;
  }

  function pickDefaultDay() {
    const today = effectiveTodayCt();
    const past = series.filter(x => x.day <= today && hasBook(x));
    return past.reduce((last, x) => x.day > last ? x.day : last, '') ||
      series.find(x => x.day === today)?.day || pickNextDayDam(today) || series.at(-1)?.day || null;
  }

  function currentDayPack() {
    return daysMap[state.day] || null;
  }

  function activeSleeveSummary(pack) {
    if (!pack || !pack.available || !pack.book) return null;
    if (state.sleeve === 'energy_offer') return (pack.book.sleeves && pack.book.sleeves.energy_offer) || null;
    if (state.sleeve === 'energy_bid') return (pack.book.sleeves && pack.book.sleeves.energy_bid) || null;
    if (state.sleeve === 'as_offer') return (pack.book.sleeves && pack.book.sleeves.as_offer) || null;
    return pack.book;
  }

  function rowExp(r) {
    if (state.sleeve === 'energy_offer') return finite(r.eo_exp_usd);
    if (state.sleeve === 'energy_bid') return finite(r.eb_exp_usd);
    if (state.sleeve === 'as_offer') return finite(r.as_exp_usd);
    return finite(r.exp_usd);
  }

  function rowHasRt(r) {
    if (state.sleeve === 'energy_offer') return Boolean(r.eo_has_rt);
    if (state.sleeve === 'energy_bid') return Boolean(r.eb_has_rt);
    if (state.sleeve === 'as_offer') return Boolean(r.as_has_rt);
    return Boolean(r.has_rt);
  }

  function rowActual(r) {
    if (!rowHasRt(r)) return null;
    if (state.sleeve === 'energy_offer') return finite(r.eo_actual_usd);
    if (state.sleeve === 'energy_bid') return finite(r.eb_actual_usd);
    if (state.sleeve === 'as_offer') return finite(r.as_actual_usd);
    return finite(r.actual_usd);
  }

  function populateSelectors() {
    const dateSel = $('model-date');
    dateSel.replaceChildren();
    for (const item of [...series].reverse()) {
      const tag =
        item.regime === 'prospective_live'
          ? 'Prospective'
          : item.regime === 'out_of_sample_replay'
            ? 'Replay'
            : 'Inactive';
      dateSel.append(new Option(`${fmtDayFull(item.day)} · ${tag}`, item.day));
    }
    const hrSel = $('model-hour');
    hrSel.replaceChildren(new Option('All 24 hours', ''));
    for (let h = 0; h < 24; h++) {
      hrSel.append(new Option(fmtHourRangeHe(h), String(h)));
    }
  }

  function syncControls() {
    const idx = series.findIndex((x) => x.day === state.day);
    $('model-date').value = state.day || '';
    $('model-prev').disabled = idx <= 0;
    $('model-next').disabled = idx < 0 || idx >= series.length - 1;
    $('model-leg').value = state.sleeve;
    $('model-hour').value = state.hour === null ? '' : String(state.hour);
    $('model-clear-hour').hidden = state.hour === null;

    document.querySelectorAll('#model-chart-mode button').forEach((b) => {
      b.setAttribute('aria-pressed', String(b.dataset.cmode === state.chartMode));
    });
    document.querySelectorAll('#model-book-view button').forEach((b) => {
      b.setAttribute('aria-pressed', String(b.dataset.bview === state.tableTab));
    });

    const todayBtn = $('model-today-btn');
    const nextDamBtn = $('model-next-dam-btn');
    const today = effectiveTodayCt();
    const todayDay = pickCurrentOperatingDay(today);
    const nextDamDay = pickNextDayDam(today);
    $('model-day-jump').hidden = !todayDay && !nextDamDay;
    if (todayBtn) {
      todayBtn.hidden = !todayDay;
      todayBtn.setAttribute('aria-pressed', String(Boolean(todayDay) && state.day === todayDay));
      if (todayDay) todayBtn.title = `View current operating day (${fmtDayShort(todayDay)})`;
    }
    if (nextDamBtn) {
      nextDamBtn.hidden = !nextDamDay;
      nextDamBtn.setAttribute('aria-pressed', String(Boolean(nextDamDay) && state.day === nextDamDay));
      if (nextDamDay) nextDamBtn.title = `View next-day DAM book (${fmtDayShort(nextDamDay)})`;
    }
  }

  function renderHeader() {
    const pack = currentDayPack();
    const statusEl = $('model-status');
    const stampEl = $('model-stamp');
    const stage = pack && pack.available ? pack.stage : 'NOT_STARTED';
    const reg = pack ? pack.regime : 'inactive';

    let stDetail = STAGE_LABEL[stage] || stage;
    if (stage === 'DAM_CLEARED') stDetail = 'DA cleared · Pending RT';
    else if (stage === 'PRE_DAM_PENDING') stDetail = 'Pre-DAM · Pending RT';

    let stText = stDetail;
    if (reg === 'prospective_live') stText = `Prospective Paper Record · ${stDetail}`;
    else if (reg === 'out_of_sample_replay') stText = `Out-of-Sample Replay (Offline) · ${stDetail}`;
    else stText = 'Not active on this date · Prospective shadow started Dec 20';

    statusEl.textContent = !pickCurrentOperatingDay() && state.day < effectiveTodayCt()
      ? `Today unavailable · ${fmtDayShort(state.day)} · ${stText}` : stText;
    statusEl.className = stage === 'SETTLED' ? 'ready' : '';

    const expStr = BUNDLE.exported_utc ? `Updated ${ctClock.format(new Date(BUNDLE.exported_utc))} CT` : '';
    stampEl.textContent = [expStr, 'Simulated $500k Paper Account · Zero Live Capital'].filter(Boolean).join(' · ');
  }

  function renderKpis() {
    const pack = currentDayPack();
    const sl = activeSleeveSummary(pack);
    const l1 = $('model-kpi-1-label');
    const v1 = $('model-kpi-1-value');
    const l2 = $('model-kpi-2-label');
    const v2 = $('model-kpi-2-value');
    const l3 = $('model-kpi-3-label');
    const v3 = $('model-kpi-3-value');
    const l4 = $('model-kpi-4-label');
    const v4 = $('model-kpi-4-value');

    if (state.chartMode === 'cumulative') {
      const live = totals.prospective_live || {};
      const rep = totals.out_of_sample_replay || {};
      l1.textContent = `Prospective Exp (${live.n_days || 0}d)`;
      v1.textContent = (live.n_days || 0) > 0 ? fmtSignedUsd(live.cum_exp_usd) : '—';
      v1.className = (live.n_days || 0) > 0 ? 'ev' : '';

      l2.textContent = 'Prospective Actual';
      if ((live.n_days || 0) === 0) {
        v2.textContent = '—';
        v2.className = '';
      } else if (!live.has_rt) {
        v2.textContent = 'Pending RT';
        v2.className = 'pending';
      } else {
        v2.textContent = fmtSignedUsd(live.cum_actual_usd);
        v2.className = (live.cum_actual_usd || 0) > 0 ? 'up' : (live.cum_actual_usd || 0) < 0 ? 'down' : '';
      }

      l3.textContent = `OOS Replay Actual (${rep.n_days || 0}d)`;
      v3.textContent = (rep.n_days || 0) > 0 ? fmtSignedUsd(rep.cum_actual_usd) : '—';
      v3.className = (rep.cum_actual_usd || 0) > 0 ? 'up' : (rep.cum_actual_usd || 0) < 0 ? 'down' : '';

      l4.textContent = 'Peak TPEA (§16.11)';
      const pk = Math.max(finite(live.peak_tpea_usd) || 0, finite(rep.peak_tpea_usd) || 0);
      v4.textContent = pk > 0 ? fmtUsd(pk) : '—';
      v4.className = '';
      return;
    }

    if (!pack || !pack.available || !sl) {
      l1.textContent = 'Expected P&L';
      v1.textContent = '—';
      v1.className = '';
      l2.textContent = 'Actual P&L';
      v2.textContent = '—';
      v2.className = '';
      l3.textContent = 'Cleared · MW';
      v3.textContent = '0/0 · 0 MW';
      v3.className = '';
      l4.textContent = '§4.4.10 DAM Credit';
      v4.textContent = '—';
      v4.className = '';
      return;
    }

    l1.textContent = 'Expected P&L';
    v1.textContent = fmtSignedUsd(sl.expected_usd);
    v1.className = 'ev';

    l2.textContent = sl.stage === 'INTRADAY_LIVE' ? 'Actual P&L (Partial RT)' : 'Actual P&L';
    if (!sl.has_rt || finite(sl.actual_usd) === null) {
      v2.textContent = 'Pending RT';
      v2.className = 'pending';
    } else {
      v2.textContent = fmtSignedUsd(sl.actual_usd);
      v2.className = sl.actual_usd > 0 ? 'up' : sl.actual_usd < 0 ? 'down' : '';
    }

    l3.textContent = 'Cleared · MW';
    v3.textContent = `${sl.cleared_orders}/${sl.n_orders} · ${mwFmt.format(sl.mw || 0)} MW`;
    v3.className = '';

    l4.textContent = '§4.4.10 DAM Credit';
    v4.textContent = fmtUsd(sl.credit_usd);
    v4.className = '';
  }

  function renderSleeveBreakdown() {
    const list = $('model-list');
    const badge = $('model-hub-hour');
    const foot = $('model-hub-foot');
    const pack = currentDayPack();

    if (pack && pack.available) {
      const reg = pack.regime === 'prospective_live' ? 'Prospective' : 'OOS Replay';
      const shortStage =
        pack.stage === 'DAM_CLEARED' || pack.stage === 'PRE_DAM_PENDING'
          ? 'Pending RT'
          : STAGE_LABEL[pack.stage] || pack.stage;
      badge.textContent = `${reg} · ${shortStage}`;
    } else {
      badge.textContent = `${fmtDayShort(state.day)} · Not active`;
    }

    const sleeves = (pack && pack.book && pack.book.sleeves) || {};
    const ebData = pack && pack.available ? sleeves.energy_bid : null;
    const ebStandby = ebData && (ebData.n_orders || 0) === 0;
    const items = [
      {
        id: 'all',
        name: 'Combined Book',
        sub: '$500k Paper',
        color: COLORS.combined,
        data: pack && pack.available ? pack.book : null,
      },
      {
        id: 'energy_offer',
        name: 'Energy Offers',
        sub: 'DAM Sell · All-19',
        color: COLORS.eo,
        data: pack && pack.available ? sleeves.energy_offer : null,
      },
      {
        id: 'energy_bid',
        name: 'Energy Bids',
        sub: ebStandby ? 'Standby · RT spike' : 'DAM Buy · RT spike',
        color: COLORS.eb,
        data: ebData,
      },
      {
        id: 'as_offer',
        name: 'Ancillary Svc',
        sub: 'RTC+B AS',
        color: COLORS.as,
        data: pack && pack.available ? sleeves.as_offer : null,
      },
    ];

    list.replaceChildren();
    for (const item of items) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'hub-row';
      btn.setAttribute('aria-pressed', String(state.sleeve === item.id));
      btn.disabled = !pack || !pack.available;

      const nameWrap = el('span', null, 'model-row-name');
      const titleLine = el('span', null, 'hub-name');
      const dot = document.createElement('i');
      dot.className = 'dot';
      dot.style.background = item.color;
      titleLine.append(dot, document.createTextNode(item.name));
      nameWrap.append(titleLine, el('small', item.sub));
      btn.append(nameWrap);

      if (item.data) {
        const d = item.data;
        const isCashStandby = item.id === 'energy_bid' && (d.n_orders || 0) === 0;
        const ordCell = el('span', null, 'model-hub-cell');
        if (isCashStandby) {
          ordCell.append(el('strong', '0/0'), el('small', '0 MW · Cash'));
        } else {
          ordCell.append(
            el('strong', `${d.cleared_orders}/${d.n_orders}`),
            el('small', `${mwFmt.format(d.mw || 0)} MW`),
          );
        }

        const expCell = el('span', null, 'model-hub-cell');
        expCell.append(el('strong', fmtSignedUsd(d.expected_usd), isCashStandby ? '' : 'ev-val'), el('small', isCashStandby ? 'Standby' : 'Ex-ante'));

        const actCell = el('span', null, 'model-hub-cell');
        if (isCashStandby) {
          actCell.append(el('strong', '$0.00'), el('small', 'In cash'));
        } else if (!d.has_rt || finite(d.actual_usd) === null) {
          const subLbl = d.stage === 'PRE_DAM_PENDING' ? 'Pre-DAM' : 'DA cleared';
          actCell.append(el('strong', 'Pending RT', 'pending-val'), el('small', subLbl));
        } else {
          const subLbl = d.stage === 'SETTLED' ? 'Settled' : 'Partial RT';
          actCell.append(el('strong', fmtSignedUsd(d.actual_usd), toneClass(d.actual_usd)), el('small', subLbl));
        }
        btn.append(ordCell, expCell, actCell);
      } else {
        btn.append(el('span', '—', 'unreported'), el('span', '—', 'unreported'), el('span', '—', 'unreported'));
      }

      btn.addEventListener('click', () => {
        state.sleeve = item.id;
        renderAll();
      });
      list.append(btn);
    }

    const live = totals.prospective_live || {};
    const rep = totals.out_of_sample_replay || {};
    foot.replaceChildren();

    const r1 = el('div', null, 'model-hub-foot-row');
    r1.append(
      el('span', `Prospective Paper (Dec 20+ · ${live.n_days || 0}d)`),
      el(
        'strong',
        (live.n_days || 0) > 0
          ? live.has_rt
            ? `Actual ${fmtSignedUsd(live.cum_actual_usd)} (${fmtPct(returnPct(live.cum_actual_usd, posted), 3)}) · Exp ${fmtSignedUsd(live.cum_exp_usd)}`
            : `Exp ${fmtSignedUsd(live.cum_exp_usd)} · Actual Pending RT`
          : 'Pending first live day',
        live.has_rt ? toneClass(live.cum_actual_usd) : '',
      ),
    );
    foot.append(r1);

    const r2 = el('div', null, 'model-hub-foot-row');
    r2.append(
      el('span', `OOS Replay (Dec 9–17 · ${rep.n_days || 0}d offline)`),
      el(
        'strong',
        (rep.n_days || 0) > 0
          ? `Actual ${fmtSignedUsd(rep.cum_actual_usd)} (${fmtPct(returnPct(rep.cum_actual_usd, posted), 2)} RoC) · Exp ${fmtSignedUsd(rep.cum_exp_usd)}`
          : '—',
        toneClass(rep.cum_actual_usd),
      ),
    );
    foot.append(r2);
  }

  function drawStatementDates(grid, cr) {
    const dates = cr.statement_schedule;
    if (!cr.active || !dates?.da || !dates?.rt) return;
    const panel = el('div', null, 'settlement-strip');
    const table = el('table', null, 'settlement-table');
    const heading = el('caption', `Settlement schedule · ${fmtDayShort(cr.day)} delivery`);
    const head = el('thead');
    const labels = el('tr');
    for (const name of ['Market', 'Statement', 'If payable', 'If receivable']) {
      const th = el('th', name);
      th.scope = 'col';
      labels.append(th);
    }
    head.append(labels);
    const body = el('tbody');
    for (const [name, leg] of [['Day-ahead', dates.da], ['Initial RT', dates.rt]]) {
      const tr = el('tr');
      const th = el('th', name);
      th.scope = 'row';
      tr.append(th);
      for (const field of ['post', 'payable', 'receivable']) {
        const cell = el('td');
        const time = el('time', fmtDayShort(leg[field]));
        time.dateTime = leg[field];
        time.title = fmtDayFull(leg[field]);
        cell.append(time);
        tr.append(cell);
      }
      body.append(tr);
    }
    table.append(heading, head, body);
    const detail = el('p', 'Payment dates depend on the net invoice. All amounts are simulated.');
    panel.append(table, detail);
    grid.append(panel);
  }

  function renderCollateralPanel() {
    const grid = $('model-ercot-grid');
    const statusPill = $('model-ercot-status');
    const noteEl = $('model-ercot-note');
    const pack = currentDayPack();
    const cr = pack && pack.credit;
    if (!grid || !cr) return;

    const st = cr.credit_status || 'STANDBY';
    const labels = {
      WITHIN_PAPER_LIMIT: 'Paper · Within limit',
      HEALTHY: 'Paper estimate',
      LIMIT_BREACH: 'Paper · Over limit',
      COLLATERAL_CALL: 'Paper · Over limit',
      ACLD_CAPPED: 'Paper · Capped',
      WARNING: 'Paper · Near limit',
      STANDBY: 'Paper · Inactive',
      UNOBSERVED: 'Paper · Incomplete',
    };
    const stCls = ['LIMIT_BREACH', 'COLLATERAL_CALL'].includes(st)
      ? 'danger'
      : ['WARNING', 'ACLD_CAPPED', 'UNOBSERVED'].includes(st)
        ? 'warn'
        : st === 'WITHIN_PAPER_LIMIT'
          ? 'live'
          : 'missed';
    statusPill.textContent = labels[st] || 'Paper estimate';
    statusPill.className = `book-tag ${stCls}`;

    const isPendingRt = cr.stage === 'DAM_CLEARED' || cr.stage === 'PRE_DAM_PENDING';
    const utilPct = Number(cr.util_working_pct || 0);
    const colTone = !cr.active ? '' : utilPct >= 80 ? 'negative' : utilPct >= 50 ? 'ev' : 'positive';
    const point = series.find(item => item.day === state.day);
    const actual = point?.cum_actual_usd;
    const pct = returnPct(actual, cr.total_posted_usd);
    const workingPct = returnPct(actual, cr.working_collateral_usd);
    const rocMain = !cr.active ? '—' : isPendingRt ? 'Pending RT' : fmtPct(pct, 3);
    const rocSub = !cr.active
      ? 'No open exposure on inactive day'
      : isPendingRt
        ? `Expected for this day ${fmtPct(returnPct(pack.book?.expected_usd, cr.total_posted_usd), 3)}`
        : `${fmtPct(workingPct, 3)} on working capital${cr.stage === 'INTRADAY_LIVE' ? ' · Partial RT' : ''}`;

    const unsettledCash = finite(cr.pending_completed_usd);
    const cash = finite(cr.modeled_cash_through_day_usd);
    const workingNow = Math.max(0, (finite(cr.tcl_usd) || 0) - (finite(cr.independent_amount_usd) || 0));
    const count = cr.pending_complete_days;
    const lagDetail = (unsettledCash !== null && count > 0)
      ? `${fmtSignedUsd(unsettledCash)} pending in simulation from ${count} delivery ${count === 1 ? 'day' : 'days'}`
      : cash !== null && Math.abs(cash) >= 0.01
        ? `${fmtSignedUsd(cash)} modeled cash`
        : cr.active ? 'No completed cash flow' : 'Inactive';

    const cards = [
      {
        label: 'Modeled Capital',
        value: fmtUsd(cr.tcl_usd),
        sub: `${fmtUsd(cr.independent_amount_usd)} IA · ${fmtUsd(workingNow)} working · ${lagDetail}`,
        tone: '',
      },
      {
        label: 'Modeled exposure',
        value: fmtUsd(cr.tpea_usd),
        sub: cr.active
          ? `${utilPct.toFixed(2)}% of working collateral · ${fmtUsd(cr.acld_post_dam_usd)} headroom`
          : 'No active paper orders',
        tone: colTone,
      },
      {
        label: isPendingRt ? 'Daily paper return' : 'Cumulative paper return',
        value: rocMain,
        sub: rocSub,
        tone: !cr.active ? '' : isPendingRt ? 'ev' : toneClass(pct),
      },
    ];

    grid.replaceChildren();
    for (const c of cards) {
      const box = el('div', null, 'ercot-kpi');
      box.append(el('span', c.label), el('strong', c.value, c.tone), el('small', c.sub));
      grid.append(box);
    }
    drawStatementDates(grid, cr);

    if (noteEl) noteEl.textContent = '';
  }

  function renderChart() {
    const titleEl = $('model-profile-title');
    const axisLabel = $('model-chart-axis-label');
    if (state.chartMode === 'cumulative') {
      titleEl.textContent = 'Cumulative expected vs. actual · Separated by regime';
      axisLabel.textContent = 'Delivery date · Click any day to inspect';
      drawCumulativeChart();
    } else {
      const suffix =
        state.sleeve === 'energy_offer'
          ? ' · Energy Offers'
          : state.sleeve === 'energy_bid'
            ? ' · Energy Bids'
            : state.sleeve === 'as_offer'
              ? ' · Ancillary Services'
              : '';
      titleEl.textContent = `Hourly expected vs. actual P&L${suffix}`;
      axisLabel.textContent = 'Delivery hour · CT · Click a bar to filter hours';
      drawHourlyChart();
    }
  }

  function drawHourlyChart() {
    const box = $('model-fc-chart');
    const legend = $('model-fc-legend');
    const tip = $('model-fc-tip');
    tip.hidden = true;
    box.replaceChildren();
    legend.replaceChildren();

    const pack = currentDayPack();
    const hourly = (pack && pack.hourly) || [];
    if (!pack || !pack.available || !hourly.length) {
      const msg = el(
        'p',
        `Strategy was not active on ${fmtDayFull(state.day)} (prospective paper record started Dec 20, 2026; zero retrospective backfill).`,
        'empty',
      );
      msg.style.padding = '72px 20px';
      msg.style.textAlign = 'center';
      msg.style.color = '#b2ada6';
      box.append(msg);
      return;
    }

    const w = Math.max(300, box.clientWidth || 720);
    const h = Math.max(200, box.clientHeight || 224);
    const pad = { l: 50, r: 14, t: 14, b: 28 };
    const pw = w - pad.l - pad.r;
    const ph = h - pad.t - pad.b;

    const dayHasRt = Boolean(pack.book && pack.book.has_rt);

    // Compute plotted bar values (Actual when RT exists, Expected when Pending RT) AND Expected reference markers
    const eoBar = hourly.map((r) => (r.eo_has_rt ? finite(r.eo_actual_usd) || 0 : finite(r.eo_exp_usd) || 0));
    const ebBar = hourly.map((r) => (r.eb_has_rt ? finite(r.eb_actual_usd) || 0 : finite(r.eb_exp_usd) || 0));
    const asBar = hourly.map((r) => (r.as_has_rt ? finite(r.as_actual_usd) || 0 : finite(r.as_exp_usd) || 0));
    const expRef = hourly.map((r) => rowExp(r) || 0);
    const singleBar = hourly.map((r) => {
      const act = rowActual(r);
      return act !== null ? act : rowExp(r) || 0;
    });

    let yMin = 0;
    let yMax = 0;
    for (let i = 0; i < 24; i++) {
      yMax = Math.max(yMax, expRef[i]);
      yMin = Math.min(yMin, expRef[i]);
      if (state.sleeve === 'all') {
        yMax = Math.max(yMax, Math.max(0, eoBar[i]) + Math.max(0, ebBar[i]) + Math.max(0, asBar[i]));
        yMin = Math.min(yMin, Math.min(0, eoBar[i]) + Math.min(0, ebBar[i]) + Math.min(0, asBar[i]));
      } else {
        yMax = Math.max(yMax, singleBar[i]);
        yMin = Math.min(yMin, singleBar[i]);
      }
    }
    if (yMax === yMin) yMax = 10;
    const span = Math.max(1, yMax - yMin);
    yMax += span * 0.14;
    if (yMin < 0) yMin -= span * 0.14;

    const yPos = (v) => pad.t + ((yMax - v) / (yMax - yMin)) * ph;
    const zeroY = yPos(0);
    const stepX = pw / 24;
    const labels = axisLabels(24, stepX, 24, state.hour);
    const barW = Math.max(6, Math.min(20, stepX * 0.62));

    const svg = svgEl('svg', { viewBox: `0 0 ${w} ${h}`, role: 'img', 'aria-label': 'Hourly Expected vs Actual P&L' });
    for (let t = 0; t <= 4; t++) {
      const tv = yMin + ((yMax - yMin) * t) / 4;
      const y = yPos(tv);
      svg.append(svgEl('line', { x1: pad.l, x2: w - pad.r, y1: y, y2: y, stroke: '#2c2a2e', 'stroke-width': 1 }));
      svg.append(svgEl('text', { x: pad.l - 7, y: y + 4, 'text-anchor': 'end' }, `$${Math.round(tv)}`));
    }
    svg.append(svgEl('line', { x1: pad.l, x2: w - pad.r, y1: zeroY, y2: zeroY, stroke: '#5c5853', 'stroke-width': 1.25 }));

    for (let i = 0; i < 24; i++) {
      const row = hourly[i];
      const cx = pad.l + stepX * (i + 0.5);
      const bx = cx - barW / 2;
      const isSelected = state.hour === i;
      const hrHasRt = rowHasRt(row);

      if (isSelected) {
        svg.append(svgEl('rect', { x: pad.l + stepX * i + 1, y: pad.t, width: Math.max(2, stepX - 2), height: ph, fill: '#f6c8761c', rx: 4 }));
      }
      if (state.sleeve === 'all') {
        let posTop = 0;
        let negBot = 0;
        for (const [val, fill, isRtSeg] of [
          [eoBar[i], COLORS.eo, Boolean(row.eo_has_rt)],
          [ebBar[i], COLORS.eb, Boolean(row.eb_has_rt)],
          [asBar[i], COLORS.asBar, Boolean(row.as_has_rt)],
        ]) {
          if (Math.abs(val) < 0.005) continue;
          const y1 = val >= 0 ? yPos(posTop + val) : yPos(negBot);
          const y2 = val >= 0 ? yPos(posTop) : yPos(negBot + val);
          if (val >= 0) posTop += val;
          else negBot += val;
          const attrs = {
            x: bx,
            y: Math.min(y1, y2),
            width: barW,
            height: Math.max(2, Math.abs(y2 - y1)),
            fill,
            opacity: isRtSeg ? 0.94 : 0.52,
            rx: 2,
          };
          if (!isRtSeg) {
            attrs.stroke = fill;
            attrs['stroke-width'] = 1;
            attrs['stroke-dasharray'] = '2.5 2';
          }
          svg.append(svgEl('rect', attrs));
        }
      } else {
        const val = singleBar[i];
        if (Math.abs(val) >= 0.005) {
          const y1 = yPos(Math.max(0, val));
          const y2 = yPos(Math.min(0, val));
          const fill = val < 0 ? COLORS.neg : state.sleeve === 'energy_offer' ? COLORS.eo : state.sleeve === 'energy_bid' ? COLORS.eb : COLORS.asBar;
          const attrs = {
            x: bx,
            y: Math.min(y1, y2),
            width: barW,
            height: Math.max(2, Math.abs(y2 - y1)),
            fill,
            opacity: hrHasRt ? 0.94 : 0.52,
            rx: 2,
          };
          if (!hrHasRt) {
            attrs.stroke = fill;
            attrs['stroke-width'] = 1;
            attrs['stroke-dasharray'] = '2.5 2';
          }
          svg.append(svgEl('rect', attrs));
        }
      }

      // Overlay crisp Expected reference tick on hours where Actual RT is plotted
      if (hrHasRt && row.n_orders > 0 && Math.abs(expRef[i]) >= 0.005) {
        const ey = yPos(expRef[i]);
        svg.append(svgEl('line', { x1: bx - 1.5, x2: bx + barW + 1.5, y1: ey, y2: ey, stroke: '#141316', 'stroke-width': 3.6, 'stroke-linecap': 'round' }));
        svg.append(svgEl('line', { x1: bx - 1.5, x2: bx + barW + 1.5, y1: ey, y2: ey, stroke: COLORS.expMarker, 'stroke-width': 2, 'stroke-linecap': 'round' }));
      }

      if (labels.has(i)) {
        svg.append(svgEl('text', { x: cx, y: h - 8, 'text-anchor': 'middle', class: isSelected ? 'selected-tick' : '' }, fmtHourTick(i)));
      }

      const hit = svgEl('rect', { x: pad.l + stepX * i, y: pad.t, width: stepX, height: ph, fill: 'transparent', style: 'cursor:pointer' });
      hit.addEventListener('mouseenter', () => {
        tip.hidden = false;
        const expV = rowExp(row);
        const actV = rowActual(row);
        const stageTxt = hrHasRt ? (STAGE_LABEL[row.stage] || row.stage) : 'DA cleared · Pending RT';
        const lines = [el('strong', `${fmtHourRangeHe(row.hour)} CT · ${stageTxt}`)];
        if (state.sleeve === 'all') {
          const ebPartExp = (row.eb_mw || 0) > 0 ? ` · Bid ${fmtSignedUsd(row.eb_exp_usd)}` : '';
          lines.push(
            el('div', `Expected: ${fmtSignedUsd(expV)} (Offer ${fmtSignedUsd(row.eo_exp_usd)}${ebPartExp} · AS ${fmtSignedUsd(row.as_exp_usd)})`),
          );
          if (actV !== null) {
            const eoActStr = row.eo_has_rt ? fmtSignedUsd(row.eo_actual_usd) : 'Pending RT';
            const ebActPart = (row.eb_mw || 0) > 0 ? ` · Bid ${row.eb_has_rt ? fmtSignedUsd(row.eb_actual_usd) : 'Pending RT'}` : '';
            const asActStr = row.as_has_rt ? fmtSignedUsd(row.as_actual_usd) : 'Pending RT';
            lines.push(el('div', `Actual: ${fmtSignedUsd(actV)} (Offer ${eoActStr}${ebActPart} · AS ${asActStr})`));
          } else {
            lines.push(el('div', `Actual: Pending RT (${row.n_cleared}/${row.n_orders} cleared)`));
          }
        } else {
          lines.push(el('div', `Expected: ${fmtSignedUsd(expV)}`));
          if (actV !== null) {
            lines.push(el('div', `Actual: ${fmtSignedUsd(actV)}`));
          } else {
            lines.push(el('div', 'Actual: Pending RT'));
          }
        }
        tip.replaceChildren(...lines);
        tip.style.left = Math.min(Math.max(12, cx - 122), Math.max(12, w - 255)) + 'px';
        tip.style.top = '18px';
      });
      hit.addEventListener('click', () => {
        state.hour = state.hour === i ? null : i;
        renderAll();
      });
      svg.append(hit);
    }
    svg.addEventListener('mouseleave', () => {
      tip.hidden = true;
    });
    box.append(svg);

    const addSw = (label, color, cls) => {
      const sp = el('span');
      const sw = document.createElement('i');
      if (cls) sw.className = cls;
      sw.style.setProperty('--key', color);
      sp.append(sw, document.createTextNode(label));
      legend.append(sp);
    };
    const modeTag = dayHasRt ? 'Actual' : 'Expected';
    if (state.sleeve === 'all' || state.sleeve === 'energy_offer') addSw(`Offers (${modeTag})`, COLORS.eo);
    if (state.sleeve === 'all' || state.sleeve === 'energy_bid') addSw(`Bids (${modeTag})`, COLORS.eb);
    if (state.sleeve === 'all' || state.sleeve === 'as_offer') addSw(`AS (${modeTag})`, COLORS.asBar);
    if (dayHasRt) addSw('Expected P&L', COLORS.expMarker, 'line');
    else legend.append(el('span', '· Actual: Pending RT'));
  }

  function drawCumulativeChart() {
    const box = $('model-fc-chart');
    const legend = $('model-fc-legend');
    const tip = $('model-fc-tip');
    tip.hidden = true;
    box.replaceChildren();
    legend.replaceChildren();
    if (!series.length) return;

    const w = Math.max(300, box.clientWidth || 720);
    const h = Math.max(200, box.clientHeight || 224);
    const pad = { l: 56, r: 26, t: 16, b: 28 };
    const pw = w - pad.l - pad.r;
    const ph = h - pad.t - pad.b;

    let yMin = 0;
    let yMax = 100;
    for (const pt of series) {
      for (const v of [finite(pt.cum_actual_usd), finite(pt.cum_exp_usd)]) {
        if (v !== null) {
          yMin = Math.min(yMin, v);
          yMax = Math.max(yMax, v);
        }
      }
    }
    const span = Math.max(10, yMax - yMin);
    yMax += span * 0.14;
    if (yMin < 0) yMin -= span * 0.14;

    const xPos = (i) => pad.l + (series.length === 1 ? pw / 2 : (pw * i) / (series.length - 1));
    const yPos = (v) => pad.t + ((yMax - v) / (yMax - yMin)) * ph;
    const svg = svgEl('svg', { viewBox: `0 0 ${w} ${h}`, role: 'img', 'aria-label': 'Cumulative Expected vs Actual P&L' });

    for (let t = 0; t <= 4; t++) {
      const tv = yMin + ((yMax - yMin) * t) / 4;
      const y = yPos(tv);
      svg.append(svgEl('line', { x1: pad.l, x2: w - pad.r, y1: y, y2: y, stroke: '#2c2a2e', 'stroke-width': 1 }));
      svg.append(svgEl('text', { x: pad.l - 7, y: y + 4, 'text-anchor': 'end' }, `$${Math.round(tv)}`));
    }
    svg.append(svgEl('line', { x1: pad.l, x2: w - pad.r, y1: yPos(0), y2: yPos(0), stroke: '#5c5853', 'stroke-width': 1.2 }));

    const firstGap = series.findIndex((p) => !p.available);
    const firstLive = series.findIndex((p) => p.regime === 'prospective_live');
    if (firstGap >= 0 && firstLive > firstGap) {
      const gx1 = xPos(firstGap) - 10;
      const gx2 = xPos(firstLive) - 10;
      if (gx2 > gx1) svg.append(svgEl('rect', { x: gx1, y: pad.t, width: gx2 - gx1, height: ph, fill: '#ffffff08' }));
    }

    const drawSeg = (reg, key, color, dashed, width = 2.4) => {
      const pts = [];
      series.forEach((p, i) => {
        if (p.regime === reg && finite(p[key]) !== null) pts.push([xPos(i), yPos(p[key])]);
      });
      if (pts.length >= 2) {
        const dPath = pts.map(([x, y], idx) => `${idx === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
        const attrs = { d: dPath, fill: 'none', stroke: color, 'stroke-width': width };
        if (dashed) attrs['stroke-dasharray'] = '5 4';
        svg.append(svgEl('path', attrs));
      }
    };
    drawSeg('out_of_sample_replay', 'cum_exp_usd', COLORS.expLine, true, 1.8);
    drawSeg('out_of_sample_replay', 'cum_actual_usd', COLORS.replay, false, 2.6);
    drawSeg('prospective_live', 'cum_exp_usd', COLORS.expLine, true, 1.8);
    drawSeg('prospective_live', 'cum_actual_usd', COLORS.live, false, 2.6);

    const stepX = series.length > 1 ? pw / (series.length - 1) : pw;
    const labels = axisLabels(series.length, stepX, 50, series.findIndex(pt => pt.day === state.day));
    series.forEach((pt, i) => {
      const cx = xPos(i);
      const isSelected = pt.day === state.day;
      if (pt.available) {
        const expC = finite(pt.cum_exp_usd);
        const actC = finite(pt.cum_actual_usd);
        if (expC !== null) {
          svg.append(
            svgEl('circle', {
              cx,
              cy: yPos(expC),
              r: isSelected && actC === null ? 5.5 : 3.2,
              fill: actC === null ? '#181719' : COLORS.expLine,
              stroke: COLORS.expLine,
              'stroke-width': actC === null ? 2.2 : 1.2,
            }),
          );
        }
        if (actC !== null) {
          const col = pt.regime === 'prospective_live' ? COLORS.live : COLORS.replay;
          svg.append(
            svgEl('circle', {
              cx,
              cy: yPos(actC),
              r: isSelected ? 5.5 : 3.6,
              fill: col,
              stroke: isSelected ? '#ffffff' : '#181719',
              'stroke-width': isSelected ? 2 : 1.2,
            }),
          );
        }
      }
      if (labels.has(i)) {
        svg.append(svgEl('text', { x: cx, y: h - 8, 'text-anchor': 'middle', class: isSelected ? 'selected-tick' : '' }, fmtDayShort(pt.day)));
      }
      const hit = svgEl('rect', { x: Math.max(pad.l, cx - stepX / 2), y: pad.t, width: Math.max(12, stepX), height: ph, fill: 'transparent', style: 'cursor:pointer' });
      hit.addEventListener('mouseenter', () => {
        tip.hidden = false;
        const regLbl = pt.regime === 'prospective_live' ? 'Prospective Paper' : pt.regime === 'out_of_sample_replay' ? 'OOS Replay (offline)' : 'Not active';
        if (pt.available) {
          const actDayStr = pt.has_rt ? fmtSignedUsd(pt.actual_usd) : 'Pending RT';
          const actCumStr = pt.has_rt && finite(pt.cum_actual_usd) !== null ? fmtSignedUsd(pt.cum_actual_usd) : 'Pending RT';
          tip.replaceChildren(
            el('strong', `${fmtDayFull(pt.day)} · ${regLbl}`),
            el('div', `Daily Expected: ${fmtSignedUsd(pt.expected_usd)} · Actual: ${actDayStr}`),
            el('div', `Regime Cum Exp: ${fmtSignedUsd(pt.cum_exp_usd)} · Cum Actual: ${actCumStr}`),
            el('div', `Cleared: ${pt.cleared_orders}/${pt.n_orders} · MW: ${mwFmt.format(pt.total_mw || 0)}`),
          );
        } else {
          tip.replaceChildren(el('strong', `${fmtDayFull(pt.day)} · ${regLbl}`), el('div', 'Prospective record started Dec 20 (zero backfill).'));
        }
        tip.style.left = Math.min(Math.max(12, cx - 125), Math.max(12, w - 260)) + 'px';
        tip.style.top = '18px';
      });
      hit.addEventListener('click', () => {
        if (pt.day !== state.day) {
          state.day = pt.day;
          state.hour = null;
          renderAll();
        }
      });
      svg.append(hit);
    });
    svg.addEventListener('mouseleave', () => {
      tip.hidden = true;
    });
    box.append(svg);

    const addLine = (label, color, cls) => {
      const sp = el('span');
      const sw = document.createElement('i');
      sw.className = cls;
      sw.style.setProperty('--key', color);
      sp.append(sw, document.createTextNode(label));
      legend.append(sp);
    };
    addLine('OOS Replay Actual', COLORS.replay, 'line');
    addLine('Prospective Actual', COLORS.live, 'line');
    addLine('Expected P&L', COLORS.expLine, 'dashed');
  }

  const HOURLY_COLS = [
    { key: 'hour', label: 'Delivery Hour · CT', align: 'left' },
    { key: 'eo_mw', label: 'Offer MW' },
    { key: 'eb_mw', label: 'Bid MW' },
    { key: 'as_mw', label: 'AS MW' },
    { key: 'n_cleared', label: 'Cleared' },
    { key: 'exp_val', label: 'Expected $' },
    { key: 'act_val', label: 'Actual $' },
    { key: 'stage', label: 'Status', align: 'left' },
  ];

  const LOCATION_COLS = [
    { key: 'name', label: 'Location / Product', align: 'left' },
    { key: 'type', label: 'Type', align: 'left' },
    { key: 'instrument', label: 'Instrument', align: 'left' },
    { key: 'n_hours', label: 'Active Hours', align: 'left' },
    { key: 'mw', label: 'MW (Clr / Sub)' },
    { key: 'expected_usd', label: 'Expected $' },
    { key: 'actual_usd', label: 'Actual $' },
  ];

  function renderTable() {
    const thead = $('model-table-head');
    const tbody = $('model-table-rows');
    const titleEl = $('model-table-title');
    const badge = $('model-row-count');
    const noteEl = $('model-table-note');
    const pack = currentDayPack();

    if (state.tableTab === 'locations') {
      const sleeveLbl =
        state.sleeve === 'energy_offer'
          ? ' · Energy Offers'
          : state.sleeve === 'energy_bid'
            ? ' · Energy Bids'
            : state.sleeve === 'as_offer'
              ? ' · Ancillary Services'
              : '';
      titleEl.textContent = `Book Locations & Products${sleeveLbl}`;

      const trHead = document.createElement('tr');
      for (const col of LOCATION_COLS) {
        const th = document.createElement('th');
        th.scope = 'col';
        if (col.align === 'left') th.className = 'left-align';
        if (state.locSortCol === col.key) th.setAttribute('aria-sort', state.locSortAsc ? 'ascending' : 'descending');
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.append(document.createTextNode(col.label));
        const ico = svgEl('svg', { 'aria-hidden': 'true', class: 'icon' });
        ico.append(svgEl('use', { href: '#ic-sort' }));
        btn.append(ico);
        btn.addEventListener('click', () => {
          if (state.locSortCol === col.key) state.locSortAsc = !state.locSortAsc;
          else {
            state.locSortCol = col.key;
            state.locSortAsc = col.align === 'left';
          }
          renderTable();
        });
        th.append(btn);
        trHead.append(th);
      }
      thead.replaceChildren(trHead);
      tbody.replaceChildren();

      const rawLocs = (pack && pack.available && pack.locations) || [];
      let locs = rawLocs.filter((loc) => state.sleeve === 'all' || loc.sleeve === state.sleeve);
      if (!locs.length) {
        badge.textContent = '0 active locations';
        const tr = document.createElement('tr');
        const emptyMsg =
          pack && pack.available && state.sleeve === 'energy_bid'
            ? `Energy Bids held 0 MW cash standby on ${fmtDayFull(state.day)} (no underpriced RT-spike setup met the pre-cutoff gate).`
            : `No active book locations on ${fmtDayFull(state.day)}.`;
        const td = el('td', emptyMsg, 'model-empty-row');
        td.colSpan = LOCATION_COLS.length;
        tr.append(td);
        tbody.append(tr);
        noteEl.textContent =
          'Displays daily portfolio exposure aggregated by ERCOT Hub, Load Zone, Resource Node, and Ancillary Service product for full geographic transparency.';
        return;
      }

      const dir = state.locSortAsc ? 1 : -1;
      locs = [...locs].sort((a, b) => {
        const va = a[state.locSortCol];
        const vb = b[state.locSortCol];
        if (va === vb) return String(a.code).localeCompare(String(b.code));
        if (va === null || va === undefined) return 1;
        if (vb === null || vb === undefined) return -1;
        if (typeof va === 'number' && typeof vb === 'number') return (va - vb) * dir;
        return String(va || '').localeCompare(String(vb || '')) * dir;
      });

      const totLocMw = locs.reduce((acc, x) => acc + (x.mw || 0), 0);
      const uniquePts = new Set(locs.map((x) => x.code)).size;
      badge.textContent = `${uniquePts} active ${uniquePts === 1 ? 'location' : 'locations'} · ${mwFmt.format(totLocMw)} MW`;

      for (const loc of locs) {
        const tr = document.createElement('tr');
        const tdName = el('td', null, 'left-align');
        tdName.append(el('strong', loc.name), document.createTextNode(' '), el('small', loc.code, 'unreported'));

        const tdType = el('td', loc.type, 'left-align');

        const tdInst = el('td', null, 'left-align');
        const slCls = loc.sleeve === 'energy_offer' ? 'eo' : loc.sleeve === 'energy_bid' ? 'eb' : 'as';
        tdInst.append(el('span', loc.instrument, `book-tag ${slCls}`));

        const tdHrs = el('td', `${loc.hours_summary} (${loc.n_hours}h)`, 'left-align');
        const tdMw = el('td', `${mwFmt.format(loc.cleared_mw || 0)} / ${mwFmt.format(loc.mw || 0)}`);
        const tdExp = el('td', fmtSignedUsd(loc.expected_usd), 'ev-cell');
        const tdAct =
          loc.has_rt && finite(loc.actual_usd) !== null
            ? el('td', fmtSignedUsd(loc.actual_usd), toneClass(loc.actual_usd))
            : el('td', 'Pending RT', 'pending-cell');

        tr.append(tdName, tdType, tdInst, tdHrs, tdMw, tdExp, tdAct);
        tbody.append(tr);
      }
      noteEl.textContent =
        'Portfolio exposure aggregated by ERCOT Hub, Load Zone, Resource Node, and Ancillary Service product. Expected $ reflects ex-ante cleared expectations; Actual $ populates once Real-Time settlements publish.';
      return;
    }

    if (state.tableTab === 'receipts') {
      titleEl.textContent = 'Pre-Cutoff Audit & EWS Compliance Receipts';
      const receipts = summary.audit_receipts || [];
      const subSum = pack && pack.submission_summary;
      badge.textContent = `${receipts.length} live commitment ${receipts.length === 1 ? 'receipt' : 'receipts'}`;

      const trH = document.createElement('tr');
      for (const [lbl, left] of [
        ['Operating Day', true],
        ['Regime / Partition', true],
        ['Locked (UTC)', true],
        ['Orders · MW', false],
        ['§4.4.10 Credit', false],
        ['EWS Gates', true],
        ['Commitment SHA-256', true],
      ]) {
        const th = el('th', lbl, left ? 'left-align' : '');
        th.scope = 'col';
        trH.append(th);
      }
      thead.replaceChildren(trH);
      tbody.replaceChildren();

      if (subSum && (subSum.partitions || []).length) {
        for (const p of subSum.partitions) {
          const tr = document.createElement('tr');
          tr.append(
            el('td', fmtDayFull(state.day), 'left-align'),
            el('td', `${p.partition} BidSet (${(p.bytes / 1024).toFixed(1)} KB < 3 MB)`, 'left-align'),
            el('td', pack.lock_timestamp_utc ? pack.lock_timestamp_utc.slice(0, 19).replace('T', ' ') : 'Pre-09:30 CT', 'left-align'),
            el('td', `${p.n_offers} · ${mwFmt.format(p.total_mw || 0)} MW`),
            el('td', fmtUsd(p.dam_credit_usd)),
            (() => {
              const td = el('td', null, 'left-align');
              td.append(el('span', `${subSum.gates_passed}/${subSum.gates_total} PASS`, 'book-tag live'));
              return td;
            })(),
            el('td', `${p.sha256.slice(0, 16)}…`, 'bid-id-cell left-align'),
          );
          tbody.append(tr);
        }
      }
      for (const r of receipts) {
        const tr = document.createElement('tr');
        tr.append(
          el('td', fmtDayFull(r.operating_day), 'left-align'),
          el('td', `Ledger seq #${r.seq} · Pre-cutoff lock`, 'left-align'),
          el('td', (r.decision_timestamp_utc || '').slice(0, 19).replace('T', ' '), 'left-align'),
          el('td', 'Hash-chained'),
          el('td', '—'),
          (() => {
            const td = el('td', null, 'left-align');
            td.append(el('span', r.is_strictly_pre_cutoff ? 'PRE-09:30 CT' : 'POST-CUTOFF', `book-tag ${r.is_strictly_pre_cutoff ? 'live' : 'warn'}`));
            return td;
          })(),
          el('td', `${(r.entry_sha256 || '').slice(0, 16)}…`, 'bid-id-cell left-align'),
        );
        tbody.append(tr);
      }
      if (!tbody.childElementCount) {
        const tr = document.createElement('tr');
        const td = el('td', 'No active submission receipts for this date.', 'model-empty-row');
        td.colSpan = 7;
        tr.append(td);
        tbody.append(tr);
      }
      noteEl.textContent =
        'Cryptographic SHA-256 commitments prove daily dry-run orders were locked before the 09:30 AM Central cutoff without exposing live pre-delivery node coordinates or proprietary signals.';
      return;
    }

    const sleeveLabel =
      state.sleeve === 'energy_offer'
        ? ' · Energy Offers'
        : state.sleeve === 'energy_bid'
          ? ' · Energy Bids'
          : state.sleeve === 'as_offer'
            ? ' · Ancillary Services'
            : '';
    titleEl.textContent =
      state.hour === null
        ? `Hourly Portfolio Summary${sleeveLabel}`
        : `Hourly Portfolio Summary${sleeveLabel} · ${fmtHourRangeHe(state.hour)} CT`;

    const trHead = document.createElement('tr');
    for (const col of HOURLY_COLS) {
      const th = document.createElement('th');
      th.scope = 'col';
      if (col.align === 'left') th.className = 'left-align';
      if (state.sortCol === col.key) th.setAttribute('aria-sort', state.sortAsc ? 'ascending' : 'descending');
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.append(document.createTextNode(col.label));
      const ico = svgEl('svg', { 'aria-hidden': 'true', class: 'icon' });
      ico.append(svgEl('use', { href: '#ic-sort' }));
      btn.append(ico);
      btn.addEventListener('click', () => {
        if (state.sortCol === col.key) state.sortAsc = !state.sortAsc;
        else {
          state.sortCol = col.key;
          state.sortAsc = col.align === 'left';
        }
        renderTable();
      });
      th.append(btn);
      trHead.append(th);
    }
    thead.replaceChildren(trHead);
    tbody.replaceChildren();

    if (!pack || !pack.available || !(pack.hourly || []).length) {
      badge.textContent = '0 active hours';
      const tr = document.createElement('tr');
      const td = el(
        'td',
        `Strategy was not active on ${fmtDayFull(state.day)} (prospective paper record started Dec 20, 2026; zero retrospective backfill).`,
        'model-empty-row',
      );
      td.colSpan = HOURLY_COLS.length;
      tr.append(td);
      tbody.append(tr);
      noteEl.textContent = 'Select Dec 20 for prospective paper results or Dec 9–17 for offline out-of-sample replay.';
      return;
    }

    let rows = (pack.hourly || [])
      .filter((r) => {
        if (state.hour !== null && r.hour !== state.hour) return false;
        if (state.sleeve === 'energy_offer' && !(r.eo_mw > 0)) return false;
        if (state.sleeve === 'energy_bid' && !(r.eb_mw > 0)) return false;
        if (state.sleeve === 'as_offer' && !(r.as_mw > 0)) return false;
        return r.n_orders > 0;
      })
      .map((r) => {
        const expV = rowExp(r);
        const actV = rowActual(r);
        return { ...r, exp_val: expV, act_val: actV };
      });

    if (!rows.length && state.sleeve === 'energy_bid') {
      badge.textContent = '0 active hours · Cash standby';
      const tr = document.createElement('tr');
      const td = el(
        'td',
        `Energy Bids held 0 MW cash standby on ${fmtDayFull(state.day)} (no underpriced RT-spike setup met the pre-cutoff gate).`,
        'model-empty-row',
      );
      td.colSpan = HOURLY_COLS.length;
      tr.append(td);
      tbody.append(tr);
      noteEl.textContent =
        'Energy Bids stay in 0 MW cash by default and activate selectively on high-conviction gas-ramp / battery-cliff RT spike setups (see Dec 10 and Dec 13 in OOS Replay).';
      return;
    }

    const dir = state.sortAsc ? 1 : -1;
    rows = [...rows].sort((a, b) => {
      const va = a[state.sortCol];
      const vb = b[state.sortCol];
      if (va === vb) return a.hour - b.hour;
      if (va === null || va === undefined) return 1;
      if (vb === null || vb === undefined) return -1;
      if (typeof va === 'number' && typeof vb === 'number') return (va - vb) * dir;
      return String(va || '').localeCompare(String(vb || '')) * dir;
    });

    const totMw = rows.reduce((acc, r) => {
      if (state.sleeve === 'energy_offer') return acc + (r.eo_mw || 0);
      if (state.sleeve === 'energy_bid') return acc + (r.eb_mw || 0);
      if (state.sleeve === 'as_offer') return acc + (r.as_mw || 0);
      return acc + (r.eo_mw || 0) + (r.eb_mw || 0) + (r.as_mw || 0);
    }, 0);
    badge.textContent = `${rows.length} active hours · ${mwFmt.format(totMw)} MW`;

    for (const r of rows) {
      const tr = document.createElement('tr');
      if (state.hour === r.hour) tr.className = 'active-hour';
      const hrHasRt = r.act_val !== null;

      const tdHe = el('td', null, 'left-align');
      const heBtn = el('button', fmtHourRangeHe(r.hour), 'point-link');
      heBtn.type = 'button';
      heBtn.addEventListener('click', () => {
        state.hour = state.hour === r.hour ? null : r.hour;
        renderAll();
      });
      tdHe.append(heBtn);

      const tdEoMw = el('td', r.eo_mw > 0 ? mwFmt.format(r.eo_mw) : '—', r.eo_mw > 0 ? '' : 'unreported');
      const tdEbMw = el('td', r.eb_mw > 0 ? mwFmt.format(r.eb_mw) : '—', r.eb_mw > 0 ? '' : 'unreported');
      const tdAsMw = el('td', r.as_mw > 0 ? mwFmt.format(r.as_mw) : '—', r.as_mw > 0 ? '' : 'unreported');
      const tdOrd = el('td', `${r.n_cleared} / ${r.n_orders}`);
      const tdExp = el('td', fmtSignedUsd(r.exp_val), 'ev-cell');
      const tdAct = hrHasRt
        ? el('td', fmtSignedUsd(r.act_val), toneClass(r.act_val))
        : el('td', 'Pending RT', 'pending-cell');

      const tdSt = el('td', null, 'left-align');
      const stLbl = STAGE_LABEL[r.stage] || r.stage;
      const stCls = r.stage === 'SETTLED' ? 'live' : 'eval';
      tdSt.append(el('span', stLbl, `book-tag ${stCls}`));

      tr.append(tdHe, tdEoMw, tdEbMw, tdAsMw, tdOrd, tdExp, tdAct, tdSt);
      tbody.append(tr);
    }
    noteEl.textContent =
      'Expected $ shows the model’s pre-delivery expectation for cleared positions; Actual $ shows realized ERCOT settlement P&L once Real-Time prices publish ("Pending RT" before delivery). Switch to Book Locations to inspect every active Hub, Load Zone, Resource Node, and AS product.';
  }

  function renderAll() {
    $('model-content').hidden = false;
    syncControls();
    renderHeader();
    renderKpis();
    renderSleeveBreakdown();
    renderCollateralPanel();
    renderChart();
    renderTable();
  }

  // Wire controls
  $('model-date').addEventListener('change', (e) => {
    if (e.target.value) {
      state.day = e.target.value;
      state.hour = null;
      renderAll();
    }
  });
  $('model-prev').addEventListener('click', () => {
    const idx = series.findIndex((x) => x.day === state.day);
    if (idx > 0) {
      state.day = series[idx - 1].day;
      state.hour = null;
      renderAll();
    }
  });
  $('model-next').addEventListener('click', () => {
    const idx = series.findIndex((x) => x.day === state.day);
    if (idx >= 0 && idx < series.length - 1) {
      state.day = series[idx + 1].day;
      state.hour = null;
      renderAll();
    }
  });
  $('model-leg').addEventListener('change', (e) => {
    state.sleeve = e.target.value || 'all';
    renderAll();
  });
  $('model-hour').addEventListener('change', (e) => {
    state.hour = e.target.value === '' ? null : Number(e.target.value);
    renderAll();
  });
  $('model-clear-hour').addEventListener('click', () => {
    state.hour = null;
    renderAll();
  });
  const todayBtn = $('model-today-btn');
  if (todayBtn) {
    todayBtn.addEventListener('click', () => {
      const d = pickCurrentOperatingDay();
      if (d) {
        state.day = d;
        state.hour = null;
        renderAll();
      }
    });
  }
  const nextDamBtn = $('model-next-dam-btn');
  if (nextDamBtn) {
    nextDamBtn.addEventListener('click', () => {
      const d = pickNextDayDam();
      if (d) {
        state.day = d;
        state.hour = null;
        renderAll();
      }
    });
  }

  document.querySelectorAll('#model-chart-mode button').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.chartMode = btn.dataset.cmode || 'hourly';
      renderAll();
    });
  });
  document.querySelectorAll('#model-book-view button').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.tableTab = btn.dataset.bview || 'hourly';
      renderAll();
    });
  });

  // Methodology dialog
  const infoDlg = $('model-info');
  const openBtn = $('model-method-open');
  const closeBtn = $('model-info-close');
  if (openBtn && infoDlg) {
    openBtn.addEventListener('click', () => {
      if (typeof infoDlg.showModal === 'function') infoDlg.showModal();
      else infoDlg.setAttribute('open', '');
    });
  }
  if (closeBtn && infoDlg) {
    closeBtn.addEventListener('click', () => {
      if (typeof infoDlg.close === 'function') infoDlg.close();
      else infoDlg.removeAttribute('open');
    });
  }
  if (infoDlg) {
    infoDlg.addEventListener('click', (e) => {
      if (e.target === infoDlg && typeof infoDlg.close === 'function') infoDlg.close();
    });
  }

  let resizeTimer = null;
  window.addEventListener('resize', () => {
    if (view.hidden) return;
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => renderChart(), 80);
  });
  window.addEventListener('ercot:model-tab-shown', () => {
    if (state.day) renderChart();
  });

  // Boot immediately
  populateSelectors();
  state.day = pickDefaultDay();
  if (state.day) renderAll();

  // Follow midnight only for viewers on the current day. Preserve historical selections.
  let lastDay = effectiveTodayCt();
  function refreshCalendar() {
    const today = effectiveTodayCt();
    if (!state.day || lastDay === today) return;
    if (state.day === lastDay) {
      state.day = pickDefaultDay();
      state.hour = null;
    }
    lastDay = today;
    renderAll();
  }
  window.addEventListener('pageshow', refreshCalendar);
  document.addEventListener('visibilitychange', refreshCalendar);
  window.setInterval(refreshCalendar, 30000);
})();
