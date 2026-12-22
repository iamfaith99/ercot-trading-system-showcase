/* CFTC Electricity Disaggregated COT (ERCOT) panel on the Participant Positioning tab.
   Runs cleanly on both the private desk (:8877 via data-api-url) and the public static website
   (via bundled window.ERCOT_CFTC_COT_DATA, with internal research drawers omitted). */
(() => {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const panel = $('cftc-cot-panel');
  if (!panel) return;

  const PUBLIC_DATA = window.ERCOT_CFTC_COT_DATA || null;
  const IS_PUBLIC = Boolean(window.ERCOT_PUBLIC_SITE || PUBLIC_DATA);
  const API_URL = panel.dataset.apiUrl || '';

  const SVG_NS = 'http://www.w3.org/2000/svg';
  const intFmt = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });
  const pctFmt = new Intl.NumberFormat('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  const shortDateFmt = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });

  const state = {
    data: null,
    dataset: 'futures_only', // 'futures_only' | 'combined'
    code: '06439R', // ICE ERCOT North RT Peak default
    spanWeeks: 156, // 52 (1Y) | 156 (3Y) | 0 (All)
    loading: false,
  };

  const el = (tag, text, cls) => {
    const n = document.createElement(tag);
    if (text !== undefined && text !== null) n.textContent = String(text);
    if (cls) n.className = cls;
    return n;
  };
  const svgEl = (tag, attrs, text) => {
    const n = document.createElementNS(SVG_NS, tag);
    Object.entries(attrs || {}).forEach(([k, v]) => n.setAttribute(k, String(v)));
    if (text !== undefined && text !== null) n.textContent = String(text);
    return n;
  };
  const finite = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
  const fmtSignedPct = (v) => {
    const n = finite(v);
    if (n === null) return '—';
    if (Math.abs(n) < 0.05) return '0.0%';
    return `${n > 0 ? '+' : '−'}${pctFmt.format(Math.abs(n))}%`;
  };
  const fmtSignedInt = (v) => {
    const n = finite(v);
    if (n === null) return '—';
    if (Math.round(n) === 0) return '0';
    return `${n > 0 ? '+' : '−'}${intFmt.format(Math.abs(Math.round(n)))}`;
  };
  const fmtDate = (iso) => (iso ? shortDateFmt.format(new Date(`${iso}T00:00:00Z`)) : '—');
  const toneCls = (v) => {
    const n = finite(v);
    if (n === null || Math.abs(n) < 0.05) return '';
    return n > 0 ? 'positive' : 'negative';
  };

  function hydrateData(payload) {
    state.data = payload;
    panel.hidden = false;
    const contracts = currentContracts();
    if (contracts.length && !contracts.some((c) => c.code === state.code)) {
      state.code = contracts[0].code;
    }
    render();
  }

  async function loadData(force = false) {
    if (PUBLIC_DATA) {
      hydrateData(PUBLIC_DATA);
      return;
    }
    if (!API_URL || state.loading) return;
    state.loading = true;
    const status = $('cftc-cot-status');
    const refreshBtn = $('cftc-cot-refresh');
    if (status) {
      status.textContent = force ? 'REFRESHING…' : 'LOADING…';
      status.className = 'book-tag eval';
    }
    if (refreshBtn) refreshBtn.disabled = true;
    try {
      const resp = await fetch(force ? `${API_URL}?refresh=1` : API_URL, { cache: 'no-store' });
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      hydrateData(await resp.json());
    } catch {
      if (status) {
        status.textContent = 'UNAVAILABLE';
        status.className = 'book-tag warn';
      }
    } finally {
      state.loading = false;
      if (refreshBtn) refreshBtn.disabled = false;
    }
  }

  function currentContracts() {
    if (!state.data || !state.data.contracts_summary) return [];
    return state.data.contracts_summary[state.dataset] || [];
  }

  function currentContract() {
    const list = currentContracts();
    return list.find((c) => c.code === state.code) || list[0] || null;
  }

  function currentHistory() {
    if (!state.data || !state.data.history_compact) return [];
    const ds = state.data.history_compact[state.dataset] || {};
    const rows = ds[state.code] || [];
    if (!state.spanWeeks || rows.length <= state.spanWeeks) return rows;
    return rows.slice(rows.length - state.spanWeeks);
  }

  function renderMeta(cur) {
    const d = state.data;
    const status = $('cftc-cot-status');
    if (status) {
      status.textContent = `AS OF ${fmtDate(d.latest_report_date).toUpperCase()}`;
      status.className = 'book-tag live';
    }
    const meta = $('cftc-cot-meta');
    if (!meta) return;
    meta.innerHTML = '';
    const chip = (lbl, val, cls) => {
      const c = el('span', '', 'submit-chip' + (cls ? ` ${cls}` : ''));
      c.append(el('span', lbl), el('strong', val));
      return c;
    };
    meta.append(
      chip('Active ERCOT Contracts', `${d.n_active_contracts || 0} (ICE & Nodal)`, ''),
      chip('Release Clock', `${fmtDate(d.latest_report_date)} → Fri 14:30 CT`, 'pass'),
    );
    if (!IS_PUBLIC && d.latest_first_eligible_operating_day) {
      meta.append(
        chip('First Causal DAM Day', fmtDate(d.latest_first_eligible_operating_day), ''),
        chip('Desk Role', 'Monitor & Watchlist Only', ''),
      );
    }
    if (cur) {
      const c4l = finite(cur.conc_gross_top4_long_pct);
      const c4s = finite(cur.conc_gross_top4_short_pct);
      meta.append(
        chip('Selected OI / Traders', `${intFmt.format(cur.open_interest || 0)} · ${cur.traders_total ?? '—'} traders`, ''),
        chip('Top-4 Gross Conc (L/S)', c4l !== null && c4s !== null ? `${pctFmt.format(c4l)}% / ${pctFmt.format(c4s)}%` : '—', ''),
      );
    }
    const ev = !IS_PUBLIC ? (d.evidence_summary || {}) : null;
    if (ev && ev.hb_houston_vs_dam) {
      meta.append(
        chip('vs. 60d DAM QSE (Houston)', `ρ = +${Number(ev.hb_houston_vs_dam.mm_vs_fin_rho).toFixed(2)} (p=${Number(ev.hb_houston_vs_dam.boot_p).toFixed(3)})`, 'pass'),
      );
    }
  }

  function renderControls() {
    const sel = $('cftc-cot-contract');
    const list = currentContracts();
    if (sel) {
      sel.innerHTML = '';
      const hubLabels = {
        HB_NORTH: 'North Hub (HB_NORTH)',
        HB_HOUSTON: 'Houston Hub (HB_HOUSTON)',
        HB_WEST: 'West Hub (HB_WEST)',
        HB_SOUTH: 'South Hub (HB_SOUTH)',
      };
      const byHub = new Map();
      for (const c of list) {
        const hk = c.hub || 'OTHER';
        if (!byHub.has(hk)) byHub.set(hk, []);
        byHub.get(hk).push(c);
      }
      for (const hk of ['HB_NORTH', 'HB_HOUSTON', 'HB_WEST', 'HB_SOUTH', 'OTHER']) {
        const items = byHub.get(hk);
        if (!items || !items.length) continue;
        const grp = document.createElement('optgroup');
        grp.label = hubLabels[hk] || hk;
        for (const c of items) {
          const opt = new Option(
            `${c.short_name} · ${c.code} (OI ${intFmt.format(c.open_interest || 0)})`,
            c.code,
          );
          if (c.code === state.code) opt.selected = true;
          grp.append(opt);
        }
        sel.append(grp);
      }
    }
    document.querySelectorAll('#cftc-cot-dataset button').forEach((b) => {
      b.setAttribute('aria-pressed', String(b.dataset.ds === state.dataset));
    });
    document.querySelectorAll('#cftc-cot-span button').forEach((b) => {
      b.setAttribute('aria-pressed', String(Number(b.dataset.cspan) === state.spanWeeks));
    });
  }

  function renderKpis(cur) {
    const box = $('cftc-cot-kpis');
    if (!box) return;
    box.innerHTML = '';
    if (!cur) return;
    const cards = [
      {
        label: 'Managed Money (Funds / CTAs)',
        dot: '#5ad2ff',
        pct: cur.mm_net_pct,
        net: cur.mm_net,
        wow: cur.mm_net_pct_wow,
        pct52: cur.mm_pct52,
        z52: cur.mm_z52,
      },
      {
        label: 'Producer / Merchant (Commercial)',
        dot: '#f6c876',
        pct: cur.pm_net_pct,
        net: cur.pm_net,
        wow: cur.pm_net_pct_wow,
        pct52: cur.pm_pct52,
        z52: cur.pm_z52,
      },
      {
        label: 'Swap Dealers (Banks / Structuring)',
        dot: '#c084fc',
        pct: cur.swap_net_pct,
        net: cur.swap_net,
        wow: cur.swap_net_pct_wow,
        pct52: null,
        z52: cur.swap_z52,
      },
      {
        label: 'Other Reportables',
        dot: '#79dcb9',
        pct: cur.other_net_pct,
        net: cur.other_net,
        wow: null,
        pct52: null,
        z52: null,
      },
    ];
    for (const c of cards) {
      const card = el('div', '', 'cftc-kpi-card');
      const lbl = el('div', '', 'cftc-kpi-label');
      const dot = el('span');
      dot.style.cssText = `display:inline-block;width:8px;height:8px;border-radius:50%;background:${c.dot}`;
      lbl.append(dot, document.createTextNode(c.label));
      const main = el('div', fmtSignedPct(c.pct), `cftc-kpi-main ${toneCls(c.pct)}`);
      const parts = [`Net ${fmtSignedInt(c.net)} cts`];
      if (finite(c.wow) !== null) parts.push(`1w ${fmtSignedPct(c.wow)}`);
      if (finite(c.pct52) !== null) parts.push(`52w ${pctFmt.format(c.pct52)}th pct`);
      else if (finite(c.z52) !== null) parts.push(`z=${Number(c.z52).toFixed(2)}`);
      card.append(lbl, main, el('div', parts.join(' · '), 'cftc-kpi-sub'));
      box.append(card);
    }
  }

  function renderChart(cur) {
    const box = $('cftc-cot-chart');
    const tip = $('cftc-cot-tip');
    const rangeLbl = $('cftc-chart-range');
    if (!box) return;
    box.innerHTML = '';
    if (tip) tip.hidden = true;
    const rows = currentHistory();
    if (!rows.length) {
      box.append(el('div', 'No weekly history available for this contract.', 'rd-empty-state'));
      if (rangeLbl) rangeLbl.textContent = '';
      return;
    }
    if (rangeLbl) {
      rangeLbl.textContent = `${cur ? cur.short_name : state.code} · ${rows[0][0]} to ${rows[rows.length - 1][0]} (${rows.length} weeks)`;
    }

    const W = 920;
    const H = 220;
    const pad = { l: 48, r: 16, t: 14, b: 28 };
    const pw = W - pad.l - pad.r;
    const ph = H - pad.t - pad.b;

    let minY = -10;
    let maxY = 10;
    for (const r of rows) {
      for (const v of [r[2], r[3], r[4]]) {
        if (v < minY) minY = v;
        if (v > maxY) maxY = v;
      }
    }
    const spanY = Math.max(10, maxY - minY);
    minY = Math.floor((minY - spanY * 0.08) / 5) * 5;
    maxY = Math.ceil((maxY + spanY * 0.08) / 5) * 5;

    const xAt = (i) => pad.l + (rows.length === 1 ? pw / 2 : (i / (rows.length - 1)) * pw);
    const yAt = (v) => pad.t + ((maxY - v) / (maxY - minY)) * ph;

    const svg = svgEl('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': 'CFTC weekly net positioning chart' });

    const tickCount = 5;
    for (let k = 0; k <= tickCount; k++) {
      const val = minY + ((maxY - minY) * k) / tickCount;
      const y = yAt(val);
      svg.append(
        svgEl('line', { x1: pad.l, x2: W - pad.r, y1: y, y2: y, stroke: 'currentColor', 'stroke-opacity': 0.09, 'stroke-width': 1 }),
        svgEl('text', { x: pad.l - 7, y: y + 3.5, 'text-anchor': 'end', fill: 'currentColor', 'fill-opacity': 0.55, 'font-size': 10.5 }, `${Math.round(val)}%`),
      );
    }
    if (minY <= 0 && maxY >= 0) {
      const y0 = yAt(0);
      svg.append(svgEl('line', { x1: pad.l, x2: W - pad.r, y1: y0, y2: y0, stroke: 'currentColor', 'stroke-opacity': 0.35, 'stroke-dasharray': '4 4', 'stroke-width': 1 }));
    }

    const xSteps = Math.min(6, rows.length);
    for (let k = 0; k < xSteps; k++) {
      const idx = xSteps === 1 ? 0 : Math.round((k / (xSteps - 1)) * (rows.length - 1));
      const x = xAt(idx);
      svg.append(
        svgEl('text', { x, y: H - 8, 'text-anchor': k === 0 ? 'start' : k === xSteps - 1 ? 'end' : 'middle', fill: 'currentColor', 'fill-opacity': 0.55, 'font-size': 10.5 }, rows[idx][0].slice(0, 7)),
      );
    }

    const makePath = (colIdx) => rows.map((r, i) => `${i === 0 ? 'M' : 'L'}${xAt(i).toFixed(1)},${yAt(r[colIdx]).toFixed(1)}`).join(' ');
    svg.append(
      svgEl('path', { d: makePath(3), fill: 'none', stroke: '#c084fc', 'stroke-width': 1.6, 'stroke-dasharray': '3 3', 'stroke-opacity': 0.9 }),
      svgEl('path', { d: makePath(2), fill: 'none', stroke: '#f6c876', 'stroke-width': 2.1 }),
      svgEl('path', { d: makePath(4), fill: 'none', stroke: '#5ad2ff', 'stroke-width': 2.2 }),
    );

    const hoverLine = svgEl('line', { x1: pad.l, x2: pad.l, y1: pad.t, y2: H - pad.b, stroke: 'currentColor', 'stroke-opacity': 0.45, 'stroke-width': 1, visibility: 'hidden' });
    svg.append(hoverLine);

    const hitRect = svgEl('rect', { x: pad.l, y: pad.t, width: pw, height: ph, fill: 'transparent', style: 'cursor:crosshair' });
    hitRect.addEventListener('pointermove', (evt) => {
      const rect = svg.getBoundingClientRect();
      const relX = ((evt.clientX - rect.left) / rect.width) * W;
      const frac = Math.max(0, Math.min(1, (relX - pad.l) / pw));
      const idx = Math.round(frac * (rows.length - 1));
      const r = rows[idx];
      const cx = xAt(idx);
      hoverLine.setAttribute('x1', cx.toFixed(1));
      hoverLine.setAttribute('x2', cx.toFixed(1));
      hoverLine.setAttribute('visibility', 'visible');
      if (tip) {
        tip.hidden = false;
        tip.innerHTML = '';
        tip.append(
          el('strong', `${r[0]} · OI ${intFmt.format(r[1])}`),
          el('div', `Managed Money: ${fmtSignedPct(r[4])} (${fmtSignedInt(r[7])})`),
          el('div', `Prod/Merch: ${fmtSignedPct(r[2])} (${fmtSignedInt(r[6])})`),
          el('div', `Swap Dealers: ${fmtSignedPct(r[3])} · Other: ${fmtSignedPct(r[5])}`),
        );
        const wrapRect = box.parentElement.getBoundingClientRect();
        const leftPx = Math.min(wrapRect.width - 230, Math.max(12, evt.clientX - wrapRect.left + 12));
        tip.style.left = `${leftPx}px`;
        tip.style.top = '34px';
      }
    });
    hitRect.addEventListener('pointerleave', () => {
      hoverLine.setAttribute('visibility', 'hidden');
      if (tip) tip.hidden = true;
    });
    svg.append(hitRect);
    box.append(svg);
  }

  function renderTable() {
    const tbody = $('cftc-cot-table-rows');
    if (!tbody) return;
    tbody.innerHTML = '';
    for (const c of currentContracts()) {
      const tr = el('tr', '', 'cftc-row-clickable' + (c.code === state.code ? ' cftc-row-active' : ''));
      const c4l = finite(c.conc_gross_top4_long_pct);
      const c4s = finite(c.conc_gross_top4_short_pct);
      const nameCell = el('td', '', 'left-align');
      nameCell.append(el('strong', c.short_name), el('span', ` ${c.code}`, 'bid-id-cell'));
      tr.append(
        nameCell,
        el('td', c.hub, 'left-align'),
        el('td', c.exchange, 'left-align'),
        el('td', intFmt.format(c.open_interest || 0)),
        el('td', c.traders_total != null ? String(c.traders_total) : '—'),
        el('td', fmtSignedPct(c.pm_net_pct), toneCls(c.pm_net_pct)),
        el('td', fmtSignedPct(c.swap_net_pct), toneCls(c.swap_net_pct)),
        el('td', fmtSignedPct(c.mm_net_pct), toneCls(c.mm_net_pct)),
        el('td', fmtSignedPct(c.mm_net_pct_wow), toneCls(c.mm_net_pct_wow)),
        el('td', finite(c.mm_pct52) !== null ? `${pctFmt.format(c.mm_pct52)}%` : '—'),
        el('td', c4l !== null && c4s !== null ? `${pctFmt.format(c4l)} / ${pctFmt.format(c4s)}%` : '—'),
      );
      tr.addEventListener('click', () => {
        if (state.code === c.code) return;
        state.code = c.code;
        render();
      });
      tbody.append(tr);
    }
  }

  function renderEvidence() {
    const details = $('cftc-cot-evidence-details');
    if (!details) return;
    if (IS_PUBLIC || !state.data || !state.data.evidence_summary) {
      details.hidden = true;
      return;
    }
    details.hidden = false;
    const ev = state.data.evidence_summary;
    const sum = $('cftc-cot-evidence-summary');
    const rows = $('cftc-cot-evidence-rows');
    if (sum && ev.headline) {
      sum.textContent = `Empirical Independence Audit (${ev.n_causal_weeks || 0} Causal Weeks · ${ev.market_candidate_pass || 0}/${(ev.market_tests_total || 0) + (ev.pilot_tests_total || 0)} Promoted — Monitor & Watchlist Only)`;
    }
    if (!rows) return;
    rows.innerHTML = '';
    if (ev.headline) {
      const lead = el('div', '', 'rd-watch-item');
      lead.append(el('strong', 'Verdict: '), document.createTextNode(ev.headline));
      rows.append(lead);
    }
    for (const item of ev.watchlist || []) {
      const div = el('div', '', 'rd-watch-item');
      div.append(el('strong', `${item.tag} · ${item.title}: `), document.createTextNode(item.detail || ''));
      rows.append(div);
    }
  }

  function render() {
    if (!state.data) return;
    const cur = currentContract();
    renderMeta(cur);
    renderControls();
    renderKpis(cur);
    renderChart(cur);
    renderTable();
    renderEvidence();
  }

  // Event wiring
  const sel = $('cftc-cot-contract');
  if (sel) {
    sel.addEventListener('change', () => {
      state.code = sel.value;
      render();
    });
  }
  document.querySelectorAll('#cftc-cot-dataset button').forEach((b) => {
    b.addEventListener('click', () => {
      const ds = b.dataset.ds;
      if (!ds || ds === state.dataset) return;
      state.dataset = ds;
      render();
    });
  });
  document.querySelectorAll('#cftc-cot-span button').forEach((b) => {
    b.addEventListener('click', () => {
      const sp = Number(b.dataset.cspan);
      if (sp === state.spanWeeks) return;
      state.spanWeeks = sp;
      render();
    });
  });
  const refreshBtn = $('cftc-cot-refresh');
  if (refreshBtn) {
    if (IS_PUBLIC) refreshBtn.hidden = true;
    else refreshBtn.addEventListener('click', () => loadData(true));
  }

  // Hydrate immediately on public static site; lazy-load on private desk when tab opens
  if (PUBLIC_DATA) {
    hydrateData(PUBLIC_DATA);
  } else {
    const posTab = $('position-tab');
    if (posTab) {
      posTab.addEventListener('click', () => {
        if (!state.data) loadData(false);
      });
    }
    const ws = $('workspace');
    if (ws && !ws.hidden) {
      loadData(false);
    }
  }
})();
