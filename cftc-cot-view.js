/* CFTC Electricity Disaggregated COT (ERCOT) panel on the Participant Positioning tab.
   Matches the institutional ERCOT Trading System palette in both Dark and Light themes.
   Runs cleanly on both the private desk (:8877 via data-api-url) and the public static site
   (via bundled window.ERCOT_CFTC_COT_DATA, with internal research controls omitted). */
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
  const pct0Fmt = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });
  const fullDateFmt = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
  const monthYearFmt = new Intl.DateTimeFormat('en-US', { month: 'short', year: '2-digit', timeZone: 'UTC' });

  const HUB_DISPLAY = {
    HB_NORTH: 'North Hub',
    HB_HOUSTON: 'Houston Hub',
    HB_WEST: 'West Hub',
    HB_SOUTH: 'South Hub',
  };

  const state = {
    data: null,
    dataset: 'futures_only', // 'futures_only' | 'combined'
    code: '06439R', // ICE ERCOT North RT Peak default
    spanWeeks: 156, // 52 (1Y) | 156 (3Y) | 0 (All)
    hubFilter: 'all', // 'all' | 'HB_NORTH' | 'HB_HOUSTON' | 'HB_WEST' | 'HB_SOUTH'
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
  const fmtDate = (iso) => (iso ? fullDateFmt.format(new Date(`${iso}T00:00:00Z`)) : '—');
  const fmtMonthYear = (iso) => {
    if (!iso) return '';
    const parts = monthYearFmt.formatToParts(new Date(`${iso}T00:00:00Z`));
    const m = parts.find((p) => p.type === 'month')?.value || '';
    const y = parts.find((p) => p.type === 'year')?.value || '';
    return `${m} '${y}`;
  };
  const fmtOrdinalPct = (v) => {
    const n = finite(v);
    if (n === null) return '—';
    const r = Math.round(n);
    const mod100 = r % 100;
    const suf = mod100 >= 11 && mod100 <= 13 ? 'th' : r % 10 === 1 ? 'st' : r % 10 === 2 ? 'nd' : r % 10 === 3 ? 'rd' : 'th';
    return `${r}${suf}`;
  };
  const cleanTitle = (name) => String(name || '').replace(/\s*\((ICE|Nodal)\)\s*$/i, '').trim();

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
    const refreshBtn = $('cftc-cot-refresh');
    if (refreshBtn) {
      refreshBtn.disabled = true;
      refreshBtn.textContent = force ? 'Refreshing…' : 'Loading…';
    }
    try {
      const resp = await fetch(force ? `${API_URL}?refresh=1` : API_URL, { cache: 'no-store' });
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      hydrateData(await resp.json());
    } catch {
      // Keep panel cleanly hidden on error
    } finally {
      state.loading = false;
      if (refreshBtn) {
        refreshBtn.disabled = false;
        refreshBtn.textContent = 'Refresh';
      }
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

  function renderHeader(cur) {
    const d = state.data;
    const sub = $('cftc-cot-subtitle');
    if (sub) {
      sub.textContent = `Weekly ICE & Nodal reportable positioning as of ${fmtDate(d.latest_report_date)} · Published Fridays at 2:30 PM CT`;
    }
    const codeEl = $('cftc-selected-code');
    const nameEl = $('cftc-selected-name');
    if (cur) {
      const hubName = HUB_DISPLAY[cur.hub] || cur.hub || '';
      if (codeEl) codeEl.textContent = `${hubName.toUpperCase()} · ${cur.exchange.toUpperCase()} · CFTC ${cur.code} · ${cur.tenor.toUpperCase()}`;
      if (nameEl) nameEl.textContent = cleanTitle(cur.short_name);
    }

    const meta = $('cftc-cot-meta');
    if (!meta || !cur) return;
    meta.innerHTML = '';
    const mkStat = (lbl, val) => {
      const box = el('div', '', 'cftc-stat');
      box.append(el('span', lbl), el('strong', val));
      return box;
    };
    const c4l = finite(cur.conc_gross_top4_long_pct);
    const c4s = finite(cur.conc_gross_top4_short_pct);
    meta.append(
      mkStat('Open interest', `${intFmt.format(cur.open_interest || 0)} cts`),
      mkStat('Reportable traders', cur.traders_total != null ? String(cur.traders_total) : '—'),
      mkStat('Top-4 gross conc (L / S)', c4l !== null && c4s !== null ? `${pctFmt.format(c4l)}% / ${pctFmt.format(c4s)}%` : '—'),
    );
    if (!IS_PUBLIC && d.latest_first_eligible_operating_day) {
      meta.append(mkStat('First causal DAM day', fmtDate(d.latest_first_eligible_operating_day)));
    }
  }

  function renderControls() {
    const sel = $('cftc-cot-contract');
    const list = currentContracts();
    if (sel) {
      sel.innerHTML = '';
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
        grp.label = HUB_DISPLAY[hk] || hk;
        for (const c of items) {
          const opt = new Option(`${cleanTitle(c.short_name)} (${c.exchange} · ${intFmt.format(c.open_interest || 0)} OI)`, c.code);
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
    document.querySelectorAll('#cftc-cot-hubs button').forEach((b) => {
      b.setAttribute('aria-pressed', String(b.dataset.chub === state.hubFilter));
    });
  }

  function renderKpis(cur) {
    const box = $('cftc-cot-kpis');
    if (!box) return;
    box.innerHTML = '';
    if (!cur) return;
    const cards = [
      {
        label: 'Managed Money',
        dotCls: 'cftc-dot-mm',
        barColor: 'var(--cftc-mm)',
        pct: cur.mm_net_pct,
        net: cur.mm_net,
        wow: cur.mm_net_pct_wow,
        pct52: cur.mm_pct52,
        note: 'Funds & CTAs',
      },
      {
        label: 'Producer / Merchant',
        dotCls: 'cftc-dot-pm',
        barColor: 'var(--cftc-pm)',
        pct: cur.pm_net_pct,
        net: cur.pm_net,
        wow: cur.pm_net_pct_wow,
        pct52: cur.pm_pct52,
        note: 'Commercial hedgers',
      },
      {
        label: 'Swap Dealers',
        dotCls: 'cftc-dot-swap',
        barColor: 'var(--cftc-swap)',
        pct: cur.swap_net_pct,
        net: cur.swap_net,
        wow: cur.swap_net_pct_wow,
        pct52: null,
        z52: cur.swap_z52,
        note: 'Banks & structuring',
      },
      {
        label: 'Other Reportables',
        dotCls: 'cftc-dot-other',
        barColor: 'var(--cftc-other)',
        pct: cur.other_net_pct,
        net: cur.other_net,
        wow: null,
        pct52: null,
        note: 'Other large traders',
      },
    ];
    for (const c of cards) {
      const col = el('div', '', 'cftc-metric');
      const lbl = el('div', '', 'cftc-metric-label');
      lbl.append(el('i', '', `cftc-dot ${c.dotCls}`), el('span', c.label));
      const valRow = el('div', '', 'cftc-metric-val-row');
      valRow.append(el('span', fmtSignedPct(c.pct), 'cftc-metric-num'), el('span', 'of OI', 'cftc-metric-unit'));

      const sub = el('div', '', 'cftc-metric-sub');
      sub.append(el('span', `${fmtSignedInt(c.net)} cts`));
      const wow = finite(c.wow);
      if (wow !== null) {
        const cls = Math.abs(wow) < 0.05 ? '' : wow > 0 ? 'delta-pos' : 'delta-neg';
        sub.append(el('span', `1w ${fmtSignedPct(wow)}`, cls));
      } else {
        sub.append(el('span', c.note));
      }
      col.append(lbl, valRow, sub);

      const p52 = finite(c.pct52);
      if (p52 !== null) {
        const barWrap = el('div', '', 'cftc-pct-bar');
        const track = el('div', '', 'cftc-pct-track');
        const fill = el('i', '', 'cftc-pct-fill');
        fill.style.width = `${Math.max(4, Math.min(100, p52))}%`;
        fill.style.background = c.barColor;
        track.append(fill);
        barWrap.append(track, el('span', `52w ${fmtOrdinalPct(p52)}`, 'cftc-pct-lbl'));
        col.append(barWrap);
      } else if (finite(c.z52) !== null) {
        const z = Number(c.z52);
        const barWrap = el('div', '', 'cftc-pct-bar');
        barWrap.append(el('span', `${c.note} · 52w z = ${z >= 0 ? '+' : '−'}${Math.abs(z).toFixed(2)}`, 'cftc-pct-lbl'));
        col.append(barWrap);
      }
      box.append(col);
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
      box.append(el('div', 'No weekly history available for this contract.', 'empty'));
      if (rangeLbl) rangeLbl.textContent = '';
      return;
    }
    if (rangeLbl) {
      rangeLbl.textContent = `${fmtDate(rows[0][0])} – ${fmtDate(rows[rows.length - 1][0])} · ${rows.length} weekly reports`;
    }

    const rectW = Math.max(540, Math.round(box.clientWidth || 960));
    const W = rectW;
    const H = 265;
    const pad = { l: 46, r: 16, t: 14, b: 28 };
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
    const spanY = Math.max(12, maxY - minY);
    minY = Math.floor((minY - spanY * 0.1) / 5) * 5;
    maxY = Math.ceil((maxY + spanY * 0.1) / 5) * 5;

    const xAt = (i) => pad.l + (rows.length === 1 ? pw / 2 : (i / (rows.length - 1)) * pw);
    const yAt = (v) => pad.t + ((maxY - v) / (maxY - minY)) * ph;

    const svg = svgEl('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': 'CFTC weekly net positioning history' });

    // Subtle vertical area fill gradient for Managed Money
    const defs = svgEl('defs');
    const grad = svgEl('linearGradient', { id: 'cftc-mm-area', x1: '0', x2: '0', y1: '0', y2: '1' });
    grad.append(
      svgEl('stop', { offset: '0%', 'stop-color': 'var(--cftc-mm)', 'stop-opacity': '0.18' }),
      svgEl('stop', { offset: '100%', 'stop-color': 'var(--cftc-mm)', 'stop-opacity': '0.01' }),
    );
    defs.append(grad);
    svg.append(defs);

    const tickCount = 4;
    for (let k = 0; k <= tickCount; k++) {
      const val = minY + ((maxY - minY) * k) / tickCount;
      const y = yAt(val);
      svg.append(
        svgEl('line', { x1: pad.l, x2: W - pad.r, y1: y, y2: y, stroke: 'var(--grid)', 'stroke-width': 1 }),
        svgEl('text', { x: pad.l - 8, y: y + 3.5, 'text-anchor': 'end', fill: 'var(--ticks)', 'font-size': 10.5, 'font-family': 'var(--mono)' }, `${val > 0 ? '+' : val < 0 ? '−' : ''}${Math.abs(Math.round(val))}%`),
      );
    }
    const y0 = minY <= 0 && maxY >= 0 ? yAt(0) : yAt(minY);
    if (minY <= 0 && maxY >= 0) {
      svg.append(svgEl('line', { x1: pad.l, x2: W - pad.r, y1: y0, y2: y0, stroke: 'var(--axis)', 'stroke-dasharray': '4 4', 'stroke-width': 1 }));
    }

    const xSteps = Math.min(6, rows.length);
    for (let k = 0; k < xSteps; k++) {
      const idx = xSteps === 1 ? 0 : Math.round((k / (xSteps - 1)) * (rows.length - 1));
      const x = xAt(idx);
      svg.append(
        svgEl('text', { x, y: H - 6, 'text-anchor': k === 0 ? 'start' : k === xSteps - 1 ? 'end' : 'middle', fill: 'var(--ticks)', 'font-size': 10.5, 'font-family': 'var(--mono)' }, fmtMonthYear(rows[idx][0])),
      );
    }

    const linePath = (colIdx) => rows.map((r, i) => `${i === 0 ? 'M' : 'L'}${xAt(i).toFixed(1)},${yAt(r[colIdx]).toFixed(1)}`).join(' ');
    const mmD = linePath(4);
    const areaD = `${mmD} L${xAt(rows.length - 1).toFixed(1)},${y0.toFixed(1)} L${xAt(0).toFixed(1)},${y0.toFixed(1)} Z`;

    svg.append(
      svgEl('path', { d: areaD, fill: 'url(#cftc-mm-area)' }),
      svgEl('path', { d: linePath(3), fill: 'none', stroke: 'var(--cftc-swap)', 'stroke-width': 1.5, 'stroke-dasharray': '3 3', 'stroke-opacity': 0.85 }),
      svgEl('path', { d: linePath(2), fill: 'none', stroke: 'var(--cftc-pm)', 'stroke-width': 2.1, 'stroke-linejoin': 'round' }),
      svgEl('path', { d: mmD, fill: 'none', stroke: 'var(--cftc-mm)', 'stroke-width': 2.2, 'stroke-linejoin': 'round' }),
    );

    const hoverLine = svgEl('line', { x1: pad.l, x2: pad.l, y1: pad.t, y2: H - pad.b, stroke: 'var(--crosshair)', 'stroke-width': 1, visibility: 'hidden' });
    const dotMm = svgEl('circle', { r: 4, fill: 'var(--cftc-mm)', stroke: 'var(--paper)', 'stroke-width': 1.5, visibility: 'hidden' });
    const dotPm = svgEl('circle', { r: 4, fill: 'var(--cftc-pm)', stroke: 'var(--paper)', 'stroke-width': 1.5, visibility: 'hidden' });
    const dotSw = svgEl('circle', { r: 3.5, fill: 'var(--cftc-swap)', stroke: 'var(--paper)', 'stroke-width': 1.5, visibility: 'hidden' });
    svg.append(hoverLine, dotSw, dotPm, dotMm);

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
      dotMm.setAttribute('cx', cx.toFixed(1));
      dotMm.setAttribute('cy', yAt(r[4]).toFixed(1));
      dotMm.setAttribute('visibility', 'visible');
      dotPm.setAttribute('cx', cx.toFixed(1));
      dotPm.setAttribute('cy', yAt(r[2]).toFixed(1));
      dotPm.setAttribute('visibility', 'visible');
      dotSw.setAttribute('cx', cx.toFixed(1));
      dotSw.setAttribute('cy', yAt(r[3]).toFixed(1));
      dotSw.setAttribute('visibility', 'visible');

      if (tip) {
        tip.hidden = false;
        tip.innerHTML = '';
        tip.append(el('strong', `${fmtDate(r[0])} · OI ${intFmt.format(r[1])}`));
        const mkRow = (dotCls, name, val) => {
          const row = el('div', '', 'cftc-tip-row');
          const left = el('span');
          left.append(el('i', '', `cftc-dot ${dotCls}`), document.createTextNode(name));
          row.append(left, el('b', val));
          return row;
        };
        tip.append(
          mkRow('cftc-dot-mm', 'Managed Money', `${fmtSignedPct(r[4])} (${fmtSignedInt(r[7])})`),
          mkRow('cftc-dot-pm', 'Prod / Merch', `${fmtSignedPct(r[2])} (${fmtSignedInt(r[6])})`),
          mkRow('cftc-dot-swap', 'Swap Dealers', fmtSignedPct(r[3])),
          mkRow('cftc-dot-other', 'Other Rept.', fmtSignedPct(r[5])),
        );
        const stageW = box.clientWidth || rect.width;
        const tipW = tip.offsetWidth || 225;
        const ptrPx = evt.clientX - rect.left;
        const leftPx = ptrPx + tipW + 24 > stageW ? Math.max(8, ptrPx - tipW - 14) : Math.max(8, ptrPx + 14);
        tip.style.left = `${leftPx}px`;
      }
    });
    hitRect.addEventListener('pointerleave', () => {
      hoverLine.setAttribute('visibility', 'hidden');
      dotMm.setAttribute('visibility', 'hidden');
      dotPm.setAttribute('visibility', 'hidden');
      dotSw.setAttribute('visibility', 'hidden');
      if (tip) tip.hidden = true;
    });
    svg.append(hitRect);
    box.append(svg);
  }

  function makeBarCell(val, colorVar) {
    const td = el('td');
    const wrap = el('div', '', 'cftc-bar-cell');
    const n = finite(val);
    wrap.append(el('span', fmtSignedPct(n)));
    if (n !== null) {
      const bar = el('span', '', 'cftc-minibar');
      const fill = el('i');
      const mag = Math.min(50, Math.abs(n) * 0.9);
      fill.style.background = colorVar;
      fill.style.width = `${Math.max(2, mag)}%`;
      if (n >= 0) fill.style.left = '50%';
      else fill.style.right = '50%';
      bar.append(fill);
      wrap.append(bar);
    }
    td.append(wrap);
    return td;
  }

  function renderTable() {
    const tbody = $('cftc-cot-table-rows');
    const cntEl = $('cftc-table-count');
    if (!tbody) return;
    tbody.innerHTML = '';
    const all = currentContracts();
    const filtered = state.hubFilter === 'all' ? all : all.filter((c) => c.hub === state.hubFilter);
    if (cntEl) {
      const hubTxt = state.hubFilter === 'all' ? 'all hubs' : (HUB_DISPLAY[state.hubFilter] || state.hubFilter);
      cntEl.textContent = `Showing ${filtered.length} of ${all.length} active ERCOT contracts (${hubTxt}) · Click any row to chart.`;
    }
    for (const c of filtered) {
      const tr = el('tr', '', 'cftc-row-clickable' + (c.code === state.code ? ' cftc-row-active' : ''));

      const nameTd = el('td');
      nameTd.append(
        el('span', cleanTitle(c.short_name), 'cftc-contract-main'),
        el('span', `${c.exchange} · ${c.code} · ${c.tenor}`, 'cftc-contract-sub'),
      );

      const oiTd = el('td');
      oiTd.append(
        document.createTextNode(intFmt.format(c.open_interest || 0)),
        el('span', c.traders_total != null ? `${c.traders_total} traders` : '—', 'cftc-oi-sub'),
      );

      const wow = finite(c.mm_net_pct_wow);
      const wowCls = wow === null || Math.abs(wow) < 0.05 ? '' : wow > 0 ? 'positive' : 'negative';

      const pctTd = el('td');
      const p52 = finite(c.mm_pct52);
      if (p52 !== null) {
        const isExt = p52 >= 85 || p52 <= 15;
        pctTd.append(el('span', fmtOrdinalPct(p52), 'cftc-pct-pill' + (isExt ? ' extreme' : '')));
      } else {
        pctTd.textContent = '—';
      }

      const c4l = finite(c.conc_gross_top4_long_pct);
      const c4s = finite(c.conc_gross_top4_short_pct);
      const concTxt = c4l !== null && c4s !== null ? `${pct0Fmt.format(c4l)}% / ${pct0Fmt.format(c4s)}%` : '—';

      tr.append(
        nameTd,
        oiTd,
        makeBarCell(c.mm_net_pct, 'var(--cftc-mm)'),
        el('td', fmtSignedPct(wow), wowCls),
        makeBarCell(c.pm_net_pct, 'var(--cftc-pm)'),
        el('td', fmtSignedPct(c.swap_net_pct)),
        pctTd,
        el('td', concTxt),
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
    renderHeader(cur);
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
  document.querySelectorAll('#cftc-cot-hubs button').forEach((b) => {
    b.addEventListener('click', () => {
      const hb = b.dataset.chub;
      if (!hb || hb === state.hubFilter) return;
      state.hubFilter = hb;
      renderTable();
      renderControls();
    });
  });
  const refreshBtn = $('cftc-cot-refresh');
  if (refreshBtn) {
    if (IS_PUBLIC) refreshBtn.hidden = true;
    else refreshBtn.addEventListener('click', () => loadData(true));
  }

  // Re-render SVG cleanly when Participant Positioning tab opens or viewport resizes
  const posTab = $('position-tab');
  if (posTab) {
    posTab.addEventListener('click', () => {
      if (!state.data) loadData(false);
      else requestAnimationFrame(() => renderChart(currentContract()));
    });
  }
  let resizeTimer = 0;
  window.addEventListener('resize', () => {
    if (!state.data || panel.hidden) return;
    window.clearTimeout(resizeTimer);
    resizeTimer = window.setTimeout(() => renderChart(currentContract()), 120);
  });

  if (PUBLIC_DATA) {
    hydrateData(PUBLIC_DATA);
  } else {
    const ws = $('workspace');
    if (ws && !ws.hidden) loadData(false);
  }
})();
