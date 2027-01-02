/* ERCOT daily positioning & Participant Positioning sub-tab coordinator.
   Net each group within a single operating date and point. The date-specific
   type belongs to the award row; the registry supplies evidence.
   Pure aggregation, role styling, and KPI calculations stay separated from DOM effects. */
(() => {
  'use strict';
  const $ = (id) => document.getElementById(id);

  // Public ERCOT NP3-966-ER 60-day disclosure calendar milestones (dates are publication dates).
  const DISCLOSURE_MILESTONES = Object.freeze([
    Object.freeze({
      iso: '2027-02-02',
      shortDate: 'Feb 2',
      label: '365d Post-RTC+B full year',
      detail: '365d Post-RTC+B (Feb 2)',
    }),
    Object.freeze({
      iso: '2027-03-31',
      shortDate: 'Mar 31',
      label: 'NPRR1188 DAM bid curves',
      detail: 'NPRR1188 DAM curves (Mar 31)',
    }),
  ]);

  const ROLE_CLASS_MAP = Object.freeze({
    'Financial trader': 'role-fin',
    'Asset owner': 'role-owner',
    'Retail/load': 'role-retail',
    'Merchant/dealer': 'role-merch',
    'Mixed/agent': 'role-mixed',
    Unresolved: 'role-unres',
  });

  const subTabState = { active: 'cftc' };
  let drawChartRef = null;

  /**
   * Map a participant role label to its deterministic CSS modifier class.
   * Pure helper: falls back to `role-unres` for any unrecognized or missing label.
   */
  function roleClassName(typeName) {
    return ROLE_CLASS_MAP[typeName] || 'role-unres';
  }

  /**
   * Return today's calendar date (YYYY-MM-DD) in ERCOT Central time.
   * Explicit clock-boundary helper so downstream countdown calculations remain pure.
   */
  function todayChicagoIso(now = new Date()) {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Chicago',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(now);
  }

  /**
   * Compute signed whole calendar days from `fromIso` to `toIso` using UTC midnight
   * so daylight-saving transitions never introduce +/-1 day drift.
   */
  function calendarDayDelta(fromIso, toIso) {
    const startMs = Date.parse(fromIso + 'T00:00:00Z');
    const endMs = Date.parse(toIso + 'T00:00:00Z');
    if (!Number.isFinite(startMs) || !Number.isFinite(endMs)) return 0;
    return Math.round((endMs - startMs) / 86_400_000);
  }

  /**
   * Build display copy for the 60-Day Disclosure Watch KPI card from an explicit CT date.
   * Pure function: returns `{ headline, sub, meta, toneClass }` without reading the clock.
   */
  function resolveDisclosureWatch(todayIso, milestones = DISCLOSURE_MILESTONES) {
    const scored = milestones.map((m) => ({
      ...m,
      daysRemaining: calendarDayDelta(todayIso, m.iso),
    }));
    const next = scored.find((m) => m.daysRemaining >= 0) || null;
    if (!next) {
      return {
        headline: 'All unlocked',
        sub: scored.map((m) => m.detail).join(' · '),
        meta: 'Public ERCOT NP3-966-ER disclosure calendar',
        toneClass: 'positive',
      };
    }
    const headline =
      next.daysRemaining === 0
        ? 'Today · ' + next.shortDate
        : next.daysRemaining + 'd → ' + next.shortDate;
    const subParts = scored.map((m) =>
      m.daysRemaining > 0
        ? m.detail + ' (' + m.daysRemaining + 'd)'
        : m.daysRemaining === 0
          ? m.detail + ' (today)'
          : m.detail + ' (open)',
    );
    return {
      headline,
      sub: subParts.join(' · '),
      meta: 'Next: ' + next.label + ' (60d disclosure lag)',
      toneClass: 'accent',
    };
  }

  /**
   * Switch the active Participant Positioning sub-pane across every declared
   * `[data-pos-subtab]` tab (e.g. `cftc` and `dam60` on Public, plus `clr2d` on Private Desk).
   * Updates ARIA tab attributes, toggles controlled pane visibility, broadcasts the
   * selection event, and triggers a clean chart redraw when the 60-Day DAM SVG becomes visible.
   */
  function setPosSubTab(nextTab) {
    const buttons = Array.from(document.querySelectorAll('#pos-subtabs [data-pos-subtab]'));
    const validTabs = buttons.map((btn) => btn.dataset.posSubtab).filter(Boolean);
    const target = validTabs.includes(nextTab) ? nextTab : (validTabs[0] || 'cftc');
    subTabState.active = target;
    buttons.forEach((btn) => {
      const selected = btn.dataset.posSubtab === target;
      btn.setAttribute('aria-selected', String(selected));
      btn.tabIndex = selected ? 0 : -1;
      const paneId = btn.getAttribute('aria-controls');
      const pane = paneId ? $(paneId) : null;
      if (pane) pane.hidden = !selected;
    });
    window.dispatchEvent(new CustomEvent('ercot:pos-subtab-changed', { detail: { tab: target } }));
    if (target === 'dam60' && typeof drawChartRef === 'function') {
      requestAnimationFrame(() => drawChartRef());
    }
  }

  // Wire sub-tabs immediately so CFTC Futures remains interactive even if 60-day DAM data is absent.
  const subTabButtons = Array.from(document.querySelectorAll('#pos-subtabs [data-pos-subtab]'));
  subTabButtons.forEach((btn, idx) => {
    btn.addEventListener('click', () => setPosSubTab(btn.dataset.posSubtab));
    btn.addEventListener('keydown', (evt) => {
      if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(evt.key)) return;
      evt.preventDefault();
      const nextIdx =
        evt.key === 'Home'
          ? 0
          : evt.key === 'End'
            ? subTabButtons.length - 1
            : (idx + (evt.key === 'ArrowRight' ? 1 : subTabButtons.length - 1)) % subTabButtons.length;
      const targetBtn = subTabButtons[nextIdx];
      setPosSubTab(targetBtn.dataset.posSubtab);
      targetBtn.focus();
    });
  });
  setPosSubTab('cftc');

  let data = window.DATA;
  if (!data || !data.dates?.length || !data.points?.length || !data.days?.length) {
    $('load-error').hidden = false;
    $('load-error').textContent =
      'The positioning data is missing. Open the packaged participant positioning app.';
    return;
  }

  const SCALE = 1_000_000;
  const nf = new Intl.NumberFormat('en-US', { maximumFractionDigits: 3 });
  const nf0 = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });
  const exact = new Intl.NumberFormat('en-US', { maximumFractionDigits: 6 });
  const signed = new Intl.NumberFormat('en-US', {
    signDisplay: 'exceptZero',
    maximumFractionDigits: 3,
  });
  const shortDate = new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  });
  const fullDate = new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  });
  const pointKinds = {
    hub: 'Hub',
    load_zone: 'Load zone',
    resource_node: 'Plant node',
    plant_node: 'Plant node',
  };
  const groupNames = { Hub: 'Hubs', 'Load zone': 'Load zones', 'Plant node': 'Plant nodes' };
  const finColor = 'var(--fin)';
  const ownerColor = 'var(--owner)';
  const parseDay = (iso) => new Date(iso + 'T00:00:00Z');
  const displayDay = (i, format = fullDate) => format.format(parseDay(data.dates[i]));
  const fmt = (value) => nf.format(value / SCALE);
  const fmtSigned = (value) => signed.format(value / SCALE);
  const kind = (point) => pointKinds[point.kind] || point.kind || 'Location';
  const tone = (n) => (n > 0 ? 'positive' : n < 0 ? 'negative' : '');
  const make = (tag, value, className) => {
    const node = document.createElement(tag);
    if (value !== undefined) node.textContent = value;
    if (className) node.className = className;
    return node;
  };
  const option = (value, label) => new Option(label, String(value));

  /**
   * Build a styled color-coded role pill span for participant type and book tables.
   */
  function createRolePill(typeName) {
    return make('span', typeName, 'role-pill ' + roleClassName(typeName));
  }

  // Integer millionths of MWh keep tiny quantities and offsetting books exact.
  function blank() {
    return { buy: 0, sell: 0, net: 0, gross: 0, n: 0, active: 0 };
  }
  function add(book, buy, sell) {
    book.buy += buy;
    book.sell += sell;
    book.net += buy - sell;
    book.gross += buy + sell;
    book.n++;
    if (buy + sell > 0) book.active++;
  }

  /**
   * Aggregate raw award rows for one operating date and settlement point into per-type totals.
   * Pure transformation: does not mutate input `rows` or `dataset`.
   */
  function aggregate(rows, typeCount, fIdx, aIdx) {
    const types = Array.from({ length: typeCount }, blank);
    const total = blank();
    for (const [, buy, sell, t] of rows) {
      const b = Math.round(buy * SCALE);
      const s = Math.round(sell * SCALE);
      add(types[t], b, s);
      add(total, b, s);
    }
    const financial = types[fIdx] || blank();
    const owners = types[aIdx] || blank();
    const opposite = (financial.net > 0 && owners.net < 0) || (financial.net < 0 && owners.net > 0);
    return { types, total, financial, owners, opposite };
  }

  /**
   * Transform a full participant positioning payload into its derived `[day][point]` cell matrix
   * and role-index lookup without mutating `dataset`.
   */
  function buildDerivedDataset(dataset) {
    const fIdx = dataset.types.indexOf('Financial trader');
    const aIdx = dataset.types.indexOf('Asset owner');
    const uIdx = dataset.types.indexOf('Unresolved');
    const cellGrid = dataset.days.map((day) =>
      dataset.points.map((_, p) => aggregate(day[p] || [], dataset.types.length, fIdx, aIdx)),
    );
    return { fType: fIdx, aType: aIdx, unresolved: uIdx, cells: cellGrid };
  }

  let derived = buildDerivedDataset(data);
  let fType = derived.fType;
  let aType = derived.aType;
  let unresolved = derived.unresolved;
  let cells = derived.cells;

  const state = {
    d: data.dates.length - 1,
    p: Math.max(
      0,
      data.points.findIndex((x) => x.code === 'HB_NORTH'),
    ),
    span: 30,
    only: false,
    bookType: 'all',
    bookSide: 'all',
    query: '',
    limit: 12,
  };
  const getCell = () => cells[state.d][state.p];

  /**
   * Compute all summary values for the 4-card 60-Day DAM KPI strip.
   * Pure function: takes `dataset`, `cellGrid`, indices, and explicit `todayIso`.
   */
  function computeDam60Kpis(dataset, cellGrid, dayIdx, pointIdx, unresIdx, todayIso) {
    const latestIdx = dataset.dates.length - 1;
    const dayCells = cellGrid[dayIdx];
    const selectedCell = dayCells[pointIdx];
    const selectedPoint = dataset.points[pointIdx];
    const oppCount = dayCells.filter((c) => c.opposite).length;

    const selUnres = selectedCell.types[unresIdx]?.gross || 0;
    const selGross = selectedCell.total.gross;
    const selReviewedPct = selGross ? ((selGross - selUnres) / selGross) * 100 : null;
    const selUnresPct = selGross ? (selUnres / selGross) * 100 : null;

    let dayGross = 0;
    let dayUnres = 0;
    for (const c of dayCells) {
      dayGross += c.total.gross;
      dayUnres += c.types[unresIdx]?.gross || 0;
    }
    const dayReviewedPct = dayGross ? ((dayGross - dayUnres) / dayGross) * 100 : null;

    const latestFull = fullDate.format(parseDay(dataset.dates[latestIdx]));
    const latestShort = shortDate.format(parseDay(dataset.dates[latestIdx]));
    const firstFull = fullDate.format(parseDay(dataset.dates[0]));
    const selectedShort = shortDate.format(parseDay(dataset.dates[dayIdx]));

    return {
      tabMeta:
        'Thru ' + latestShort + ' · ' + dataset.dates.length + 'd · ' + dataset.points.length + ' loc',
      latestValue: latestFull,
      spanText: dataset.dates.length + 'd sample · ' + firstFull + ' – ' + latestFull,
      lagText:
        dayIdx === latestIdx
          ? 'Viewing latest release · 60-day ERCOT lag'
          : 'Viewing ' + selectedShort + ' · 60-day ERCOT lag',
      oppValue: oppCount + ' / ' + dataset.points.length,
      oppSub: selectedPoint.name + ': ' + alignment(selectedCell),
      oppMeta: 'On ' + selectedShort + ' · Financial traders vs. Asset owners',
      covValue: selReviewedPct !== null ? selReviewedPct.toFixed(1) + '%' : '—',
      covSub:
        selUnresPct !== null
          ? selectedPoint.name +
            ' · ' +
            selUnresPct.toFixed(1) +
            '% unresolved' +
            (dayReviewedPct !== null ? ' · All-19 ' + dayReviewedPct.toFixed(1) + '%' : '')
          : selectedPoint.name + ' · No positive awards',
      covMeta:
        selGross > 0
          ? nf0.format(selGross / SCALE) +
            ' MWh gross · ' +
            selectedCell.total.active +
            ' active ' +
            (selectedCell.total.active === 1 ? 'QSE' : 'QSEs')
          : 'Zero awarded volume on selected date',
      watch: resolveDisclosureWatch(todayIso),
    };
  }

  /**
   * Render the 4-card 60-Day DAM KPI strip and update the sub-tab freshness badge.
   */
  function renderDam60Kpis() {
    const kpi = computeDam60Kpis(data, cells, state.d, state.p, unresolved, todayChicagoIso());
    const tabMeta = $('pos-tab-dam-meta');
    if (tabMeta) tabMeta.textContent = kpi.tabMeta;
    const grid = $('dam60-kpi-grid');
    if (!grid) return;
    grid.hidden = false;
    $('dam-kpi-latest').textContent = kpi.latestValue;
    $('dam-kpi-span').textContent = kpi.spanText;
    $('dam-kpi-lag').textContent = kpi.lagText;
    $('dam-kpi-opp').textContent = kpi.oppValue;
    $('dam-kpi-opp-sub').textContent = kpi.oppSub;
    $('dam-kpi-opp-meta').textContent = kpi.oppMeta;
    $('dam-kpi-cov').textContent = kpi.covValue;
    $('dam-kpi-cov-sub').textContent = kpi.covSub;
    $('dam-kpi-cov-meta').textContent = kpi.covMeta;
    const watchVal = $('dam-kpi-watch');
    watchVal.textContent = kpi.watch.headline;
    watchVal.className = 'dam60-kpi-value ' + kpi.watch.toneClass;
    $('dam-kpi-watch-sub').textContent = kpi.watch.sub;
    $('dam-kpi-watch-meta').textContent = kpi.watch.meta;
  }

  // No observed rows, explicit zero awards, and active flat books have different meanings.
  function activity(x) {
    if (!x.n) return 'No award rows';
    if (!x.active) return 'Zero awards';
    return x.active + ' active ' + (x.active === 1 ? 'QSE' : 'QSEs') + (x.net === 0 ? ' · Flat' : '');
  }
  function alignment(c) {
    if (c.opposite) return 'Opposite sides';
    if (!c.financial.active && !c.owners.active) return 'Neither group active';
    if (!c.financial.active || !c.owners.active) return 'One group inactive';
    if (c.financial.net === 0 || c.owners.net === 0) return 'Flat group net';
    return c.financial.net > 0 ? 'Both net buyers' : 'Both net sellers';
  }
  function compareNote(c) {
    if (c.opposite)
      return c.financial.net > 0
        ? 'Reviewed financial traders bought more than they sold. Reviewed asset owners sold more than they bought.'
        : 'Reviewed financial traders sold more than they bought. Reviewed asset owners bought more than they sold.';
    if (!c.financial.active && !c.owners.active)
      return 'Neither reviewed comparison group had positive awards here. This day is excluded from opposite-side counts.';
    if (!c.financial.active || !c.owners.active)
      return 'Both reviewed groups need active awards and opposing nonzero daily net MWh to count as opposite.';
    if (c.financial.net === 0 || c.owners.net === 0)
      return 'At least one active comparison group finished flat. Opposite sides require a strictly positive net and a strictly negative net.';
    return 'Both reviewed groups finished on the same side of this location’s day-ahead energy awards.';
  }
  function compact(value) {
    const v = value / SCALE,
      mag = Math.abs(v);
    if (mag && mag < 0.1) return v > 0 ? '+<0.1' : '−<0.1';
    if (mag >= 1_000_000) return (v > 0 ? '+' : '−') + nf.format(Number((mag / 1_000_000).toFixed(1))) + 'm';
    if (mag >= 10_000) return (v > 0 ? '+' : '−') + nf.format(Number((mag / 1000).toFixed(1))) + 'k';
    return fmtSigned(value);
  }
  function locationList() {
    const day = cells[state.d],
      list = $('points');
    const count = day.filter((c) => c.opposite).length;
    $('overview-count').textContent = count + ' of ' + data.points.length + ' on opposite sides';
    $('overview-toggle').textContent = document.querySelector('.overview').classList.contains('open')
      ? 'Close list'
      : data.points[state.p].name + ' ▾';
    list.replaceChildren();
    const groups = new Map();
    data.points.forEach((point, p) => {
      if (state.only && !day[p].opposite) return;
      const label = kind(point);
      if (!groups.has(label)) groups.set(label, []);
      groups.get(label).push(p);
    });
    for (const [label, ps] of groups) {
      list.append(make('div', groupNames[label] || label, 'group-title'));
      for (const p of ps) {
        const point = data.points[p],
          cell = day[p],
          b = make('button', undefined, 'location-btn');
        b.type = 'button';
        b.dataset.point = p;
        b.setAttribute('aria-pressed', String(p === state.p));
        b.title = point.name + ' · ' + alignment(cell);
        const name = make('span', point.name, 'loc-name');
        if (cell.opposite) {
          const mark = make('span', '⇄', 'op-mark');
          mark.setAttribute('aria-label', 'Opposite sides');
          name.append(mark);
        }
        b.append(name);
        for (const x of [cell.financial, cell.owners]) {
          const v = make(
            'span',
            x.active ? compact(x.net) : '—',
            'loc-val ' + (x.active ? tone(x.net) : 'inactive'),
          );
          v.title = x.active ? exact.format(x.net / SCALE) + ' net MWh' : activity(x);
          b.append(v);
        }
        b.addEventListener('click', () => chooseLocation(p));
        list.append(b);
      }
    }
    if (!groups.size)
      list.append(make('p', 'No locations have opposing reviewed groups on this date.', 'empty'));
  }
  function metric(netId, countId, b) {
    const value = $(netId);
    value.className = 'number ' + (b.active ? tone(b.net) : 'inactive');
    value.replaceChildren(document.createTextNode(b.active ? fmtSigned(b.net) : '—'), make('small', 'MWh'));
    $(countId).textContent = activity(b);
  }
  function focus() {
    const c = getCell(),
      p = data.points[state.p];
    $('point-identity').textContent = kind(p) + '  /  ' + p.code;
    $('focus-title').textContent = p.name;
    $('alignment').textContent = alignment(c);
    $('alignment').className = 'alignment' + (c.opposite ? ' opposite' : '');
    $('alignment-note').textContent = compareNote(c);
    metric('fin-net', 'fin-count', c.financial);
    metric('owner-net', 'owner-count', c.owners);
    const un = c.types[unresolved]?.gross || 0;
    $('coverage').textContent = c.total.gross
      ? (((c.total.gross - un) / c.total.gross) * 100).toFixed(1) + '%'
      : '—';
    $('coverage-fill').style.width = c.total.gross ? $('coverage').textContent : '0%';
    $('coverage-detail').textContent = c.total.gross ? fmt(un) + ' MWh unresolved' : 'No positive awards';
  }

  const svgNS = 'http://www.w3.org/2000/svg';
  function svgEl(tag, attrs, label) {
    const n = document.createElementNS(svgNS, tag);
    Object.entries(attrs).forEach(([k, v]) => n.setAttribute(k, v));
    if (label !== undefined) n.textContent = label;
    return n;
  }
  // Use the selected lookback ending at the operating date. Lines break wherever the cohort had no awards.
  function drawChart() {
    const start = Math.max(0, state.d - state.span + 1),
      len = state.d - start + 1;
    const box = $('chart'),
      width = Math.max(270, box.clientWidth || 760),
      height = box.clientHeight || 193;
    const W = width,
      H = height,
      L = 56,
      R = 15,
      T = 12,
      B = 25,
      IW = W - L - R,
      IH = H - T - B;
    const series = [
      { key: 'financial', color: finColor },
      { key: 'owners', color: ownerColor },
    ];
    const frame = cells.slice(start, state.d + 1).map((day) => day[state.p]);
    const absMax = Math.max(1, ...frame.flatMap((c) => series.map((s) => Math.abs(c[s.key].net / SCALE))));
    const pow = 10 ** Math.floor(Math.log10(absMax));
    const cap = [1, 2, 2.5, 5, 10].map((v) => v * pow).find((v) => v >= absMax) || absMax;
    const x = (i) => (len === 1 ? L + IW / 2 : L + (i / (len - 1)) * IW);
    const y = (v) => T + ((cap - v) / (2 * cap)) * IH;
    const sv = svgEl('svg', {
      viewBox: '0 0 ' + W + ' ' + H,
      role: 'img',
      'aria-label':
        'Daily signed net MWh for financial traders and asset owners at ' + data.points[state.p].name,
    });
    for (const v of [-cap, -cap / 2, 0, cap / 2, cap]) {
      const yy = y(v);
      sv.append(
        svgEl('line', {
          x1: L,
          x2: W - R,
          y1: yy,
          y2: yy,
          stroke: v === 0 ? 'var(--axis)' : 'var(--grid)',
          'stroke-dasharray': v === 0 ? '' : '3 3',
        }),
      );
      const amount = Math.abs(v) >= 1000 ? nf.format(v / 1000) + 'k' : nf.format(v);
      sv.append(
        svgEl(
          'text',
          {
            x: L - 6,
            y: yy + 3,
            'text-anchor': 'end',
            fill: 'var(--ticks)',
            'font-size': '11',
            'font-family': 'ui-monospace,monospace',
          },
          amount,
        ),
      );
    }
    const ticks = Math.min(len, width < 420 ? 3 : 6);
    for (let j = 0; j < ticks; j++) {
      const i = ticks === 1 ? 0 : Math.round((j / (ticks - 1)) * (len - 1));
      sv.append(
        svgEl(
          'text',
          {
            x: x(i),
            y: H - 4,
            'text-anchor': j === 0 && ticks > 1 ? 'start' : j === ticks - 1 && ticks > 1 ? 'end' : 'middle',
            fill: 'var(--ticks)',
            'font-size': '11',
          },
          displayDay(start + i, shortDate),
        ),
      );
    }
    for (const s of series) {
      let path = '',
        previous = false;
      frame.forEach((c, i) => {
        const b = c[s.key];
        if (!b.active) {
          previous = false;
          return;
        }
        path += (previous ? ' L' : ' M') + x(i).toFixed(1) + ' ' + y(b.net / SCALE).toFixed(1);
        previous = true;
        if (len < 40 || i === len - 1 || (!frame[i - 1]?.[s.key]?.active && !frame[i + 1]?.[s.key]?.active))
          sv.append(
            svgEl('circle', {
              cx: x(i),
              cy: y(b.net / SCALE),
              r: i === len - 1 ? 3.3 : 2,
              fill: s.color,
            }),
          );
      });
      sv.append(
        svgEl('path', {
          d: path,
          stroke: s.color,
          'stroke-width': 2.1,
          fill: 'none',
          'stroke-linecap': 'round',
          'stroke-linejoin': 'round',
        }),
      );
    }
    const line = svgEl('line', {
      x1: 0,
      x2: 0,
      y1: T,
      y2: H - B,
      stroke: 'var(--crosshair)',
      'stroke-dasharray': '3 3',
      visibility: 'hidden',
    });
    sv.append(line);
    const indexAt = (evt) => {
      const rect = sv.getBoundingClientRect();
      return Math.round(
        Math.max(0, Math.min(1, (((evt.clientX - rect.left) * width) / rect.width - L) / IW)) * (len - 1),
      );
    };
    sv.addEventListener('pointermove', (evt) => {
      const i = indexAt(evt),
        c = frame[i];
      line.setAttribute('x1', x(i));
      line.setAttribute('x2', x(i));
      line.setAttribute('visibility', 'visible');
      const value = (b) => (b.active ? fmtSigned(b.net) + ' MWh' : activity(b));
      $('chart-tip').hidden = false;
      $('chart-tip').textContent =
        displayDay(start + i) + '  ·  Financial ' + value(c.financial) + '  ·  Owners ' + value(c.owners);
    });
    sv.addEventListener('pointerleave', () => {
      line.setAttribute('visibility', 'hidden');
      $('chart-tip').hidden = true;
    });
    sv.addEventListener('click', (evt) => chooseDay(start + indexAt(evt)));
    box.replaceChildren(sv);
    $('chart-tip').hidden = true;
    $('trend-period').textContent = displayDay(start) + ' – ' + displayDay(state.d);
    document
      .querySelectorAll('[data-window]')
      .forEach((b) => b.setAttribute('aria-pressed', String(Number(b.dataset.window) === state.span)));
  }
  function history() {
    const list = $('opposite-days'),
      days = cells.flatMap((d, i) => (d[state.p].opposite ? [i] : []));
    list.replaceChildren(option('', days.length ? 'Jump to an operating day' : 'No opposing days'));
    for (const d of days.reverse())
      list.append(
        option(
          d,
          displayDay(d) + ' · ' + (cells[d][state.p].financial.net > 0 ? 'Financial buys' : 'Financial sells'),
        ),
      );
    list.disabled = !days.length;
    $('opposite-count').textContent = days.length + ' / ' + data.dates.length + ' dates';
  }

  function numCell(value, net = false) {
    const td = make('td', net ? fmtSigned(value) : fmt(value), net ? tone(value) : '');
    td.title = exact.format(value / SCALE) + ' MWh';
    return td;
  }
  /**
   * Render the Participant Types breakdown table with color-coded role pills
   * that filter the QSE books table on click.
   */
  function typeTable() {
    const c = getCell(),
      body = $('type-rows');
    body.replaceChildren();
    c.types.forEach((b, t) => {
      const tr = make('tr'),
        head = make('td'),
        link = make('button', undefined, 'type-link');
      link.type = 'button';
      link.append(createRolePill(data.types[t]));
      link.addEventListener('click', () => {
        state.bookType = String(t);
        state.bookSide = 'all';
        state.query = '';
        state.limit = 12;
        books();
        $('books-section').scrollIntoView({ block: 'start' });
      });
      head.append(link);
      tr.append(head, make('td', String(b.active)), numCell(b.buy), numCell(b.sell), numCell(b.net, true));
      tr.title = activity(b);
      body.append(tr);
    });
    const b = c.total,
      tr = make('tr');
    tr.append(
      make('td', 'All types'),
      make('td', String(b.active)),
      numCell(b.buy),
      numCell(b.sell),
      numCell(b.net, true),
    );
    $('type-total').replaceChildren(tr);
  }
  function selectedBooks() {
    return (data.days[state.d][state.p] || [])
      .map(([id, b, s, t]) => {
        const buy = Math.round(b * SCALE),
          sell = Math.round(s * SCALE),
          q = data.qses[id];
        const day = data.dates[state.d];
        const role = (data.meta?.roleVersions?.[q.code] || []).find(
          (v) => v.type === t && (!v.first || v.first <= day) && (!v.last || day <= v.last),
        );
        return { id, buy, sell, t, net: buy - sell, q, role, name: role?.name || q.name || '' };
      })
      .filter(({ q, t, net, buy, sell, name }) => {
        if (state.bookType !== 'all' && t !== Number(state.bookType)) return false;
        if (state.query && ![name, q.code].some((v) => v.toLowerCase().includes(state.query.toLowerCase())))
          return false;
        return (
          state.bookSide === 'all' ||
          (state.bookSide === 'buy' && net > 0) ||
          (state.bookSide === 'sell' && net < 0) ||
          (state.bookSide === 'flat' && net === 0 && buy + sell > 0) ||
          (state.bookSide === 'inactive' && buy + sell === 0)
        );
      })
      .sort(
        (a, b) =>
          Math.abs(b.net) - Math.abs(a.net) ||
          b.buy + b.sell - a.buy - a.sell ||
          a.q.code.localeCompare(b.q.code),
      );
  }
  function books() {
    const rows = selectedBooks(),
      body = $('book-rows');
    body.replaceChildren();
    $('book-type').value = state.bookType;
    $('book-side').value = state.bookSide;
    $('book-search').value = state.query;
    for (const r of rows.slice(0, state.limit)) {
      const tr = make('tr'),
        head = make('td'),
        link = make('button', r.name || r.q.code, 'book-link'),
        typeCell = make('td');
      link.type = 'button';
      link.append(make('small', r.q.code));
      link.addEventListener('click', () => bookDialog(r));
      head.append(link);
      typeCell.append(createRolePill(data.types[r.t]));
      tr.append(head, typeCell, numCell(r.buy), numCell(r.sell), numCell(r.net, true));
      body.append(tr);
    }
    if (!rows.length) {
      const tr = make('tr'),
        td = make('td', 'No observed books match these filters.', 'empty');
      td.colSpan = 5;
      tr.append(td);
      body.append(tr);
    }
    $('book-count').textContent = rows.length
      ? 'Showing ' +
        Math.min(state.limit, rows.length) +
        ' of ' +
        rows.length +
        ' ' +
        (rows.length === 1 ? 'book' : 'books') +
        ' by absolute net MWh'
      : '0 books';
    $('more-books').hidden = state.limit >= rows.length;
  }
  function download() {
    const cols = [
      'operating_date',
      'location',
      'qse',
      'registered_name',
      'participant_type',
      'bought_mwh',
      'sold_mwh',
      'net_mwh',
    ];
    const safeText = (s) => (/^[=+@\-\t\r]/.test(String(s)) ? "'" + s : String(s));
    const quote = (s) => '"' + String(s).replaceAll('"', '""') + '"';
    const rows = selectedBooks().map((r) =>
      [data.dates[state.d], data.points[state.p].code, r.q.code, r.name, data.types[r.t]]
        .map(safeText)
        .concat([r.buy / SCALE, r.sell / SCALE, r.net / SCALE]),
    );
    const file = new Blob(
      ['\uFEFF' + [cols, ...rows].map((r) => r.map(quote).join(',')).join('\r\n') + '\r\n'],
      { type: 'text/csv;charset=utf-8' },
    );
    const url = URL.createObjectURL(file),
      a = document.createElement('a');
    a.href = url;
    a.download = 'ERCOT_' + data.points[state.p].code + '_' + data.dates[state.d] + '_books.csv';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function detailList(entries) {
    const list = make('dl');
    for (const [title, desc] of entries) {
      list.append(make('dt', title), make('dd', String(desc)));
    }
    return list;
  }
  function externalLink(url, label) {
    try {
      const u = new URL(url);
      if (!['http:', 'https:'].includes(u.protocol)) return null;
      const a = make('a', label);
      a.href = u.href;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      return a;
    } catch {
      return null;
    }
  }
  function dialog(title, ...children) {
    $('info').classList.remove('matrix-dialog');
    $('info-heading').textContent = title;
    $('info-body').replaceChildren(...children);
    $('info').showModal();
  }
  function matrixDialog() {
    const wrap = make('div', undefined, 'matrix-scroll'),
      table = make('table'),
      head = table.createTHead().insertRow();
    for (const label of ['Settlement point', ...data.types]) {
      const th = make('th', label);
      th.scope = 'col';
      head.append(th);
    }
    const body = table.createTBody();
    data.points.forEach((point, p) => {
      const cell = cells[state.d][p],
        tr = body.insertRow(),
        th = make('th'),
        link = make('button', point.name, 'type-link');
      link.type = 'button';
      th.scope = 'row';
      if (cell.opposite) link.append(make('span', '⇄', 'op-mark'));
      link.addEventListener('click', () => {
        $('info').close();
        chooseLocation(p);
        $('focus-title').scrollIntoView({ block: 'center' });
      });
      th.append(link);
      tr.append(th);
      for (const book of cell.types) {
        const td = book.active ? numCell(book.net, true) : make('td', '—', 'inactive');
        if (book.active && book.net) {
          const opacity = Math.min(0.25, 0.05 + 0.04 * Math.log10(1 + Math.abs(book.net / SCALE)));
          td.style.backgroundColor =
            'rgba(' + (book.net > 0 ? '0,166,132' : '234,86,105') + ',' + opacity + ')';
        }
        td.title = activity(book) + (book.active ? ' · ' + exact.format(book.net / SCALE) + ' net MWh' : '');
        tr.append(td);
      }
    });
    wrap.append(table);
    dialog(
      'All ' + data.points.length + ' locations',
      make('p', displayDay(state.d) + ' · Daily net MWh by participant type', 'matrix-date'),
      make(
        'p',
        'Positive values are net buys. Negative values are net sells. Zero indicates an active flat book. A dash indicates no positive awards.',
      ),
      make('p', '⇄ marks strictly opposite net positions for reviewed financial traders and asset owners.'),
      wrap,
    );
    $('info').classList.add('matrix-dialog');
  }
  function bookDialog(r) {
    const { q, role } = r,
      title = r.name || q.code;
    const evidence = [make('h3', 'Classification evidence')];
    evidence.push(
      make(
        'p',
        role?.why || 'The crosswalk has no effective role evidence for this QSE on this operating date.',
      ),
    );
    if (role?.asof) evidence.push(make('p', 'Evidence as of ' + role.asof));
    if (role?.first || role?.last)
      evidence.push(
        make(
          'p',
          'Classification applies ' +
            (role.first || 'from the start of the sample') +
            ' through ' +
            (role.last || 'the end of the sample') +
            '.',
        ),
      );
    const urls = Array.isArray(role?.url) ? role.url : String(role?.url || '').split(/\s*\|\s*|\s+/);
    urls.filter(Boolean).forEach((url, i) => {
      const a = externalLink(url, 'Open evidence source' + (urls.length > 1 ? ' ' + (i + 1) : ''));
      if (a) {
        const p = make('p');
        p.append(a);
        evidence.push(p);
      }
    });
    dialog(
      title,
      detailList([
        ['QSE', q.code],
        ['Operating date', displayDay(state.d)],
        ['Settlement point', data.points[state.p].code],
        ['Type on this date', data.types[r.t]],
        ['Bought', fmt(r.buy) + ' MWh'],
        ['Sold', fmt(r.sell) + ' MWh'],
        ['Net', fmtSigned(r.net) + ' MWh'],
      ]),
      ...evidence,
    );
  }
  function methodDialog() {
    const clock = data.meta?.dateClocks?.[state.d];
    const nodes = [
      make('h3', 'CFTC electricity futures (~3-day lag)'),
      make(
        'p',
        'Weekly CFTC Disaggregated Commitments of Traders (Electricity) reports Tuesday-close open interest across active ICE and Nodal ERCOT power contracts, published Fridays at 2:30 PM Central. Combined Speculators (NC) equal Managed Money plus Other Reportables; the 3-Year Sentiment Index normalizes NC net length over a rolling 156-week window.',
      ),
      make('h3', 'Awarded energy (ERCOT 60-day DAM)'),
      make(
        'p',
        'Each book sums hourly awards on one ERCOT Central operating date at one settlement point. Buys are DAM energy-bid MWh. Sells are DAM energy-only-offer MWh. Net MWh equals buys minus sells.',
      ),
      make('h3', 'Opposite sides'),
      make(
        'p',
        'Financial traders and asset owners are on opposite sides when their reviewed groups have aggregate daily net MWh with strictly opposite signs at the same location. A flat or inactive group does not qualify. Each group pools its own awards. Individual counterparties are undisclosed in these records.',
      ),
      make('h3', 'Role coverage'),
      make(
        'p',
        'A QSE can represent several businesses. The retrospective crosswalk assigns one type per QSE and operating date using evidence about the registered business. Reviewed volume is gross bought plus sold MWh assigned to any type except Unresolved, including Mixed/agent. Role labels describe the institution based on a retrospective review, applied over its observed award dates. The QSE drilldown shows the evidence for each assignment.',
      ),
      make('h3', 'Release timing'),
      make(
        'p',
        'The horizontal axis follows delivery. ERCOT releases these public participant-level records after delivery in its 60-Day DAM Disclosure Reports.',
      ),
    ];
    if (clock) {
      const attrs = [];
      if (clock.publication_time) attrs.push(['Published (UTC)', clock.publication_time]);
      if (clock.known_at_time) attrs.push(['Award data known locally (UTC)', clock.known_at_time]);
      if (data.meta?.reviewTime) attrs.push(['Role review completed (UTC)', data.meta.reviewTime]);
      if (clock.source_hash) attrs.push(['Source SHA-256', clock.source_hash]);
      if (attrs.length) nodes.push(detailList(attrs));
    }
    const link = externalLink(
      'https://www.ercot.com/mp/data-products/data-product-details?id=NP3-966-ER',
      'ERCOT disclosure product NP3-966-ER',
    );
    nodes.push(link);
    dialog('Method & sources', ...nodes);
  }
  function render() {
    $('day-picker').value = data.dates[state.d];
    const stamp = data.meta?.dateClocks?.[state.d]?.publication_time;
    if (stamp) {
      const released = new Date(stamp.replace(' ', 'T') + 'Z');
      $('freshness').textContent =
        '60-day disclosure · Published ' +
        new Intl.DateTimeFormat('en-US', { timeZone: 'America/Chicago', dateStyle: 'medium' }).format(
          released,
        ) +
        ' · Central time';
    }
    $('day-prev').disabled = state.d === 0;
    $('day-next').disabled = state.d === data.dates.length - 1;
    renderDam60Kpis();
    locationList();
    focus();
    drawChart();
    history();
    typeTable();
    books();
  }

  let damRefreshInFlight = false;
  let damRefreshTimer = 0;

  /**
   * Reload `/participant-data.js` from the local desk without refreshing the page.
   * Uses a same-origin `<script>` tag to stay strictly CSP-compliant, rebuilds derived cells
   * immutably, preserves user selection when possible, and advances to the newest date if
   * the user was already viewing the latest day.
   */
  function reloadParticipantData() {
    const btn = $('dam60-refresh');
    if (damRefreshInFlight || !window.ERCOT_DESK || window.ERCOT_PUBLIC_SITE) return;
    damRefreshInFlight = true;
    const wasLatest = state.d === data.dates.length - 1;
    const prevDateIso = data.dates[state.d];
    const prevPointCode = data.points[state.p]?.code || 'HB_NORTH';
    if (btn) {
      window.clearTimeout(damRefreshTimer);
      btn.disabled = true;
      btn.textContent = 'Refreshing…';
    }
    const script = document.createElement('script');
    script.src = '/participant-data.js?t=' + Date.now();
    const finish = (ok) => {
      script.remove();
      damRefreshInFlight = false;
      if (btn) {
        btn.disabled = false;
        btn.textContent = ok ? 'Updated' : 'Retry';
        damRefreshTimer = window.setTimeout(() => {
          if (!damRefreshInFlight) btn.textContent = 'Refresh';
        }, 1800);
      }
    };
    script.onload = () => {
      const next = window.DATA;
      if (!next || !next.dates?.length || !next.points?.length || !next.days?.length) {
        finish(false);
        return;
      }
      data = next;
      derived = buildDerivedDataset(data);
      fType = derived.fType;
      aType = derived.aType;
      unresolved = derived.unresolved;
      cells = derived.cells;
      const matchedDay = wasLatest ? data.dates.length - 1 : data.dates.indexOf(prevDateIso);
      state.d = matchedDay >= 0 ? matchedDay : data.dates.length - 1;
      const matchedPt = data.points.findIndex((x) => x.code === prevPointCode);
      state.p = matchedPt >= 0 ? matchedPt : 0;
      $('period').textContent = displayDay(0) + ' – ' + displayDay(data.dates.length - 1);
      $('day-picker').min = data.dates[0];
      $('day-picker').max = data.dates.at(-1);
      render();
      finish(true);
    };
    script.onerror = () => finish(false);
    document.head.append(script);
  }
  function chooseDay(index) {
    if (!Number.isInteger(index) || index < 0 || index >= data.dates.length) return;
    state.d = index;
    state.limit = 12;
    render();
  }
  function chooseLocation(index) {
    state.p = index;
    state.limit = 12;
    state.bookType = 'all';
    state.bookSide = 'all';
    state.query = '';
    document.querySelector('.overview').classList.remove('open');
    $('overview-toggle').setAttribute('aria-expanded', 'false');
    render();
  }
  $('period').textContent = displayDay(0) + ' – ' + displayDay(data.dates.length - 1);
  $('day-picker').min = data.dates[0];
  $('day-picker').max = data.dates.at(-1);
  $('day-picker').addEventListener('change', (e) => {
    const idx = data.dates.indexOf(e.target.value);
    if (idx >= 0) chooseDay(idx);
    else e.target.value = data.dates[state.d];
  });
  $('day-prev').addEventListener('click', () => chooseDay(state.d - 1));
  $('day-next').addEventListener('click', () => chooseDay(state.d + 1));
  $('only-opposite').addEventListener('change', (e) => {
    state.only = e.target.checked;
    locationList();
  });
  $('overview-toggle').addEventListener('click', (e) => {
    const open = document.querySelector('.overview').classList.toggle('open');
    e.currentTarget.setAttribute('aria-expanded', String(open));
    locationList();
  });
  document.querySelectorAll('[data-window]').forEach((b) =>
    b.addEventListener('click', () => {
      state.span = Number(b.dataset.window);
      drawChart();
    }),
  );
  $('opposite-days').addEventListener('change', (e) => {
    if (e.target.value !== '') chooseDay(Number(e.target.value));
  });
  $('book-type').append(option('all', 'All types'), ...data.types.map((t, i) => option(i, t)));
  $('book-type').addEventListener('change', (e) => {
    state.bookType = e.target.value;
    state.limit = 12;
    books();
  });
  $('book-side').addEventListener('change', (e) => {
    state.bookSide = e.target.value;
    state.limit = 12;
    books();
  });
  $('book-search').addEventListener('input', (e) => {
    state.query = e.target.value;
    state.limit = 12;
    books();
  });
  $('more-books').addEventListener('click', () => {
    state.limit += 40;
    books();
  });
  $('book-download').addEventListener('click', download);
  $('method-open').addEventListener('click', methodDialog);
  $('matrix-open').addEventListener('click', matrixDialog);
  $('info-close').addEventListener('click', () => $('info').close());
  $('info').addEventListener('click', (e) => {
    if (e.target === e.currentTarget) {
      const r = e.currentTarget.getBoundingClientRect();
      if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom)
        e.currentTarget.close();
    }
  });
  $('workgrid').hidden = false;
  drawChartRef = drawChart;
  const damRefreshBtn = $('dam60-refresh');
  if (damRefreshBtn && window.ERCOT_DESK && !window.ERCOT_PUBLIC_SITE) {
    damRefreshBtn.hidden = false;
    damRefreshBtn.addEventListener('click', reloadParticipantData);
  }
  window.addEventListener('ercot:positioning-tab-shown', () => {
    if (subTabState.active === 'dam60') requestAnimationFrame(drawChart);
  });
  render();
  if (window.ResizeObserver) {
    let frame;
    new ResizeObserver(() => {
      const damPane = $('pos-pane-dam60');
      if (damPane && damPane.hidden) return;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(drawChart);
    }).observe($('chart'));
  }
})();
