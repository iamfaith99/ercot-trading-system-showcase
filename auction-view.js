// ERCOT hourly auction view (public DA & RT settlement point prices and volumes).
(() => {
  'use strict';
  const el = (id) => document.getElementById(id);
  const FUEL_CATEGORIES = [
    { key: 'gas', label: 'Gas' },
    { key: 'wind', label: 'Wind' },
    { key: 'solar', label: 'Solar' },
    { key: 'battery', label: 'Battery' },
    { key: 'nuclear', label: 'Nuclear' },
    { key: 'coal', label: 'Coal' },
  ];
  const FUEL_LABEL_BY_KEY = Object.fromEntries(FUEL_CATEGORIES.map((f) => [f.key, f.label]));
  const KIND_RANK = { hub: 0, load_zone: 1, resource_node: 2 };
  // Verified against ERCOT 60-day disclosure (NP3-966-ER) so canonical nodes carry accurate fuel metadata immediately.
  const CANONICAL_NODE_META = {
    CAPRIDGE_ALL: { fuel: 'wind', fuel_label: 'Wind', category: 'wind', ercot_resource_type: 'WIND', asset_type: 'Wind Resource Node' },
    CANYONWD_ALL: { fuel: 'wind', fuel_label: 'Wind', category: 'wind', ercot_resource_type: 'WIND', asset_type: 'Wind Resource Node' },
    STP_STP_G2:   { fuel: 'nuclear', fuel_label: 'Nuclear', category: 'nuclear', ercot_resource_type: 'NUC', asset_type: 'Nuclear Baseload RN' },
    HHGT_KENDAL:  { fuel: 'wind', fuel_label: 'Wind', category: 'wind', ercot_resource_type: 'WIND', asset_type: 'Wind Resource Node' },
    PANDA_T1_CT1: { fuel: 'gas', fuel_label: 'Gas', category: 'gas', ercot_resource_type: 'CCGT90', asset_type: 'Gas Combined-Cycle RN' },
    MAND_SLR_RN:  { fuel: 'solar', fuel_label: 'Solar', category: 'solar', ercot_resource_type: 'PVGR', asset_type: 'Solar Resource Node' },
    AMO_AMOCO_G1: { fuel: 'gas', fuel_label: 'Gas', category: 'gas', ercot_resource_type: 'CCGT90', asset_type: 'Gas Cogen CCGT RN' },
    CVC_CVC_G2:   { fuel: 'gas', fuel_label: 'Gas', category: 'gas', ercot_resource_type: 'CCGT90', asset_type: 'Gas Cogen CCGT RN' },
    PALACIOS_RN:  { fuel: 'battery', fuel_label: 'Battery', category: 'battery', ercot_resource_type: 'ESR', asset_type: 'Battery ESR Node' },
  };
  const points = (window.DATA?.points || []).map((p) => {
    const base = { ...p };
    if (base.kind === 'resource_node' && CANONICAL_NODE_META[base.code]) {
      Object.assign(base, CANONICAL_NODE_META[base.code]);
    }
    return base;
  });
  const extraNodes = {
    metaLoaded: false,
    metaPromise: null,
    availableDays: null,
    byDay: {},
    pending: new Map(),
  };
  // Resolve whether static public-site or private-desk extra-location assets are configured.
  const hasStaticExtraMeta = () => Boolean(window.ERCOT_AUCTION_EXTRA_META);
  const hasStaticExtraNodes = () => Boolean(window.ERCOT_PUBLIC_SITE && window.ERCOT_EXTRA_BASE);
  const supportsExtraMeta = () => hasStaticExtraMeta() || Boolean(window.ERCOT_DESK);
  const supportsExtraNodes = () => hasStaticExtraNodes() || Boolean(window.ERCOT_DESK);
  const products = [
    ['NP4-190-CD', 'Prices'],
    ['NP4-192-CD', 'Energy bought'],
    ['NP4-193-CD', 'Energy sold'],
  ];
  const date = el('auction-date'),
    point = el('auction-point'),
    hour = el('auction-hour');
  const clock = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Chicago',
    dateStyle: 'medium',
    timeStyle: 'medium',
  });
  const chicagoDay = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Chicago',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  const price = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 6 });
  const volume = new Intl.NumberFormat('en-US', { maximumFractionDigits: 6 });
  let data,
    live,
    history = {},
    historyRequested = false,
    historyLoaded = Boolean(window.ERCOT_SNAPSHOT),
    historyPromise = null,
    liveLoaded = Boolean(window.ERCOT_SNAPSHOT),
    followLatest = true,
    loading = false,
    loadPromise = null,
    refreshingAuction = false,
    refreshBtnTimer = 0,
    pendingTarget = null,
    suppressNextHashParse = false;
  function ensureHistory() {
    if (window.ERCOT_SNAPSHOT) return Promise.resolve();
    if (historyPromise) return historyPromise;
    historyRequested = true;
    historyPromise = new Promise((resolve) => {
      const archive = document.createElement('script');
      archive.src = (window.ERCOT_DESK ? '/' : '') + 'hourly-history.js';
      archive.onload = () => {
        archive.remove();
        historyLoaded = true;
        history = window.ERCOT_AUCTION_HISTORY || {};
        combine();
        resolve();
      };
      archive.onerror = () => {
        archive.remove();
        historyLoaded = true;
        render();
        resolve();
      };
      document.head.append(archive);
    });
    return historyPromise;
  }
  // Discover optional top-level view tabs declared via `data-extra-view` so additional
  // private workspace views integrate cleanly without coupling this shared router.
  function extraViewButtons() {
    return Array.from(document.querySelectorAll('.view-nav button[data-extra-view]'));
  }
  function show(view) {
    const auction = view === 'auction';
    const positioning = view === 'positioning';
    const model = view === 'model';
    const extras = extraViewButtons();
    const activeExtra = extras.find((btn) => btn.dataset.extraView === view) || null;
    const pub = Boolean(window.ERCOT_PUBLIC_SITE);
    const title = activeExtra
      ? (activeExtra.dataset.viewTitle || activeExtra.textContent.trim())
      : model
        ? 'ERCOT Trading System'
        : positioning
          ? 'Participant positioning'
          : 'Hourly auction';
    document.title = pub
      ? (model ? 'ERCOT Trading System' : title + ' · ERCOT Trading System')
      : (model ? 'ERCOT Trading System · Private Desk' : title + ' · ERCOT Trading System (Private)');
    el('auction-view').hidden = !auction;
    el('workspace').hidden = !positioning;
    const modelView = el('model-view');
    if (modelView) modelView.hidden = !model;
    document.querySelectorAll('[data-extra-view-panel]').forEach((panel) => {
      panel.hidden = panel.dataset.extraViewPanel !== view;
    });
    el('method-open').hidden = !positioning;
    el('source-open').hidden = !auction;
    const modelMethod = el('model-method-open');
    if (modelMethod) modelMethod.hidden = !model;
    document.querySelectorAll('[data-extra-method]').forEach((btn) => {
      btn.hidden = btn.dataset.extraMethod !== view;
    });
    for (const [id, active] of [
      ['auction-tab', auction],
      ['position-tab', positioning],
      ['model-tab', model],
    ]) {
      const btn = el(id);
      if (!btn) continue;
      if (active) btn.setAttribute('aria-current', 'page');
      else btn.removeAttribute('aria-current');
    }
    extras.forEach((btn) => {
      if (btn === activeExtra) btn.setAttribute('aria-current', 'page');
      else btn.removeAttribute('aria-current');
    });
    if (model) window.dispatchEvent(new CustomEvent('ercot:model-tab-shown'));
    if (positioning) window.dispatchEvent(new CustomEvent('ercot:positioning-tab-shown'));
    if (activeExtra) {
      window.dispatchEvent(new CustomEvent('ercot:extra-view-shown', { detail: { view } }));
    }
    if (auction) {
      ensureHistory();
      if (supportsExtraMeta() && !extraNodes.metaLoaded) loadExtraMeta();
      if (chartState) {
        window.requestAnimationFrame(drawProfile);
        const rtDay = pendingTarget?.day || date.value;
        if (rtDay && (!window.ERCOT_SNAPSHOT || window.ERCOT_RT_BASE)) fetchRT(rtDay, true);
        if (rtDay && supportsExtraNodes()) fetchExtraNodes(rtDay);
      }
    }
  }
  function normalizeAuctionHour(h, hb) {
    if (hb != null && hb !== '') {
      const n = Number(hb);
      if (Number.isFinite(n) && n >= 0 && n <= 23) return String(Math.floor(n) + 1).padStart(2, '0');
    }
    if (h == null || h === '') return null;
    if (typeof h === 'number' && Number.isFinite(h)) {
      if (h >= 0 && h <= 23) return String(Math.floor(h) + 1).padStart(2, '0');
      if (h === 24) return '24';
      return null;
    }
    const raw = String(h).trim().toUpperCase().replace(/^HE\s*/, '');
    if (!raw) return null;
    if (raw === '0') return '01';
    const m = raw.match(/^(\d{1,2})(R?)$/);
    if (!m) return null;
    const num = parseInt(m[1], 10);
    if (num === 0) return '01';
    if (num >= 1 && num <= 24) return String(num).padStart(2, '0') + (m[2] || '');
    return null;
  }
  async function applyAuctionTarget({
    day = '',
    point: pt = '',
    hour: hr = null,
    hb = null,
    series = 'compare',
    fromHash = false,
  } = {}) {
    const cleanDay = /^\d{4}-\d{2}-\d{2}$/.test(String(day || '')) ? String(day) : '';
    const cleanPoint = String(pt || '').trim();
    const cleanHour = normalizeAuctionHour(hr, hb);
    const cleanSeries =
      series === 'price' || series === 'volume' || series === 'compare'
        ? series === 'compare' && !pairedView
          ? 'price'
          : series
        : pairedView
          ? 'compare'
          : 'price';

    pendingTarget = {
      day: cleanDay,
      point: cleanPoint,
      hour: cleanHour,
      series: cleanSeries,
    };
    rt.follow = false;
    followLatest = false;
    viewSeries = cleanSeries;
    group = 'all';
    fuelFilter = 'all';
    sortKey = -1;

    if (!fromHash && location.hash !== '#auction') {
      suppressNextHashParse = true;
      location.hash = 'auction';
    }
    show('auction');
    const viewEl = el('auction-view');
    if (viewEl) {
      const top = Math.max(0, viewEl.getBoundingClientRect().top + window.scrollY - 76);
      window.scrollTo({ top, behavior: 'smooth' });
    }

    const tasks = [];
    if (supportsExtraMeta()) tasks.push(loadExtraMeta());
    tasks.push(ensureHistory());
    if (cleanDay && supportsExtraNodes()) tasks.push(fetchExtraNodes(cleanDay));
    if (cleanDay && pairedView) tasks.push(fetchRT(cleanDay, true));

    render();
    await Promise.allSettled(tasks);
    render();
    if (chartState) window.requestAnimationFrame(drawProfile);
  }
  window.ERCOT_OPEN_AUCTION = async ({ day = '', point: pt = '', hour: hr = null, hb = null, series = 'compare' } = {}) =>
    applyAuctionTarget({ day, point: pt, hour: hr, hb, series, fromHash: false });
  function navigate() {
    if (suppressNextHashParse) {
      suppressNextHashParse = false;
      show('auction');
      return;
    }
    const raw = location.hash || '';
    const extraMatch = extraViewButtons().find((btn) => raw === `#${btn.dataset.extraView}`);
    if (extraMatch) show(extraMatch.dataset.extraView);
    else if (raw === '#positioning') show('positioning');
    else if (raw === '#model') show('model');
    else if (raw === '#auction' || raw.startsWith('#auction?')) {
      if (raw.startsWith('#auction?')) {
        const qs = new URLSearchParams(raw.slice('#auction?'.length));
        applyAuctionTarget({
          day: qs.get('day') || '',
          point: qs.get('point') || '',
          hour: qs.get('hour'),
          hb: qs.get('hb'),
          series: qs.get('series') || (pairedView ? 'compare' : 'price'),
          fromHash: true,
        });
      } else {
        show('auction');
      }
    } else show('model');
  }
  el('auction-tab').onclick = () => {
    location.hash = 'auction';
    navigate();
  };
  el('position-tab').onclick = () => {
    location.hash = 'positioning';
    navigate();
  };
  const modelTab = el('model-tab');
  if (modelTab) {
    modelTab.onclick = () => {
      location.hash = 'model';
      navigate();
    };
  }
  extraViewButtons().forEach((btn) => {
    btn.addEventListener('click', () => {
      location.hash = btn.dataset.extraView;
      navigate();
    });
  });
  window.addEventListener('hashchange', navigate);
  function sortPointsByKind() {
    const indexed = points.map((p, i) => [p, i]);
    indexed.sort((a, b) => (KIND_RANK[a[0].kind] ?? 9) - (KIND_RANK[b[0].kind] ?? 9) || a[1] - b[1]);
    points.splice(0, points.length, ...indexed.map((x) => x[0]));
  }
  function rebuildPointSelect() {
    const prev = point.value;
    const byName = (a, b) => a.name.localeCompare(b.name);
    const hubs = points.filter((p) => p.kind === 'hub');
    const zones = points.filter((p) => p.kind === 'load_zone');
    const nodes = points.filter((p) => p.kind === 'resource_node');
    const gasNodes = nodes.filter((p) => p.fuel === 'gas').sort(byName);
    const windNodes = nodes.filter((p) => p.fuel === 'wind').sort(byName);
    const solarNodes = nodes.filter((p) => p.fuel === 'solar').sort(byName);
    const batteryNodes = nodes.filter((p) => p.fuel === 'battery').sort(byName);
    const nuclearNodes = nodes.filter((p) => p.fuel === 'nuclear').sort(byName);
    const coalNodes = nodes.filter((p) => p.fuel === 'coal').sort(byName);
    const nuclearCoalNodes = [...nuclearNodes, ...coalNodes].sort(byName);
    const knownFuels = new Set(FUEL_CATEGORIES.map((f) => f.key));
    const otherNodes = nodes.filter((p) => !knownFuels.has(p.fuel)).sort(byName);
    const frag = document.createDocumentFragment();
    frag.append(new Option(`All ${points.length} locations`, ''));
    const addGroup = (label, list) => {
      if (!list.length) return;
      const og = document.createElement('optgroup');
      og.label = `${label} (${list.length})`;
      for (const p of list) og.append(new Option(p.name, p.code));
      frag.append(og);
    };
    addGroup('Trading Hubs', hubs);
    addGroup('Load Zones', zones);
    addGroup('Gas Nodes', gasNodes);
    addGroup('Wind Nodes', windNodes);
    addGroup('Solar Nodes', solarNodes);
    addGroup('Battery / Storage Nodes', batteryNodes);
    addGroup(
      nuclearNodes.length && coalNodes.length
        ? 'Nuclear & Coal Nodes'
        : coalNodes.length
          ? 'Coal Nodes'
          : 'Nuclear Nodes',
      nuclearCoalNodes,
    );
    addGroup('Other Resource Nodes', otherNodes);
    point.replaceChildren(frag);
    if (prev && points.some((p) => p.code === prev)) point.value = prev;
  }
  function updateGroupLabels() {
    const counts = {
      all: points.length,
      hub: points.filter((p) => p.kind === 'hub').length,
      load_zone: points.filter((p) => p.kind === 'load_zone').length,
      resource_node: points.filter((p) => p.kind === 'resource_node').length,
    };
    const labels = {
      all: 'All',
      hub: 'Hubs',
      load_zone: 'Load zones',
      resource_node: 'Nodes',
    };
    document.querySelectorAll('#groups [data-group]').forEach((b) => {
      const g = b.dataset.group;
      if (g in labels) b.textContent = `${labels[g]} (${counts[g]})`;
    });
  }
  function ensureFuelBar() {
    let bar = el('auction-fuel-bar');
    if (bar) return bar;
    const head = document.querySelector('#auction-view .auction-panel .ledger-head');
    if (!head) return null;
    bar = document.createElement('div');
    bar.id = 'auction-fuel-bar';
    bar.className = 'auction-fuel-bar';
    bar.setAttribute('role', 'group');
    bar.setAttribute('aria-label', 'Resource node fuel category');
    head.after(bar);
    return bar;
  }
  function renderFuelBar() {
    const bar = ensureFuelBar();
    if (!bar) return;
    const detail = !!point.value;
    const allNodes = points.filter((p) => p.kind === 'resource_node');
    const showBar = !detail && (group === 'resource_node' || group === 'all') && allNodes.some((p) => p.fuel);
    bar.hidden = !showBar;
    if (!showBar) return;
    const frag = document.createDocumentFragment();
    frag.append(html('span', 'Node fuel', 'auction-fuel-label'));
    const allBtn = html('button', `All nodes (${allNodes.length})`, 'auction-fuel-pill');
    allBtn.type = 'button';
    allBtn.dataset.fuel = 'all';
    allBtn.setAttribute('aria-pressed', String(group === 'resource_node' && fuelFilter === 'all'));
    allBtn.onclick = () => {
      pendingTarget = null;
      group = 'resource_node';
      fuelFilter = 'all';
      render();
    };
    frag.append(allBtn);
    for (const { key, label } of FUEL_CATEGORIES) {
      const n = allNodes.filter((p) => p.fuel === key).length;
      if (!n) continue;
      const btn = html('button', `${label} (${n})`, `auction-fuel-pill fuel-${key}`);
      btn.type = 'button';
      btn.dataset.fuel = key;
      btn.setAttribute('aria-pressed', String(group === 'resource_node' && fuelFilter === key));
      btn.onclick = () => {
        pendingTarget = null;
        group = 'resource_node';
        fuelFilter = key;
        render();
      };
      frag.append(btn);
    }
    bar.replaceChildren(frag);
  }
  sortPointsByKind();
  rebuildPointSelect();
  updateGroupLabels();
  /** Normalize a settlement-point metadata record without mutating the source payload. */
  function normalizeMetaPoint(p) {
    if (!p || !p.code) return null;
    const kind = p.kind || p.group || undefined;
    const fuel = p.fuel !== undefined ? p.fuel : p.fuel_key !== undefined ? p.fuel_key : undefined;
    return {
      ...p,
      ...(kind ? { kind } : {}),
      ...(fuel !== undefined ? { fuel } : {}),
    };
  }
  /** Merge canonical and additional ERCOT location metadata into the active point registry. */
  function applyExtraMeta(meta) {
    if (!meta || typeof meta !== 'object') return false;
    if (Array.isArray(meta.extra_days)) {
      extraNodes.availableDays = new Set(meta.extra_days.map(String));
    }
    const byCode = new Map(points.map((p) => [p.code, p]));
    let changed = false;
    for (const raw of meta.canonical_points || []) {
      const c = normalizeMetaPoint(raw);
      const existing = c ? byCode.get(c.code) : null;
      if (existing) {
        Object.assign(existing, {
          kind: c.kind || existing.kind,
          region: c.region ?? existing.region,
          asset_type: c.asset_type ?? existing.asset_type,
          fuel: c.fuel ?? existing.fuel,
          fuel_label: c.fuel_label ?? existing.fuel_label,
          category: c.category ?? existing.category,
          ercot_resource_type: c.ercot_resource_type ?? existing.ercot_resource_type,
        });
        changed = true;
      }
    }
    const extraList =
      Array.isArray(meta.points) && meta.points.length
        ? meta.points
        : Array.isArray(meta.all_points)
          ? meta.all_points
          : [];
    for (const raw of extraList) {
      const p = normalizeMetaPoint(raw);
      if (!p) continue;
      const existing = byCode.get(p.code);
      if (existing) {
        Object.assign(existing, p);
      } else {
        points.push(p);
        byCode.set(p.code, p);
      }
      changed = true;
    }
    if (changed) {
      sortPointsByKind();
      rebuildPointSelect();
      updateGroupLabels();
    }
    return changed;
  }
  /** Load 70-location fuel metadata directly from static `window.ERCOT_AUCTION_EXTRA_META` (Public Site) or `/api/auction/extra-meta` (Private Desk). */
  function loadExtraMeta() {
    if (hasStaticExtraMeta()) {
      if (!extraNodes.metaLoaded) {
        applyExtraMeta(window.ERCOT_AUCTION_EXTRA_META);
        extraNodes.metaLoaded = true;
        if (data) render();
      }
      return Promise.resolve();
    }
    if (!window.ERCOT_DESK) return Promise.resolve();
    if (extraNodes.metaPromise) return extraNodes.metaPromise;
    extraNodes.metaPromise = (async () => {
      try {
        const res = await fetch('/api/auction/extra-meta', { cache: 'no-store' });
        if (!res.ok) return;
        const meta = await res.json();
        applyExtraMeta(meta);
      } catch {
        // Keep canonical 19 locations if extra metadata is temporarily unavailable.
      } finally {
        extraNodes.metaLoaded = true;
        render();
      }
    })();
    return extraNodes.metaPromise;
  }
  /** Load DA prices and volumes for additional settlement points from static JSON (Public Site) or `/api/auction/extra-nodes` (Private Desk). */
  function fetchExtraNodes(d, force = false) {
    if (!supportsExtraNodes() || !d) return Promise.resolve();
    if (!force && extraNodes.byDay[d]) return Promise.resolve();
    if (hasStaticExtraNodes() && extraNodes.availableDays && !extraNodes.availableDays.has(d)) {
      extraNodes.byDay[d] = {};
      return Promise.resolve();
    }
    if (!force && extraNodes.pending.has(d)) return extraNodes.pending.get(d);
    const url = hasStaticExtraNodes()
      ? window.ERCOT_EXTRA_BASE + encodeURIComponent(d) + '.json' + (force ? '?t=' + Date.now() : '')
      : '/api/auction/extra-nodes?day=' + encodeURIComponent(d) + (force ? '&refresh=1' : '');
    const req = (async () => {
      try {
        const res = await fetch(url, { cache: 'no-store' });
        if (res.status === 404 && hasStaticExtraNodes()) {
          // Older archive dates outside the static export window fall back gracefully to canonical locations.
          extraNodes.byDay[d] = {};
          return;
        }
        if (!res.ok) return;
        const packet = await res.json();
        for (const [od, prods] of Object.entries(packet.days || {})) {
          extraNodes.byDay[od] = prods;
        }
        if (!extraNodes.byDay[d]) extraNodes.byDay[d] = {};
        combine();
      } catch {
        // Non-fatal: canonical 19 locations continue displaying cleanly.
      } finally {
        if (extraNodes.pending.get(d) === req) extraNodes.pending.delete(d);
      }
    })();
    extraNodes.pending.set(d, req);
    return req;
  }
  // Format ERCOT Hour-Ending slot ("01".."24", or DST fall-back "02R") into clock range + HE badge.
  function parseSlot(h) {
    const s = String(h || '');
    const he = parseInt(s.slice(0, 2), 10);
    return { he, hb: he - 1, repeated: s.endsWith('R') };
  }
  function fmtClockBound(h24) {
    const mod = ((h24 % 24) + 24) % 24;
    return { num: String(mod % 12 || 12), mer: mod < 12 ? 'AM' : 'PM' };
  }
  function hourLabel(h) {
    const { he, hb, repeated } = parseSlot(h);
    if (!Number.isFinite(he) || he < 1 || he > 24) return String(h || '—');
    const s = fmtClockBound(hb);
    const e = fmtClockBound(hb + 1);
    const range = s.mer === e.mer ? `${s.num}–${e.num} ${e.mer}` : `${s.num} ${s.mer}–${e.num} ${e.mer}`;
    return `${range} (HE ${String(he).padStart(2, '0')}${repeated ? 'R' : ''})`;
  }
  function hourTick(h) {
    const { he, hb, repeated } = parseSlot(h);
    if (!Number.isFinite(he) || he < 1 || he > 24) return String(h || '');
    const mod = ((hb % 24) + 24) % 24;
    return `${mod % 12 || 12}${mod < 12 ? 'a' : 'p'}${repeated ? '*' : ''}`;
  }
  // Resolve the Chicago afternoon on each calendar date, including across DST weekends.
  function marketSchedule(now) {
    const day = chicagoDay.format(now);
    const noon = new Date(day + 'T12:00:00Z');
    const shift = (d) => new Date(noon.getTime() + d * 86400000).toISOString().slice(0, 10);
    const atRelease = (d) => {
      const utc = Date.parse(d + 'T13:30:00Z');
      const part = new Intl.DateTimeFormat('en-US', {
        timeZone: 'America/Chicago',
        timeZoneName: 'shortOffset',
      })
        .formatToParts(new Date(utc))
        .find((p) => p.type === 'timeZoneName');
      return utc - Number(part.value.replace('GMT', '')) * 3600000;
    };
    const after = now.getTime() >= atRelease(day);
    return {
      due: atRelease(after ? day : shift(-1)),
      next: atRelease(after ? shift(1) : day),
      target: after ? shift(1) : day,
    };
  }
  // A native ZIP edition supersedes the warehouse extract for the same product and day.
  // Merge all 51 additional settlement points whenever static or live extra feeds are enabled (70 locations total).
  function combine() {
    const merged = {};
    const allDays = new Set([...Object.keys(history || {}), ...Object.keys(live?.days || {})]);
    for (const d of allDays) {
      const baseFiles = { ...(history[d] || {}), ...(live?.days?.[d] || {}) };
      const extraFiles = supportsExtraNodes() ? (extraNodes.byDay[d] || null) : null;
      if (!extraFiles) {
        merged[d] = baseFiles;
        continue;
      }
      const dayMerged = {};
      for (const [prod, rec] of Object.entries(baseFiles)) {
        const ep = extraFiles[prod]?.points;
        if (ep && rec?.points) {
          dayMerged[prod] = { ...rec, points: { ...rec.points, ...ep } };
        } else {
          dayMerged[prod] = rec;
        }
      }
      merged[d] = dayMerged;
    }
    if (Object.keys(merged).length) data = { ...live, days: merged, errors: live?.errors || {} };
    render();
  }
  const light = '#f6c876',
    muted = '#b6ada6',
    violet = '#beb2ff';
  const datestr = new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  });
  const dayText = (d) => datestr.format(new Date(d + 'T12:00Z'));
  const dayBefore = (d) => new Date(Date.parse(d + 'T12:00Z') - 86400000).toISOString().slice(0, 10);
  const currency = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
  const signed = new Intl.NumberFormat('en-US', {
    signDisplay: 'exceptZero',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  const integer = new Intl.NumberFormat('en-US', { maximumFractionDigits: 1 });
  const klass = { hub: 'hub', load_zone: 'zone', resource_node: 'node' };
  const pairedView = Boolean(window.ERCOT_DESK || window.ERCOT_RT_DAYS || window.ERCOT_RT_BASE);
  function getRtColor() {
    const profileEl = document.querySelector('#auction-view .profile');
    const panelVal = profileEl ? getComputedStyle(profileEl).getPropertyValue('--rt-color').trim() : '';
    const rootVal = getComputedStyle(document.documentElement).getPropertyValue('--rt-color').trim();
    return panelVal || rootVal || '#5ad2ff';
  }
  const quoted = new Intl.NumberFormat('en-US', {
    style: 'currency', currency: 'USD', minimumFractionDigits: 2, maximumFractionDigits: 6,
  });
  const rt = { day: '', packet: null, request: null, promise: null, failed: false, follow: true };
  const rtAt = (code, h) => rt.packet?.points?.[code]?.[h];
  const spread = (da, real) =>
    Number.isFinite(da) && Number.isFinite(real) ? Math.round((real - da) * 1e8) / 1e8 : null;
  const deltaClass = (d) => d > 0 ? 'positive' : d < 0 ? 'negative' : '';
  const precise = new Intl.NumberFormat('en-US', {
    signDisplay: 'exceptZero', minimumFractionDigits: 2, maximumFractionDigits: 6,
  });
  const shortClock = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Chicago', hour: 'numeric', minute: '2-digit', second: '2-digit',
  });
  function medianOf(a) {
    const v = a.filter(Number.isFinite).sort((a,b) => a-b);
    return { n: v.length, value: v.length ? (v[Math.floor((v.length-1)/2)] + v[Math.floor(v.length/2)]) / 2 : null };
  }
  // Only complete rows supply the hourly settlement column. The intrahour
  // display is a separate calculation from the reported 15-minute readings.
  function rtReading(q) {
    const missing = {value:null, count:0, partial:false};
    if (!q || q.conflict) return missing;
    const prices = Array.isArray(q.quarters) && q.quarters.length === 4 ? q.quarters.filter(Number.isFinite) : [];
    if (Number.isFinite(q.price)) {
      if (q.quarters && prices.length !== 4) return missing;
      return {value:q.price, count:4, partial:false};
    }
    if (!prices.length || prices.length === 4) return missing;
    return {value:prices.reduce((a,b) => a+b,0)/prices.length, count:prices.length, partial:true};
  }
  function matched(day, h, selected) {
    const pairs = selected.map(p => {
      const item = rtAt(p.code,h);
      return {da:at(day,0,p.code,h), rt:rtReading(item), item};
    });
    const both = pairs.filter(p => Number.isFinite(p.da) && Number.isFinite(p.rt.value));
    const base = both.length ? both : pairs;
    const da = medianOf(base.map(p => p.da));
    const real = medianOf(both.map(p => p.rt.value));
    real.quarters = [0,1,2,3].map(i => medianOf(both.map(p => p.item?.quarters?.[i])));
    real.partial = both.some(p => p.rt.partial);
    real.minCount = both.length ? Math.min(...both.map(p => p.rt.count)) : 0;
    real.maxCount = both.length ? Math.max(...both.map(p => p.rt.count)) : 0;
    real.coverage = (real.minCount === real.maxCount ? String(real.minCount) : real.minCount+'–'+real.maxCount) + '/4';
    return [da, real];
  }
  function showIntervals(h, real) {
    const strip = el('rt-intervals');
    if (!strip) return;
    strip.replaceChildren();
    strip.hidden = !real;
    if (!real) return;
    const {hb, repeated} = parseSlot(h);
    const clockHour = fmtClockBound(hb);
    const label = html('div',null,'rt-interval-title');
    label.append(html('span', '15-minute RT'), html('strong',
      real.n ? (real.partial ? real.coverage + ' received' : 'Complete') : 'Pending'));
    strip.append(label);
    real.quarters.forEach(({n,value},i) => {
      const time = clockHour.num + ':' + ['00','15','30','45'][i] + ' ' + clockHour.mer + (repeated ? '*' : '');
      const cell = html('div',null,'rt-interval');
      cell.append(html('span', time), html('strong', n ? currency.format(value) : '—'));
      cell.title = n ? time + ' CT · ' + n + (n===1 ? ' location' : ' locations') + ' · ' + quoted.format(value) + '/MWh' : 'No verified price';
      cell.dataset.interval = String(i);
      cell.dataset.locations = String(n);
      if (!n) cell.classList.add('rt-pending');
      strip.append(cell);
    });
  }
  function rtMissing(q, h) {
    if (q?.conflict) return 'Conflict';
    if (q) return q.quarters.filter(Number.isFinite).length + '/4 intervals';
    if (rt.failed && !rt.packet) return 'Offline';
    if (!rt.packet) return 'Loading';
    const now = window.ERCOT_SNAPSHOT && rt.packet?.checked ? new Date(rt.packet.checked) : new Date(), today = chicagoDay.format(now);
    const current = +new Intl.DateTimeFormat('en-US',{hour:'2-digit',hourCycle:'h23',timeZone:'America/Chicago'}).format(now);
    return date.value > today || (date.value === today && Number(h.slice(0,2)) > current) ? 'Pending' : 'No data';
  }
  function lastRT(slots, selected) {
    return slots.filter(h => selected.some(p => rtReading(rtAt(p.code,h)).count)).at(-1);
  }
  function fetchRT(d, force = false, bypassServerCache = false) {
    if (!pairedView || !d) return Promise.resolve();
    if (rt.day === d && rt.request && !bypassServerCache) return rt.promise || Promise.resolve();
    if (rt.day === d && !force && !bypassServerCache) return Promise.resolve();
    rt.request?.abort();
    if (d !== rt.day) rt.packet = null;
    rt.day = d;
    rt.failed = false;
    const request = new AbortController();
    rt.request = request;
    const refreshBtn = el('refresh-rt');
    if (refreshBtn && !refreshingAuction) refreshBtn.disabled = true;
    const timer = setTimeout(() => request.abort(), 22000);
    const run = (async () => {
      try {
        let packet;
        if (window.ERCOT_RT_DAYS) {
          packet = await Promise.resolve(window.ERCOT_RT_DAYS[d] || { day: d, points: {} });
        } else if (window.ERCOT_RT_BASE) {
          const res = await fetch(window.ERCOT_RT_BASE + encodeURIComponent(d) + '.json?t=' + Date.now(), {cache:'no-store',signal:request.signal});
          if (res.status === 404) {
            if (rt.packet?.day === d && Object.keys(rt.packet.points).length) throw new Error('Missing previously loaded prices');
            packet = { day: d, points: {} };
          } else {
            if (!res.ok) throw new Error('Price feed unavailable');
            packet = await res.json();
          }
        } else {
          const qs = '/api/rt?day=' + encodeURIComponent(d) + (bypassServerCache ? '&refresh=1' : '');
          const res = await fetch(qs, {cache:'no-store',signal:request.signal});
          if (!res.ok) throw new Error('Price feed unavailable');
          packet = await res.json();
        }
        if (request !== rt.request || packet.day !== d || !packet.points) throw new Error('Invalid RT day');
        if (rt.packet?.day===d && rt.packet.checked && packet.checked &&
            Date.parse(packet.checked) < Date.parse(rt.packet.checked)) throw new Error('Stale RT response');
        if (rt.packet?.day===d && Object.values(rt.packet.points||{}).some(hours =>
            Object.values(hours).some(q => rtReading(q).count)) && !Object.values(packet.points).some(hours =>
            Object.values(hours).some(q => rtReading(q).count || q.conflict))) throw new Error('Empty RT response');
        rt.packet = packet;
      } catch {
        if (rt.request === request) rt.failed = true;
      } finally {
        clearTimeout(timer);
        if (rt.request === request) {
          rt.request = null;
          rt.promise = null;
          render();
        }
      }
    })();
    rt.promise = run;
    return run;
  }
  function rtSummary(slots, selected) {
    const last = lastRT(slots, selected);
    const reads = selected.map(p => rtReading(rtAt(p.code,hour.value))).filter(v => v.count);
    const n = reads.length;
    const partial = reads.some(v => v.partial);
    const fullHours = slots.filter((h) => selected.every((p) => Number.isFinite(rtAt(p.code,h)?.price))).length;
    const lastSlot = last ? parseSlot(last) : null;
    const q = last ? Math.max(...selected.map(p => {
      const item = rtAt(p.code,last);
      if (!rtReading(item).count) return -1;
      return item.quarters?.findLastIndex(Number.isFinite) ?? 3;
    })) : -1;
    const end = lastSlot && q >= 0 ? fmtClockBound(lastSlot.hb + (q===3 ? 1 : 0)) : null;
    const through = end ? end.num + ':' + ['15','30','45','00'][q] + ' ' + end.mer + (lastSlot.repeated?'*':'') : '';
    const msg = rt.failed ? (rt.packet ? 'RT refresh failed · last reading shown' : 'RT unavailable · DA remains available')
      : !rt.packet ? 'Loading real-time prices…'
      : last ? 'Latest RT · through ' + through + ' CT'
      : date.value >= chicagoDay.format(new Date()) ? 'Awaiting real-time prices' : 'No verified RT prices';
    const stamp = rt.packet?.checked ? (window.ERCOT_SNAPSHOT ? clock : shortClock).format(new Date(rt.packet.checked)) : '';
    const coverage = (last === hour.value ? '' : hourLabel(hour.value) + ' · ') + n + '/' + selected.length + ' locations' + (partial ? ' · Partial RT' : '');
    el('rt-status').textContent = msg + (rt.packet ? '  ·  ' + coverage : '')
      + (rt.packet && date.value < chicagoDay.format(new Date()) ? '  ·  ' + fullHours + '/' + slots.length + ' complete hours' : '')
      + (stamp ? '  ·  ' + (window.ERCOT_SNAPSHOT && !window.ERCOT_PUBLIC_SITE ? 'Captured ' : 'Checked ') + stamp + ' CT' : '');
    el('rt-status').className = rt.failed ? 'negative' : '';
    el('refresh-rt').disabled = refreshingAuction || !!rt.request;
    el('latest-rt').setAttribute('aria-pressed', String(rt.follow));
  }
  let group = 'all',
    fuelFilter = 'all',
    viewSeries = pairedView ? 'compare' : 'price',
    sortKey = -1,
    ascending = true,
    displayed = [],
    chartState;
  const html = (tag, content, cls) => {
    const node = document.createElement(tag);
    if (content != null) node.textContent = content;
    if (cls) node.className = cls;
    return node;
  };
  function svg(tag, attrs = {}, text) {
    const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
    for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
    if (text != null) node.textContent = text;
    return node;
  }
  function icon(name) {
    const s = svg('svg', { class: 'icon', 'aria-hidden': true });
    s.append(svg('use', { href: '#ic-' + name }));
    return s;
  }
  function switchGroup(buttons, key, value) {
    buttons.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset[key] === value)));
  }
  const at = (day, i, code, h) => day?.[products[i][0]]?.points?.[code]?.[h];
  function observation(day, slot, selected, index) {
    const values = selected.map((p) => at(day, index, p.code, slot)).filter(Number.isFinite);
    const n = values.length;
    if (!n) return { value: null, n };
    // Preserve omitted rows. A reported zero is a real observation in both summaries.
    if (index > 0) return { value: values.reduce((a, b) => a + Math.round(b * 1e6), 0) / 1e6, n };
    values.sort((a, b) => a - b);
    return { value: (values[Math.floor(n / 2)] + values[Math.floor((n - 1) / 2)]) / 2, n };
  }
  function segments(values, draw) {
    let start = 0;
    for (let i = 0; i <= values.length; i++) {
      if (i === values.length || !Number.isFinite(values[i])) {
        if (i > start) draw(start, i);
        start = i + 1;
      }
    }
  }
  function trace(canvas, values, x, y, color, width, fill, base, dashed = false) {
    segments(values, (start, end) => {
      let path = '';
      for (let j = start; j < end; j++)
        path += (j === start ? 'M' : 'L') + x(j).toFixed(2) + ' ' + y(values[j]).toFixed(2);
      if (fill)
        canvas.append(
          svg('path', { d: path + 'L' + x(end - 1) + ' ' + base + 'L' + x(start) + ' ' + base + 'Z', fill }),
        );
      canvas.append(
        svg('path', {
          d: path,
          fill: 'none',
          stroke: color,
          'stroke-linecap': 'round',
          'stroke-linejoin': 'round',
          'stroke-width': width,
          'stroke-dasharray': dashed ? '5 6' : 'none',
        }),
      );
      if (end === start + 1)
        canvas.append(svg('circle', { cx: x(start), cy: y(values[start]), r: 2.5, fill: color }));
    });
  }
  function spark(values, active, color) {
    const ink = values.filter(Number.isFinite);
    const canvas = svg('svg', { viewBox: '0 0 100 32', 'aria-hidden': true, class: 'spark' });
    if (!ink.length) return canvas;
    const lo = Math.min(...ink),
      hi = Math.max(...ink);
    const x = (i) => 4 + (i * 92) / Math.max(1, values.length - 1);
    const y = (v) => (hi === lo ? 16 : 27 - (22 * (v - lo)) / (hi - lo));
    trace(canvas, values, x, y, color, 1.9, 'color-mix(in srgb, ' + color + ' 9%, transparent)', 30);
    if (Number.isFinite(values[active]))
      canvas.append(
        svg('circle', {
          cx: x(active),
          cy: y(values[active]),
          r: 3,
          fill: color,
          stroke: 'var(--paper)',
          'stroke-width': 1,
        }),
      );
    return canvas;
  }
  function choosePoint(code) {
    pendingTarget = null;
    point.value = code;
    if (code) {
      group = 'all';
      fuelFilter = 'all';
    }
    sortKey = -1;
    render();
  }
  function hubs(day, slots, current) {
    const colors = [
      'var(--hub-blue)',
      'var(--hub-teal)',
      'var(--hub-orange)',
      'var(--hub-violet)',
      'var(--hub-cyan)',
    ];
    const comparison = viewSeries === 'compare';
    document.querySelector('.hubs').classList.toggle('comparing', comparison);
    const captions = comparison ? ['Trading hub', 'DA', 'RT', 'RT − DA'] : ['Trading hub', 'Day profile', '$/MWh', '1h change'];
    document.querySelectorAll('.hub-labels span').forEach((s,i) => s.textContent = captions[i]);
    el('hub-hour').textContent = hourLabel(slots[current]) + ' CT';
    el('hub-list').replaceChildren(
      ...points
        .filter((p) => p.kind === 'hub')
        .map((p, i) => {
          const values = slots.map((h) => at(day, 0, p.code, h)),
            v = values[current],
            delta = v - values[current - 1];
          const button = html('button', null, 'hub-row');
          button.type = 'button';
          button.setAttribute('aria-pressed', String(point.value === p.code));
          button.title = 'Show ' + p.name + ' for all hours';
          const label = html('span', p.name.replace(/ Hub$/, ''), 'hub-name');
          label.style.setProperty('--hub', colors[i]);
          const diff = html(
            'span',
            Number.isFinite(delta) ? signed.format(delta) : '—',
            delta > 0 ? 'positive' : delta < 0 ? 'negative' : '',
          );
          if (comparison) {
            const obs = rtReading(rtAt(p.code, slots[current]));
            const rtPrice = obs.value;
            const gap = spread(v, rtPrice);
            const fmt = (x) => Number.isFinite(x) ? currency.format(x) : '—';
            button.append(label, html('span',fmt(v)), html('strong',fmt(rtPrice) + (obs.partial ? '*' : ''), 'rt-price'),
                          html('span', gap == null ? '—' : signed.format(gap), deltaClass(gap)));
          } else button.append(
            label,
            spark(values, current, colors[i]),
            html('strong', v == null ? '—' : price.format(v)),
            diff,
          );
          button.onclick = () => choosePoint(point.value === p.code ? '' : p.code);
          return button;
        }),
    );
  }
  function profile(day, slots, selected, current) {
    const prior = dayBefore(date.value),
      old = data.days[prior];
    const compare = viewSeries === 'compare', isPrice = viewSeries !== 'volume';
    const rtColor = getRtColor();
    const pairs = compare ? slots.map((h) => matched(day, h, selected)) : [];
    const series = compare ? [
      { name: 'Day-ahead', color: light, key: 0 },
      { name: 'Real-time', color: rtColor, key: 1 },
    ] : isPrice
      ? [
          { source: day, key: 0, name: dayText(date.value), color: light },
          { source: old, key: 0, name: dayText(prior), color: muted },
        ]
      : [
          { source: day, key: 1, name: 'Bought', color: light },
          { source: day, key: 2, name: 'Sold', color: violet },
        ];
    for (const s of series) {
      s.obs = compare ? pairs.map((r) => r[s.key]) : slots.map((h) => observation(s.source, h, selected, s.key));
      s.values = s.obs.map((o) => o.value);
    }
    if (!compare && isPrice && !series[1].values.some(Number.isFinite)) series.pop();
    const value = series[0].values[current],
      other = series[1]?.values[current];
    const amount = (v) => (v == null ? '—' : compare ? quoted.format(v) : isPrice ? currency.format(v) : integer.format(v));
    el('profile-title').textContent =
      (isPrice ? (point.value ? 'Clearing price' : 'Median clearing price') : 'Energy purchased') +
      ' · ' +
      hourLabel(slots[current]);
    el('profile-value').textContent = amount(value);
    el('profile-unit').textContent = isPrice ? '/ MWh' : 'MWh';
    const change = el('profile-change');
    change.className = '';
    if (!isPrice) change.textContent = other == null ? 'No sales reported' : amount(other) + ' MWh sold';
    else if (value != null && other != null) {
      const diff = Math.round((value - other) * 100) / 100;
      change.textContent =
        (diff > 0 ? '↗ ' : diff < 0 ? '↘ ' : '') + currency.format(Math.abs(diff)) + ' vs prior day';
      change.className = diff > 0 ? 'gain' : diff < 0 ? 'loss' : '';
    } else change.textContent = value == null ? 'No reported value' : '';
    document.querySelector('.price-line').hidden = compare;
    el('compare-prices').hidden = !compare;
    const rtNow = compare ? series[1].obs[current] : null;
    showIntervals(slots[current],rtNow);
    if (compare) {
      const gap = spread(value, other);
      el('rt-value-label').textContent = rtNow.partial ? 'Real-time · '+rtNow.coverage : 'Real-time';
      el('gap-value-label').textContent = rtNow.partial ? 'RT − DA · Partial' : 'RT − DA';
      el('profile-title').textContent = (point.value ? 'Settlement prices' : 'Median prices') + ' · ' + hourLabel(slots[current]) + ' · $/MWh';
      el('da-value').textContent = amount(value);
      el('rt-value').textContent = rtNow.partial ? currency.format(other) : amount(other);
      el('rt-value').title = amount(other);
      el('gap-value').textContent = gap == null ? '—' : (rtNow.partial ? signed : precise).format(gap);
      el('gap-value').title = gap == null ? '' : precise.format(gap);
      el('gap-value').className = gap > 0 ? 'up' : gap < 0 ? 'down' : '';
    }
    el('profile-legend').replaceChildren(
      ...series.map((s, i) => {
        const label = html('span', s.name, i && isPrice && !compare ? 'dashed' : '');
        label.style.setProperty('--key', s.color);
        return label;
      }),
    );
    chartState = { series, slots, selected, current, isPrice, amount, compare };
    drawProfile();
  }
  function drawProfile() {
    const canvas = el('profile-chart');
    if (!chartState || !canvas.clientWidth) return;
    const { series, slots, current, isPrice, amount, selected, compare } = chartState;
    const W = canvas.clientWidth,
      H = canvas.clientHeight;
    const all = series.flatMap((s) => s.values).filter(Number.isFinite);
    el('profile-tip').hidden = true;
    if (!all.length) {
      canvas.replaceChildren(
        html('div', 'No reported ' + (isPrice ? 'prices' : 'volumes') + ' for this selection.', 'chart-empty'),
      );
      return;
    }
    const mx = Math.max(...all),
      mn = isPrice ? Math.min(...all) : 0;
    const span = mx - mn || Math.abs(mx) * 0.2 || 1;
    const rough = span / 4,
      magnitude = 10 ** Math.floor(Math.log10(rough));
    const step = [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10].map((z) => z * magnitude).find((z) => z >= rough) || rough;
    let bottom = Math.floor(mn / step) * step,
      top = Math.ceil(mx / step) * step;
    if (top === bottom) {
      top += step;
      if (isPrice) bottom -= step;
    }
    const tickFmt = new Intl.NumberFormat('en-US', {
      maximumFractionDigits: Math.max(0, Math.min(6, 1 - Math.floor(Math.log10(step)))),
      notation: Math.max(Math.abs(top), Math.abs(bottom)) >= 10000 ? 'compact' : 'standard',
    });
    const widest = Math.max(...Array.from({length:Math.round((top-bottom)/step)+1},
      (_,i) => tickFmt.format(bottom+i*step).length));
    const L = Math.max(36, widest * 7 + 16);
    const T = 12,
      B = H - 32,
      R = W - 18,
      gap = (R - L) / Math.max(1, slots.length - 1);
    const x = (i) => L + gap * i,
      y = (v) => T + ((top - v) / (top - bottom)) * (B - T);
    const s = svg('svg', {
      viewBox: '0 0 ' + W + ' ' + H,
      role: 'img',
      'aria-label':
        el('profile-title').textContent +
        ', ' +
        amount(series[0].values[current]) +
        '. Select an interval to inspect it.',
    });
    const area = svg('linearGradient', { id: 'price-fill', x1: '0', x2: '0', y1: '0', y2: '1' });
    area.append(
      svg('stop', { offset: '0%', 'stop-color': light, 'stop-opacity': 0.35 }),
      svg('stop', { offset: '100%', 'stop-color': light, 'stop-opacity': 0.015 }),
    );
    const defs = svg('defs');
    defs.append(area);
    s.append(defs);
    for (let i = 0; i <= Math.round((top - bottom) / step); i++) {
      const v = bottom + step * i,
        yy = y(v);
      s.append(
        svg('line', {
          x1: L,
          x2: R,
          y1: yy,
          y2: yy,
          stroke: Math.abs(v) < step * 0.001 ? '#807360' : '#3a3636',
          'stroke-dasharray': i ? '3 4' : 'none',
        }),
      );
      s.append(
        svg(
          'text',
          { x: L - 11, y: yy + 4, 'text-anchor': 'end' },
          tickFmt.format(Math.abs(v) < step * 0.001 ? 0 : v),
        ),
      );
    }
    const stride = W < 480 ? 4 : W < 760 ? 3 : 2;
    slots.forEach((h, i) => {
      if (i === current || (i % stride === 0 && Math.abs(i - current) * gap > 32)) {
        if (i === current)
          s.append(svg('rect', { x: x(i) - 16, y: B + 8, width: 32, height: 21, rx: 5, fill: '#604629' }));
        s.append(
          svg(
            'text',
            { x: x(i), y: B + 22, 'text-anchor': 'middle', class: i === current ? 'selected-tick' : '' },
            hourTick(h),
          ),
        );
      }
    });
    const cx = x(current);
    s.append(
      svg('line', {
        x1: cx,
        x2: cx,
        y1: T,
        y2: B,
        stroke: '#ecd6b2',
        'stroke-opacity': 0.75,
        'stroke-dasharray': '4 4',
      }),
    );
    // Draw the RT stroke last so the day-ahead area never covers it.
    // Each marker is an actual observation. Break the curve across gaps.
    const drawOrder = compare ? series : series.slice().reverse();
    for (const line of drawOrder) {
      const main = line === series[0];
      if (compare && !main) {
        const rtLayer = svg('g', {'data-series-kind':'real-time'});
        for (let i=0; i<line.values.length; i++) {
          const v = line.values[i];
          if (!Number.isFinite(v)) continue;
          const prev = line.values[i-1];
          const partial = line.obs[i].partial;
          if (Number.isFinite(prev)) {
            const dash = partial || line.obs[i-1].partial ? '4 3' : 'none';
            rtLayer.append(svg('line', {x1:x(i-1), y1:y(prev), x2:x(i), y2:y(v),
              stroke:line.color, 'stroke-width':3.2, 'stroke-linecap':'round',
              'stroke-dasharray':dash, 'data-rt-segment':slots[i]}));
          }
        }
        for (let i=0; i<line.values.length; i++) {
          const v = line.values[i];
          if (!Number.isFinite(v)) continue;
          const ptObs = line.obs[i];
          if (i === current) {
            rtLayer.append(svg('circle', { cx: x(i), cy: y(v), r: 9.5, fill: line.color, opacity: 0.22 }));
          }
          const marker = svg('circle', {cx:x(i), cy:y(v), r:i===current ? 5.2 : 3.2,
            fill:ptObs.partial ? '#151517' : line.color,
            stroke:ptObs.partial ? line.color : '#151517','stroke-width':ptObs.partial ? 2.6 : 1.5,
            'data-rt-slot':slots[i], 'data-partial':String(ptObs.partial),'data-price':v});
          marker.append(svg('title',{},hourLabel(slots[i]) + ' · RT ' + amount(v) + ' · ' + ptObs.coverage));
          rtLayer.append(marker);
        }
        s.append(rtLayer);
        continue;
      }
      trace(s,line.values,x,y,line.color,main ? 2.8 : 2,main ? 'url(#price-fill)' : null,
        B,!main && isPrice && !compare);
      const atHour = line.values[current];
      if (atHour != null) {
        const cy = y(atHour);
        s.append(svg('circle',{cx,cy,r:main ? 10 : 7,fill:line.color,opacity:0.2}),
          svg('circle',{cx,cy,r:main ? 4.7 : 3.4,fill:line.color,stroke:'#191719','stroke-width':2}));
      }
    }
    const cross = svg('line', {
      y1: T,
      y2: B,
      stroke: '#ead7ae',
      'stroke-opacity': 0.65,
      visibility: 'hidden',
    });
    s.append(cross);
    const idx = (e) =>
      Math.max(
        0,
        Math.min(slots.length - 1, Math.round((e.clientX - canvas.getBoundingClientRect().left - L) / gap)),
      );
    const tip = el('profile-tip');
    s.onpointermove = (e) => {
      const i = idx(e);
      cross.setAttribute('x1', x(i));
      cross.setAttribute('x2', x(i));
      cross.setAttribute('visibility', 'visible');
      tip.replaceChildren(
        html('strong', hourLabel(slots[i]) + ' CT'),
        ...series.map((line) => {
          const o = line.obs[i];
          const row = html(
            'div',
            line.name + (o.partial ? ' · partial '+o.coverage : '') +
              '  ·  ' +
              amount(o.value) +
              (isPrice ? '' : ' MWh') +
              '  (' +
              o.n +
              '/' +
              selected.length +
              ')',
          );
          row.style.color = line.color;
          return row;
        }),
      );
      if (compare) {
        const gap = spread(series[0].values[i],series[1].values[i]);
        if (gap != null) tip.append(html('div', 'RT − DA  ·  ' + precise.format(gap) + ' $/MWh'));
      }
      tip.hidden = false;
      tip.style.left =
        Math.max(8, Math.min(W - tip.offsetWidth + 12, x(i) + (x(i) > W * 0.54 ? -tip.offsetWidth + 14 : 36))) +
        'px';
    };
    s.onpointerleave = () => {
      cross.setAttribute('visibility', 'hidden');
      tip.hidden = true;
    };
    s.onclick = (e) => {
      rt.follow = followLatest = false;
      hour.value = slots[idx(e)];
      render();
    };
    canvas.replaceChildren(s);
  }
  function makeFuelChip(p) {
    if (!p || p.kind !== 'resource_node' || !p.fuel) return null;
    const lbl = p.fuel_label || FUEL_LABEL_BY_KEY[p.fuel] || p.fuel;
    const chip = html('span', lbl, `fuel-chip fuel-${p.fuel}`);
    const details = [p.asset_type, p.ercot_resource_type ? `ERCOT ${p.ercot_resource_type}` : '', p.region]
      .filter(Boolean)
      .join(' · ');
    if (details) chip.title = details;
    return chip;
  }
  function ledger(day, slots, selected, dates) {
    const detail = !!point.value;
    el('auction-row-label').textContent = detail ? 'Delivery Hour · CT' : 'Location';
    el('ledger-title').textContent = detail ? selected[0].name : 'Settlement points';
    const oldDetailChip = el('ledger-detail-fuel');
    if (oldDetailChip) oldDetailChip.remove();
    if (detail && selected[0]) {
      const dChip = makeFuelChip(selected[0]);
      if (dChip) {
        dChip.id = 'ledger-detail-fuel';
        el('ledger-title').after(dChip);
      }
    }
    el('groups').hidden = detail;
    el('back-points').hidden = !detail;
    renderFuelBar();
    const rows = detail
      ? slots.map((h) => [hourLabel(h), selected[0], h])
      : selected.map((p) => [p.name, p, hour.value]);
    const records = rows.map(([label, p, h]) => ({
      label,
      p,
      h,
      values: products.map((_, i) => at(day, i, p.code, h)),
      real: rtAt(p.code,h),

    }));
    if (pairedView) {
      for (const row of records) {
        const obs = rtReading(row.real);
        row.values.push(obs.value, spread(row.values[0],obs.value));
      }
    }
    el('row-count').textContent = records.length + (detail ? ' hours' : '');
    if (sortKey >= 0)
      records.sort((a, b) => {
        const v = sortKey === 0 ? a.label : a.values[sortKey - 1],
          w = sortKey === 0 ? b.label : b.values[sortKey - 1];
        if (v == null || w == null) return Number(v == null) - Number(w == null);
        return (ascending ? 1 : -1) * (sortKey === 0 ? v.localeCompare(w) : v - w);
      });
    document
      .querySelectorAll('[data-sort]')
      .forEach((b) =>
        b.parentElement.setAttribute(
          'aria-sort',
          +b.dataset.sort === sortKey ? (ascending ? 'ascending' : 'descending') : 'none',
        ),
      );
    const maxVol = Math.max(1, ...records.flatMap((r) => r.values.slice(1,3).filter(Number.isFinite)));
    displayed = [];
    el('auction-rows').replaceChildren(
      ...records.map(({ label, p, h, values, real }) => {
        const row = html('tr'),
          heading = html('th');
        heading.scope = 'row';
        const button = html('button', null, 'point-link');
        button.type = 'button';
        if (detail) {
          button.textContent = label;
          if (h === hour.value) row.className = 'active-hour';
          button.onclick = () => {
            pendingTarget = null;
            rt.follow = followLatest = false;
            hour.value = h;
            render();
          };
        } else {
          button.classList.add('kind-' + klass[p.kind]);
          const main = html('span', null, 'point-main');
          const nameRow = html('span', null, 'point-name-row');
          nameRow.append(html('span', p.name, 'point-name'));
          const chip = makeFuelChip(p);
          if (chip) nameRow.append(chip);
          main.append(nameRow, html('small', p.code));
          button.append(icon(klass[p.kind]), main);
          button.onclick = () => choosePoint(p.code);
        }
        button.title = detail
          ? 'Select ' + label
          : 'Show all hours for ' + p.name + (p.asset_type ? ' · ' + p.asset_type : '');
        heading.append(button);
        row.append(heading);
        const exportRow = [date.value, h, p.code, p.name];
        const order = pairedView ? [0,3,4,1,2] : [0,1,2];
        order.forEach((i) => {
          const value = values[i];
          if (i === 3 || i === 4) {
            const cell = row.insertCell();
            if (value == null) {
              cell.textContent = i === 3 ? rtMissing(real,h) : '—';
              cell.className = 'unreported';
            } else {
              const reading = rtReading(real);
              cell.textContent = (i === 3 ? price.format(value) : precise.format(value)) + (reading.partial ? '*' : '');
              cell.className = i === 3 ? 'rt-price' : 'rt-gap ' + deltaClass(value);
            }
            if (i === 3 && real) {
              cell.title = 'Quarter-hour prices ($/MWh) · ' + real.quarters.map((v,j) =>
                ['00','15','30','45'][j] + ' / ' + (v == null ? '—' : price.format(v))).join('   ');
            }
            // The original CSV settlement columns stay empty until all four intervals arrive.
            exportRow.push(rtReading(real).partial ? '' : value ?? '');
            return;
          }
          const source = day[products[i][0]],
            cell = row.insertCell();
          const missing = source
            ? source.warehouse
              ? 'No stored row'
              : 'No row'
            : date.value < dates[0]
              ? 'Unavailable'
              : 'Pending';
          if (value == null) {
            cell.textContent = missing;
            cell.className = 'unreported';
          } else {
            if (i > 0) {
              const indicator = html('i', null, 'bar');
              indicator.style.setProperty('--pct', (value / maxVol) * 100 + '%');
              indicator.setAttribute('aria-hidden', true);
              cell.append(indicator);
            }
            cell.append(html('span', (i === 0 ? price : volume).format(value)));
            if (i === 0 && value < 0) cell.className = 'negative';
          }
          exportRow.push(value == null ? missing : value);
        });
        if (pairedView) {
          const quarters = real?.quarters || [null,null,null,null];
          exportRow.push(Number.isFinite(real?.price) ? 'Complete' : rtMissing(real,h),
                         ...quarters.map((v) => v ?? ''), rtReading(real).partial ? rtReading(real).value : '');
        }
        displayed.push(exportRow);
        return row;
      }),
    );
  }
  function render() {
    if (!data) {
      el('auction-status').textContent = 'Waiting for local data';
      return;
    }
    const dates = Object.keys(data.days).sort().reverse(),
      previous = date.value;
    date.replaceChildren(...dates.map((d) => new Option(dayText(d), d)));
    const today = chicagoDay.format(new Date());
    const initial = pairedView && rt.follow ? dates.find((day) => day <= today &&
      (!window.ERCOT_SNAPSHOT || !window.ERCOT_RT_DAYS || Object.values(window.ERCOT_RT_DAYS[day]?.points || {}).some((hours) =>
        Object.values(hours).some((x) => rtReading(x).count)))) || dates[0] : dates[0];
    if (pendingTarget) {
      if (pendingTarget.day && dates.includes(pendingTarget.day)) {
        date.value = pendingTarget.day;
        followLatest = false;
        rt.follow = false;
      } else {
        date.value = followLatest || !dates.includes(previous) ? initial : previous;
      }
      if (pendingTarget.point) {
        if (points.some((p) => p.code === pendingTarget.point)) {
          point.value = pendingTarget.point;
          group = 'all';
          fuelFilter = 'all';
        }
      } else {
        point.value = '';
        group = 'all';
        fuelFilter = 'all';
      }
      if (pendingTarget.series) {
        viewSeries = pendingTarget.series === 'compare' && !pairedView ? 'price' : pendingTarget.series;
      }
    } else {
      date.value = followLatest || !dates.includes(previous) ? initial : previous;
    }
    const targetFetchDay = pendingTarget?.day || date.value;
    if (pairedView) fetchRT(targetFetchDay);
    if (supportsExtraNodes()) fetchExtraNodes(targetFetchDay);
    el('auction-prev').disabled = date.selectedIndex === dates.length - 1;
    el('auction-next').disabled = date.selectedIndex === 0;
    const day = data.days[date.value] || {},
      slots = [...new Set(Object.values(day).flatMap((r) => r.hours))].sort();
    const selected = points.filter((p) => {
      if (point.value) return p.code === point.value;
      if (group === 'all') return true;
      if (group === 'resource_node') {
        return p.kind === 'resource_node' && (fuelFilter === 'all' || p.fuel === fuelFilter);
      }
      return p.kind === group;
    });
    const wantHour =
      pendingTarget && (!pendingTarget.day || date.value === pendingTarget.day) ? pendingTarget.hour : null;
    const keep = wantHour || (pairedView && rt.follow && lastRT(slots, selected)) || hour.value || '18';
    hour.replaceChildren(...slots.map((h) => new Option(hourLabel(h), h)));
    if (slots.includes(keep)) hour.value = keep;
    else if (slots.includes(keep.slice(0, 2))) hour.value = keep.slice(0, 2);
    if (pendingTarget) {
      const dayDone = !pendingTarget.day || dates.includes(pendingTarget.day) || (historyLoaded && liveLoaded);
      const pointDone =
        !pendingTarget.point ||
        points.some((p) => p.code === pendingTarget.point) ||
        !supportsExtraMeta() ||
        extraNodes.metaLoaded;
      if (dayDone && pointDone) pendingTarget = null;
    }
    if (!slots.length) return;
    const fuelMeta = FUEL_CATEGORIES.find((f) => f.key === fuelFilter);
    point.options[0].textContent =
      group === 'resource_node' && fuelFilter !== 'all' && fuelMeta
        ? `All ${selected.length} ${fuelMeta.label.toLowerCase()} nodes`
        : {
            all: `All ${points.length} locations`,
            hub: `All ${points.filter((p) => p.kind === 'hub').length} hubs`,
            load_zone: `All ${points.filter((p) => p.kind === 'load_zone').length} load zones`,
            resource_node: `All ${points.filter((p) => p.kind === 'resource_node').length} nodes`,
          }[group];
    updateGroupLabels();
    switchGroup(document.querySelectorAll('[data-group]'), 'group', group);
    switchGroup(document.querySelectorAll('[data-series]'), 'series', viewSeries);
    if (pairedView) rtSummary(slots,selected);
    profile(day, slots, selected, hour.selectedIndex);
    hubs(day, slots, hour.selectedIndex);
    ledger(day, slots, selected, dates);
    const schedule = marketSchedule(new Date()),
      count = Object.keys(day).length;
    el('auction-status').textContent = count + (pairedView ? ' of 3 DA reports' : ' of 3 reports');
    el('auction-status').className = count === 3 ? 'ready' : 'pending';
    el('auction-stamp').textContent = data.checked_at
      ? (pairedView ? 'DA checked ' : 'Checked ') + clock.format(new Date(data.checked_at)) + ' CT'
      : 'Stored history';
    const warnings = [];
    if (dates[0] < schedule.target) warnings.push('Awaiting delivery ' + schedule.target + '.');
    if (Object.keys(data.errors).length) warnings.push('A source check failed. Showing verified releases.');
    if (Date.now() > schedule.due + 120000 && (!data.checked_at || Date.parse(data.checked_at) < schedule.due))
      warnings.push('The scheduled check is overdue.');
    if (window.ERCOT_SNAPSHOT) {
      warnings.length = 0;
      el('auction-stamp').textContent = window.ERCOT_PUBLIC_SITE
        ? 'Latest DA · ' + dayText(dates[0])
        : 'Snapshot · ' + dayText(dates[0]);
    }
    el('feed-warning').textContent = warnings.join(' ');
    el('feed-warning').hidden = !warnings.length;
    el('auction-source-date').textContent = 'Delivery date · ' + dayText(date.value);
    el('source-clock').textContent = window.ERCOT_PUBLIC_SITE
      ? 'Updated hourly from public ERCOT DAM (NP4-190/192/193-CD) and RT (NP6-905-CD) settlements.'
      : window.ERCOT_SNAPSHOT
        ? 'Offline snapshot. Use the installed dashboard for new releases.'
        : 'Daily check at 1:30 p.m. Central. ' + el('auction-stamp').textContent;
    el('auction-sources').replaceChildren(
      ...products.map(([id, label]) => {
        const r = day[id],
          li = document.createElement('li'),
          link = document.createElement('a');
        link.href = r?.doc_id
          ? 'https://www.ercot.com/misdownload/servlets/mirDownload?doclookupId=' + encodeURIComponent(r.doc_id)
          : 'https://www.ercot.com/mp/data-products/data-product-details?id=' + id;
        link.textContent = label + ' · ' + id;
        const edition = r?.publication_time
          ? 'posted ' + clock.format(new Date(r.publication_time)) + ' Central'
          : r
            ? 'original posting time unavailable'
            : date.value < dates[0]
              ? 'no verified release'
              : 'awaiting report';
        li.append(link, ' · ' + edition + (r?.warehouse ? ' · warehouse archive' : ''));
        return li;
      }),
    );
  }
  // Reread the local file at the daily release or on return to the tab.
  function load() {
    if (loading && loadPromise) return loadPromise;
    loading = true;
    loadPromise = new Promise((resolve) => {
      const script = document.createElement('script');
      script.src = (window.ERCOT_DESK ? '/' : './') + 'hourly-market.js?t=' + Date.now();
      script.onload = () => {
        loading = false;
        loadPromise = null;
        liveLoaded = true;
        script.remove();
        live = window.ERCOT_AUCTION;
        combine();
        resolve(true);
      };
      script.onerror = () => {
        loading = false;
        loadPromise = null;
        liveLoaded = true;
        script.remove();
        render();
        // A saved standalone disclosure opens in its own view when the Mac feed is absent.
        if (!data && !location.hash) show('positioning');
        resolve(false);
      };
      document.head.append(script);
    });
    return loadPromise;
  }
  date.onchange = () => {
    pendingTarget = null;
    rt.follow = false;
    followLatest = !pairedView && date.selectedIndex === 0;
    render();
  };
  point.onchange = () => choosePoint(point.value);
  hour.onchange = () => { pendingTarget = null; rt.follow = false; followLatest = false; render(); };
  el('auction-prev').onclick = () => {
    date.selectedIndex++;
    date.onchange();
  };
  el('auction-next').onclick = () => {
    date.selectedIndex--;
    date.onchange();
  };
  el('back-points').onclick = () => choosePoint('');
  el('source-open').onclick = () => el('source-info').showModal();
  el('source-close').onclick = () => el('source-info').close();
  document.querySelectorAll('[data-series]').forEach(
    (b) =>
      (b.onclick = () => {
        pendingTarget = null;
        viewSeries = b.dataset.series;
        render();
      }),
  );
  document.querySelectorAll('[data-group]').forEach(
    (b) =>
      (b.onclick = () => {
        pendingTarget = null;
        group = b.dataset.group;
        fuelFilter = 'all';
        render();
      }),
  );
  document.querySelectorAll('[data-sort]').forEach(
    (b) =>
      (b.onclick = () => {
        const key = +b.dataset.sort;
        ascending = key === sortKey ? !ascending : key === 0;
        sortKey = key;
        render();
      }),
  );
  el('auction-export').onclick = () => {
    if (!displayed.length) return;
    const fields = [
      'delivery_date',
      'hour_ending_ct',
      'settlement_point',
      'name',
      'price_usd_mwh',
      'bought_mwh',
      'sold_mwh',
    ];
    if (pairedView) {
      fields.splice(4,1,'da_usd_mwh','rt_usd_mwh','rt_minus_da_usd_mwh');
      fields.push('rt_status','rt_minute_00','rt_minute_15','rt_minute_30','rt_minute_45','rt_partial_mean_usd_mwh');
    }
    const csv = [fields, ...displayed]
      .map((row) => row.map((v) => '"' + String(v).replaceAll('"', '""') + '"').join(','))
      .join('\r\n');
    const link = html('a');
    const scopeTag =
      point.value || (group === 'resource_node' && fuelFilter !== 'all' ? 'nodes_' + fuelFilter : group) + '_HE' + hour.value;
    link.download = (pairedView ? 'ERCOT_DA_RT_' : 'ERCOT_DAM_') + date.value + '_' + scopeTag + '.csv';
    link.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  };
  if (pairedView) {
    document.documentElement.classList.add('market-live');
    document.querySelector('#auction-view .product-label').textContent = 'Day-ahead & real-time';
    document.querySelector('#auction-view h1').textContent = 'Hourly market';
    document.querySelector('[data-series="price"]').textContent = 'Prior DA';
    document.querySelector('[data-sort="1"]').firstChild.textContent = 'DA ';
    document.querySelector('.source-foot span').textContent = 'ERCOT · Public settlement prices and auction volumes';
    document.querySelectorAll('.rt-col, #compare-toggle, #rt-strip').forEach((x) => x.hidden = false);
    el('latest-rt').onclick = () => {
      pendingTarget = null;
      rt.follow = followLatest = true;
      viewSeries = 'compare';
      render();
      if (date.value && (!window.ERCOT_SNAPSHOT || window.ERCOT_RT_BASE)) fetchRT(date.value, true);
    };
    el('latest-da').onclick = () => {
      pendingTarget = null;
      rt.follow = false;
      followLatest = true;
      render();
    };
    const connected = !window.ERCOT_SNAPSHOT || Boolean(window.ERCOT_RT_BASE);
    const canReloadDa = !window.ERCOT_SNAPSHOT || (Boolean(window.ERCOT_PUBLIC_SITE) && /^https?:$/.test(location.protocol));
    const refreshBtn = el('refresh-rt');
    refreshBtn.hidden = !connected;
    refreshBtn.onclick = async () => {
      if (refreshingAuction) return;
      refreshingAuction = true;
      window.clearTimeout(refreshBtnTimer);
      refreshBtn.disabled = true;
      refreshBtn.textContent = 'Refreshing…';
      try {
        const targetDay = date.value;
        const tasks = [];
        if (canReloadDa) tasks.push(load());
        if (connected && targetDay) tasks.push(fetchRT(targetDay, true, true));
        if (supportsExtraNodes() && targetDay) tasks.push(fetchExtraNodes(targetDay, true));
        await Promise.allSettled(tasks);
      } finally {
        refreshingAuction = false;
        refreshBtn.disabled = !!rt.request;
        refreshBtn.textContent = rt.failed ? 'Retry' : 'Updated';
        refreshBtnTimer = window.setTimeout(() => {
          if (!refreshingAuction) refreshBtn.textContent = 'Refresh';
        }, 1600);
      }
    };
    if (connected) {
      const update = () => {
        if (document.hidden || !date.value || el('auction-view').hidden) return;
        if (rt.follow && date.value !== chicagoDay.format(new Date())) render();
        fetchRT(date.value,true);
      };
      window.setInterval(update, window.ERCOT_SNAPSHOT ? 300000 : 60000);
      document.addEventListener('visibilitychange',update);
    }
  }
  if (window.ResizeObserver)
    new ResizeObserver(() => window.requestAnimationFrame(drawProfile)).observe(el('profile-chart'));
  if (window.MutationObserver) {
    new MutationObserver(() => {
      if (!chartState) return;
      const rtC = getRtColor();
      for (const s of chartState.series) {
        if (s.name === 'Real-time') s.color = rtC;
      }
      el('profile-legend')
        ?.querySelectorAll('span')
        .forEach((sp) => {
          if (sp.textContent === 'Real-time') sp.style.setProperty('--key', rtC);
        });
      window.requestAnimationFrame(drawProfile);
    }).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  }
  // Populate static 70-location fuel metadata immediately when embedded on the Public Site.
  if (hasStaticExtraMeta()) loadExtraMeta();
  navigate();
  if (window.ERCOT_SNAPSHOT) {
    // A portable export is deliberately disconnected from the daily macOS refresh.
    history = window.ERCOT_AUCTION_HISTORY || {};
    live = window.ERCOT_AUCTION;
    combine();
    // Notify Trading System views that `window.ERCOT_OPEN_AUCTION` is live and ready for click-throughs.
    window.dispatchEvent(new CustomEvent('ercot:auction-ready'));
    return;
  }
  render();
  load();
  if (window.ERCOT_DESK) loadExtraMeta();
  if (!el('auction-view').hidden) ensureHistory();
  window.dispatchEvent(new CustomEvent('ercot:auction-ready'));
  function scheduleLocalRead() {
    const next = marketSchedule(new Date()).next;
    window.setTimeout(
      () => {
        // Follow the local snapshots through the two bounded collector retries.
        if (!document.hidden) load();
        for (const ms of [90000, 420000])
          window.setTimeout(() => {
            if (!document.hidden) load();
          }, ms);
        scheduleLocalRead();
      },
      Math.max(0, next + 10000 - Date.now()),
    );
  }
  scheduleLocalRead();
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) load();
  });
})();
