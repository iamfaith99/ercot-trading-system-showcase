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
  const ctTimeFmt = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Chicago',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    second: '2-digit',
  });

  const HUB_DISPLAY = {
    HB_NORTH: 'North Hub',
    HB_HOUSTON: 'Houston Hub',
    HB_WEST: 'West Hub',
    HB_SOUTH: 'South Hub',
  };

  const state = {
    data: null,
    dataset: 'combined', // 'combined' (Futures + Options Equivalent default) | 'futures_only'
    code: '06439R', // ICE ERCOT North RT Peak default
    spanWeeks: 156, // 52 (1Y) | 156 (3Y) | 0 (All)
    hubFilter: 'all',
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
  const fmtCompactOi = (v) => {
    const n = finite(v);
    if (n === null) return '—';
    if (n >= 1e6) return `${(n / 1e6).toFixed(2)}M`;
    if (n >= 1e3) return `${(n / 1e3).toFixed(1)}K`;
    return intFmt.format(n);
  };
  const fmtDate = (iso) => (iso ? fullDateFmt.format(new Date(`${iso}T00:00:00Z`)) : '—');
  const fmtMonthYear = (iso) => {
    if (!iso) return '';
    const parts = monthYearFmt.formatToParts(new Date(`${iso}T00:00:00Z`));
    const m = parts.find((p) => p.type === 'month')?.value || '';
    const y = parts.find((p) => p.type === 'year')?.value || '';
    return `${m} '${y}`;
  };
  const cleanTitle = (name) => String(name || '').replace(/\s*\((ICE|Nodal)\)\s*$/i, '').trim();

  function sentimentTone(si) {
    const n = finite(si);
    if (n === null) return 'tone-neutral';
    if (n >= 0.75) return 'tone-long';
    if (n <= 0.25) return 'tone-short';
    return 'tone-neutral';
  }

  function hubRoles(cur) {
    const hub = cur ? cur.hub : 'HB_NORTH';
    const isDaily = cur && cur.tenor === 'Daily';
    const swapRole = hub === 'HB_WEST'
      ? 'Warehouses renewable PPA and merchant wind/solar OTC hedges, absorbing producer short flow across West Texas 345 kV corridors.'
      : hub === 'HB_SOUTH'
        ? 'Intermediates South Texas and Valley load-serving OTC swaps, coastal industrial hedges, and utility strips.'
        : 'Intermediates structured OTC power swaps, retail load hedges, and bank-cleared utility strips across ERCOT hubs.';
    const pmpuRole = hub === 'HB_WEST'
      ? 'West Texas wind and solar generators structurally selling forward RT strips to lock in capture prices against transmission congestion.'
      : hub === 'HB_HOUSTON'
        ? 'Gulf Coast thermal generators, petrochemical co-gen plants, and coastal retail providers hedging industrial and load obligations.'
        : hub === 'HB_SOUTH'
          ? 'South Texas generators and load-serving entities balancing solar ramp supply against coastal and Rio Grande Valley demand.'
          : isDaily
            ? 'Physical utilities and merchant power desks hedging near-term weather, gas-price, and forced-outage risk on prompt ERCOT delivery days.'
            : 'ERCOT thermal generators, utilities, and retail electric providers hedging forward physical generation and customer load across calendar strips.';
    return {
      nc: 'Aggregated speculative footprint (Managed Money + Other Reportables); core driver of the 3-Year Sentiment Index and crowding regime.',
      mm: 'Trend-following CTAs, commodity macro funds, and power hedge funds; primary accelerator of mid-cycle momentum and crowded-positioning unwinds.',
      other: 'Proprietary trading desks, family offices, and non-registered funds; frequently repositions ahead of Managed Money inflections on ERCOT power strips.',
      swap: swapRole,
      pmpu: pmpuRole,
    };
  }

  function hydrateData(payload) {
    state.data = payload;
    const loadingEl = $('cftc-cot-loading');
    if (loadingEl) loadingEl.hidden = true;
    panel.hidden = false;
    const contracts = currentContracts();
    if (contracts.length && !contracts.some((c) => c.code === state.code)) {
      state.code = contracts[0].code;
    }
    updateSubTabMeta(payload, contracts.length);
    render();
  }

  /**
   * Update the Participant Positioning sub-tab badge with the latest CFTC report date
   * and active ERCOT contract count once data is hydrated.
   */
  function updateSubTabMeta(payload, contractCount) {
    const metaEl = $('pos-tab-cftc-meta');
    if (!metaEl || !payload) return;
    const shortFmt = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
    const dtLabel = payload.latest_report_date
      ? shortFmt.format(new Date(`${payload.latest_report_date}T00:00:00Z`))
      : 'Weekly COT';
    const countLabel = contractCount ? ` · ${contractCount} contracts` : '';
    metaEl.textContent = `${dtLabel}${countLabel}`;
  }

  let refreshBtnTimer = 0;

  async function loadData(force = false) {
    if (PUBLIC_DATA) {
      hydrateData(PUBLIC_DATA);
      return;
    }
    if (!API_URL || state.loading) return;
    state.loading = true;
    const refreshBtn = $('cftc-cot-refresh');
    if (refreshBtn) {
      window.clearTimeout(refreshBtnTimer);
      refreshBtn.disabled = true;
      refreshBtn.textContent = force ? 'Refreshing…' : 'Loading…';
    }
    let ok = false;
    try {
      const resp = await fetch(force ? `${API_URL}?refresh=1` : API_URL, { cache: 'no-store' });
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      hydrateData(await resp.json());
      ok = true;
    } catch {
      // Preserve existing loaded panel if refresh fails; surface clear notice on initial failure.
      const loadingEl = $('cftc-cot-loading');
      if (!state.data && loadingEl) {
        loadingEl.hidden = false;
        loadingEl.textContent = 'CFTC ERCOT futures data is temporarily unavailable. Use ERCOT 60-Day DAM or retry later.';
      }
    } finally {
      state.loading = false;
      if (refreshBtn) {
        refreshBtn.disabled = false;
        if (force) {
          refreshBtn.textContent = ok ? 'Updated' : 'Retry';
          refreshBtnTimer = window.setTimeout(() => {
            if (!state.loading) refreshBtn.textContent = 'Refresh';
          }, 1800);
        } else {
          refreshBtn.textContent = 'Refresh';
        }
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
          const opt = new Option(`${cleanTitle(c.short_name)} (${c.exchange} · ${fmtCompactOi(c.open_interest)})`, c.code);
          if (c.code === state.code) opt.selected = true;
          grp.append(opt);
        }
        sel.append(grp);
      }
    }
    document.querySelectorAll('#cftc-cot-quick button').forEach((b) => {
      b.setAttribute('aria-pressed', String(b.dataset.qcode === state.code));
    });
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

  function renderSentimentCard(cur) {
    if (!cur) return;
    const d = state.data;
    const s = cur.sentiment || {};
    const si = finite(s.sentiment_index);
    const tone = sentimentTone(si);

    const sub = $('cftc-sent-sub');
    if (sub) {
      const w = s.window_weeks || cur.sentiment_window_weeks || 156;
      sub.textContent = `Rolling ${w}-week min-max percentile of combined NC net length (0.00 = max short)`;
    }

    const scoreEl = $('cftc-sent-score');
    if (scoreEl) {
      scoreEl.textContent = si !== null ? si.toFixed(2) : '—';
      scoreEl.className = `cftc-sent-score ${tone}`;
    }

    const metaEl = $('cftc-sent-meta');
    if (metaEl) {
      metaEl.textContent = `Report ${cur.report_date || d.latest_report_date} · OI ${intFmt.format(cur.open_interest || 0)}`;
    }

    const badgeEl = $('cftc-sent-badge');
    if (badgeEl) {
      badgeEl.textContent = s.sentiment_badge || '—';
      badgeEl.className = `cftc-regime-badge ${tone}`;
    }

    const thumb = $('cftc-gauge-thumb');
    if (thumb) {
      const pct = si !== null ? Math.max(2, Math.min(98, si * 100)) : 50;
      thumb.style.left = `${pct}%`;
      thumb.style.background = tone === 'tone-short' ? 'var(--cftc-swap)' : tone === 'tone-long' ? 'var(--cftc-nc)' : 'var(--accent)';
    }

    const npEl = $('cftc-val-np');
    const npHint = $('cftc-hint-np');
    if (npEl) npEl.textContent = finite(s.normalized_price) !== null ? s.normalized_price.toFixed(2) : '—';
    if (npHint) {
      const hubNm = HUB_DISPLAY[cur.hub] || cur.hub;
      npHint.textContent = finite(s.hub_7d_dam_usd) !== null
        ? `${hubNm} 7d DAM $${pctFmt.format(s.hub_7d_dam_usd)}/MWh`
        : `${hubNm} 52w DAM rank`;
    }

    const crowdEl = $('cftc-val-crowd');
    if (crowdEl) {
      crowdEl.textContent = finite(s.d_long) !== null && finite(s.d_short) !== null
        ? `${s.d_long.toFixed(2)} / ${s.d_short.toFixed(2)}`
        : '—';
    }

    const regEl = $('cftc-val-regime');
    if (regEl) {
      regEl.textContent = s.regime || '—';
      regEl.className = `cftc-mini-val cftc-mini-regime ${tone}`;
    }

    const rxEl = $('cftc-val-rx');
    if (rxEl) {
      const rx = finite(s.reaction_score);
      rxEl.textContent = rx !== null ? `${rx > 0 ? '+' : rx < 0 ? '−' : ''}${Math.abs(rx).toFixed(2)}` : '—';
      rxEl.className = `cftc-mini-val ${rx === null || Math.abs(rx) < 0.01 ? '' : rx > 0 ? 'tone-long' : 'tone-short'}`;
    }

    const lagEl = $('cftc-lag-notice');
    if (lagEl) {
      const pubIso = d.latest_publication_time_ct || '';
      const pubTxt = pubIso ? pubIso.replace('T', ' ').replace('-06:00', ' CT').replace('-05:00', ' CT') : 'Friday 14:30 CT';
      const checkedTxt = !IS_PUBLIC && d.fetched_utc
        ? ` · API checked ${ctTimeFmt.format(new Date(d.fetched_utc))} CT`
        : '';
      lagEl.innerHTML = '';
      lagEl.append(
        el('strong', 'Release Lag Notice (CFTC DISAGG): '),
        document.createTextNode(`Positions reflect ${fmtDate(cur.report_date || d.latest_report_date)} close, published ${pubTxt}${checkedTxt}.`),
      );
    }
  }

  function renderChart(cur) {
    const titleEl = $('cftc-chart-title');
    const pillEl = $('cftc-oi-pill');
    const box = $('cftc-cot-chart');
    const tip = $('cftc-cot-tip');
    const rangeLbl = $('cftc-chart-range');
    if (titleEl && cur) {
      titleEl.textContent = `${cleanTitle(cur.short_name)} Disaggregated COT (% of Open Interest)`;
    }
    if (pillEl && cur) {
      pillEl.textContent = `OI ${fmtCompactOi(cur.open_interest)} · ${cur.report_date}`;
    }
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
      rangeLbl.textContent = `${fmtMonthYear(rows[0][0])} – ${fmtMonthYear(rows[rows.length - 1][0])} · ${rows.length}w`;
    }

    const W = Math.max(460, Math.round(box.clientWidth || 720));
    const H = 270;
    const pad = { l: 44, r: 14, t: 14, b: 28 };
    const pw = W - pad.l - pad.r;
    const ph = H - pad.t - pad.b;

    // Row layout: [date, oi, pm_pct, swap_pct, nc_pct, mm_pct, ot_pct, pm_net, nc_net, si_3y]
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

    const svg = svgEl('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': 'CFTC weekly disaggregated COT history' });

    const defs = svgEl('defs');
    const grad = svgEl('linearGradient', { id: 'cftc-nc-area', x1: '0', x2: '0', y1: '0', y2: '1' });
    grad.append(
      svgEl('stop', { offset: '0%', 'stop-color': 'var(--cftc-nc)', 'stop-opacity': '0.18' }),
      svgEl('stop', { offset: '100%', 'stop-color': 'var(--cftc-nc)', 'stop-opacity': '0.01' }),
    );
    defs.append(grad);
    svg.append(defs);

    const tickCount = 4;
    for (let k = 0; k <= tickCount; k++) {
      const val = minY + ((maxY - minY) * k) / tickCount;
      const y = yAt(val);
      svg.append(
        svgEl('line', { x1: pad.l, x2: W - pad.r, y1: y, y2: y, stroke: 'var(--grid)', 'stroke-width': 1 }),
        svgEl('text', { x: pad.l - 7, y: y + 3.5, 'text-anchor': 'end', fill: 'var(--ticks)', 'font-size': 10.5, 'font-family': 'var(--mono)' }, `${val > 0 ? '+' : val < 0 ? '−' : ''}${Math.abs(Math.round(val))}%`),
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
    const ncD = linePath(4);
    const areaD = `${ncD} L${xAt(rows.length - 1).toFixed(1)},${y0.toFixed(1)} L${xAt(0).toFixed(1)},${y0.toFixed(1)} Z`;

    svg.append(
      svgEl('path', { d: areaD, fill: 'url(#cftc-nc-area)' }),
      svgEl('path', { d: linePath(2), fill: 'none', stroke: 'var(--cftc-pm)', 'stroke-width': 1.9, 'stroke-dasharray': '4 3', 'stroke-linejoin': 'round' }),
      svgEl('path', { d: linePath(3), fill: 'none', stroke: 'var(--cftc-swap)', 'stroke-width': 2.0, 'stroke-linejoin': 'round' }),
      svgEl('path', { d: ncD, fill: 'none', stroke: 'var(--cftc-nc)', 'stroke-width': 2.3, 'stroke-linejoin': 'round' }),
    );

    const hoverLine = svgEl('line', { x1: pad.l, x2: pad.l, y1: pad.t, y2: H - pad.b, stroke: 'var(--crosshair)', 'stroke-width': 1, visibility: 'hidden' });
    const dotNc = svgEl('circle', { r: 4, fill: 'var(--cftc-nc)', stroke: 'var(--paper)', 'stroke-width': 1.5, visibility: 'hidden' });
    const dotSw = svgEl('circle', { r: 4, fill: 'var(--cftc-swap)', stroke: 'var(--paper)', 'stroke-width': 1.5, visibility: 'hidden' });
    const dotPm = svgEl('circle', { r: 3.5, fill: 'var(--cftc-pm)', stroke: 'var(--paper)', 'stroke-width': 1.5, visibility: 'hidden' });
    svg.append(hoverLine, dotPm, dotSw, dotNc);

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
      dotNc.setAttribute('cx', cx.toFixed(1));
      dotNc.setAttribute('cy', yAt(r[4]).toFixed(1));
      dotNc.setAttribute('visibility', 'visible');
      dotSw.setAttribute('cx', cx.toFixed(1));
      dotSw.setAttribute('cy', yAt(r[3]).toFixed(1));
      dotSw.setAttribute('visibility', 'visible');
      dotPm.setAttribute('cx', cx.toFixed(1));
      dotPm.setAttribute('cy', yAt(r[2]).toFixed(1));
      dotPm.setAttribute('visibility', 'visible');

      if (tip) {
        tip.hidden = false;
        tip.innerHTML = '';
        const siTxt = finite(r[9]) !== null ? ` · SI ${r[9].toFixed(2)}` : '';
        tip.append(el('strong', `${fmtDate(r[0])} · OI ${intFmt.format(r[1])}${siTxt}`));
        const mkRow = (dotCls, name, val) => {
          const row = el('div', '', 'cftc-tip-row');
          const left = el('span');
          left.append(el('i', '', `cftc-dot ${dotCls}`), document.createTextNode(name));
          row.append(left, el('b', val));
          return row;
        };
        tip.append(
          mkRow('cftc-dot-nc', 'Combined Spec (NC)', `${fmtSignedPct(r[4])} (${fmtSignedInt(r[8])})`),
          mkRow('cftc-dot-swap', 'Swap Dealers', fmtSignedPct(r[3])),
          mkRow('cftc-dot-pm', 'PMPU', `${fmtSignedPct(r[2])} (${fmtSignedInt(r[7])})`),
          mkRow('cftc-dot-other', 'MM / Other', `${fmtSignedPct(r[5])} / ${fmtSignedPct(r[6])}`),
        );
        const stageW = box.clientWidth || rect.width;
        const tipW = tip.offsetWidth || 235;
        const ptrPx = evt.clientX - rect.left;
        const leftPx = ptrPx + tipW + 24 > stageW ? Math.max(8, ptrPx - tipW - 14) : Math.max(8, ptrPx + 14);
        tip.style.left = `${leftPx}px`;
      }
    });
    hitRect.addEventListener('pointerleave', () => {
      hoverLine.setAttribute('visibility', 'hidden');
      dotNc.setAttribute('visibility', 'hidden');
      dotSw.setAttribute('visibility', 'hidden');
      dotPm.setAttribute('visibility', 'hidden');
      if (tip) tip.hidden = true;
    });
    svg.append(hitRect);
    box.append(svg);
  }

  function renderLedger(cur) {
    if (!cur) return;
    const titleEl = $('cftc-ledger-title');
    const subEl = $('cftc-ledger-sub');
    const tbody = $('cftc-ledger-rows');
    const modeLabel = state.dataset === 'combined' ? 'FUTURES + OPTIONS EQUIVALENT' : 'FUTURES ONLY';
    if (titleEl) {
      titleEl.textContent = `${cleanTitle(cur.short_name).toUpperCase()} PARTICIPANT POSITIONING LEDGER (${modeLabel})`;
    }
    if (subEl) {
      const c4l = finite(cur.conc_gross_top4_long_pct);
      const c4s = finite(cur.conc_gross_top4_short_pct);
      const concPart = c4l !== null && c4s !== null ? ` · Top-4 Conc ${pctFmt.format(c4l)}% L / ${pctFmt.format(c4s)}% S` : '';
      subEl.textContent = `CFTC DISAGG · Open Interest ${intFmt.format(cur.open_interest || 0)} contracts · 4w NC Flow ${fmtSignedInt(cur.nc_flow_4w)}${concPart}`;
    }
    if (!tbody) return;
    tbody.innerHTML = '';

    const roles = hubRoles(cur);
    const ledgerRows = [
      {
        label: 'Combined Spec (NC = MM + OTH)',
        cls: 'cftc-ledger-parent',
        long: cur.nc_long,
        short: cur.nc_short,
        net: cur.nc_net,
        pct: cur.nc_net_pct,
        wow: cur.change_nc_net,
        role: roles.nc,
      },
      {
        label: '↳ Managed Money',
        cls: 'cftc-ledger-child',
        long: cur.mm_long,
        short: cur.mm_short,
        net: cur.mm_net,
        pct: cur.mm_net_pct,
        wow: cur.change_mm_net,
        role: roles.mm,
      },
      {
        label: '↳ Other Reportables',
        cls: 'cftc-ledger-child',
        long: cur.other_long,
        short: cur.other_short,
        net: cur.other_net,
        pct: cur.other_net_pct,
        wow: cur.change_other_net,
        role: roles.other,
      },
      {
        label: 'Swap Dealers',
        cls: '',
        long: cur.swap_long,
        short: cur.swap_short,
        net: cur.swap_net,
        pct: cur.swap_net_pct,
        wow: cur.change_swap_net,
        role: roles.swap,
      },
      {
        label: 'PMPU',
        cls: '',
        long: cur.pm_long,
        short: cur.pm_short,
        net: cur.pm_net,
        pct: cur.pm_net_pct,
        wow: cur.change_pm_net,
        role: roles.pmpu,
      },
    ];

    for (const r of ledgerRows) {
      const tr = el('tr', '', r.cls);
      const netVal = finite(r.net);
      const wowVal = finite(r.wow);
      const netCls = netVal === null || Math.round(netVal) === 0 ? '' : netVal > 0 ? 'positive' : 'negative';
      const wowCls = wowVal === null || Math.round(wowVal) === 0 ? '' : wowVal > 0 ? 'positive' : 'negative';
      tr.append(
        el('td', r.label),
        el('td', finite(r.long) !== null ? intFmt.format(r.long) : '—'),
        el('td', finite(r.short) !== null ? intFmt.format(r.short) : '—'),
        el('td', fmtSignedInt(netVal), netCls),
        el('td', fmtSignedPct(r.pct), netCls),
        el('td', fmtSignedInt(wowVal), wowCls),
        el('td', r.role),
      );
      tbody.append(tr);
    }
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
      cntEl.textContent = `Showing ${filtered.length} of ${all.length} active ERCOT contracts (${hubTxt}) · Click any row to update the Sentiment Index & Ledger.`;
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

      const si = finite((c.sentiment || {}).sentiment_index);
      const siTd = el('td');
      if (si !== null) {
        siTd.append(el('span', si.toFixed(2), `cftc-si-pill ${sentimentTone(si)}`));
      } else {
        siTd.textContent = '—';
      }

      const wow = finite(c.nc_net_pct_wow);
      const wowCls = wow === null || Math.abs(wow) < 0.05 ? '' : wow > 0 ? 'positive' : 'negative';

      const c4l = finite(c.conc_gross_top4_long_pct);
      const c4s = finite(c.conc_gross_top4_short_pct);
      const concTxt = c4l !== null && c4s !== null ? `${pct0Fmt.format(c4l)}% / ${pct0Fmt.format(c4s)}%` : '—';

      tr.append(
        nameTd,
        oiTd,
        siTd,
        makeBarCell(c.nc_net_pct, 'var(--cftc-nc)'),
        el('td', fmtSignedPct(wow), wowCls),
        makeBarCell(c.pm_net_pct, 'var(--cftc-pm)'),
        el('td', fmtSignedPct(c.swap_net_pct)),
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
    renderControls();
    renderChart(cur);
    renderSentimentCard(cur);
    renderLedger(cur);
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
  document.querySelectorAll('#cftc-cot-quick button').forEach((b) => {
    b.addEventListener('click', () => {
      const qc = b.dataset.qcode;
      if (!qc || qc === state.code) return;
      state.code = qc;
      render();
    });
  });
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

  /**
   * Ensure CFTC COT data is loaded and the weekly SVG chart is sized to its visible container.
   * Invoked on direct tab clicks, hash navigation, and sub-tab switches back to CFTC Futures.
   */
  function syncVisiblePanel() {
    const pane = $('pos-pane-cftc');
    if (pane && pane.hidden) return;
    if (!state.data) loadData(false);
    else requestAnimationFrame(() => renderChart(currentContract()));
  }

  const posTab = $('position-tab');
  if (posTab) {
    posTab.addEventListener('click', syncVisiblePanel);
  }
  window.addEventListener('ercot:positioning-tab-shown', syncVisiblePanel);
  window.addEventListener('ercot:pos-subtab-changed', (evt) => {
    if (evt.detail?.tab === 'cftc') syncVisiblePanel();
  });
  let resizeTimer = 0;
  window.addEventListener('resize', () => {
    const pane = $('pos-pane-cftc');
    if (!state.data || panel.hidden || (pane && pane.hidden)) return;
    window.clearTimeout(resizeTimer);
    resizeTimer = window.setTimeout(() => renderChart(currentContract()), 120);
  });

  if (PUBLIC_DATA) {
    hydrateData(PUBLIC_DATA);
  } else {
    const ws = $('workspace');
    if (ws && !ws.hidden) syncVisiblePanel();
  }
})();
