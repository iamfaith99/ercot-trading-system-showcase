/* Public Showcase UI — ERCOT Trading System (Cobalt · Prism · Aegis).
   Strictly sanitized, zero-server standalone view for GitHub Pages and portable distribution.
   Separates offline out-of-sample replay from prospective live paper records, and separates
   ex-ante forecasts from paper results calculated using published ERCOT settlement prices. */
(() => {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const view = $('model-view');
  if (!view || !window.ERCOT_MODEL_PUBLIC_SHOWCASE) return;

  // Color tokens tuned for legibility on the dark chart canvas and warm editorial light/dark surfaces.
  const COLORS = Object.freeze({
    combined: '#5ad2ff',
    eo: '#f6c876',
    eb: '#c084fc',
    as: '#5ad2ff',
    ptp: '#e879b9',
    replay: '#79dcb9',
    live: '#5ad2ff',
    expLine: '#f6c876',
    pos: '#73e4b9',
    neg: '#ff877e',
  });

  // Canonical metadata for the 4 financial instruments across selector, breakdown, chart, and tables.
  const INSTRUMENTS = Object.freeze([
    Object.freeze({
      id: 'energy_offer',
      prefix: 'eo',
      label: 'Energy Offers',
      shortLabel: 'Offers',
      categoryName: 'Energy Offers',
      sub: 'Day-Ahead Sell',
      standbySub: 'Standby · Cash',
      color: COLORS.eo,
      tagClass: 'eo',
    }),
    Object.freeze({
      id: 'energy_bid',
      prefix: 'eb',
      label: 'Energy Bids',
      shortLabel: 'Bids',
      categoryName: 'Energy Bids',
      sub: 'RT Spike Hedge',
      standbySub: 'Standby · Cash',
      color: COLORS.eb,
      tagClass: 'eb',
    }),
    Object.freeze({
      id: 'as_offer',
      prefix: 'as',
      label: 'Ancillary Reserves',
      shortLabel: 'Reserves',
      categoryName: 'Ancillary Reserves',
      sub: 'Grid Reserves',
      standbySub: 'Standby · Cash',
      color: COLORS.as,
      tagClass: 'as',
    }),
    Object.freeze({
      id: 'congestion_ptp',
      prefix: 'ptp',
      label: 'Congestion (PTP)',
      shortLabel: 'Congestion',
      categoryName: 'Congestion Spreads',
      sub: 'Point-to-Point',
      standbySub: 'Standby · Cash',
      color: COLORS.ptp,
      tagClass: 'ptp',
    }),
  ]);

  const INSTRUMENT_BY_ID = Object.freeze(
    Object.fromEntries(INSTRUMENTS.map((inst) => [inst.id, inst])),
  );

  // Plain-English fallback metadata used if a compact or legacy bundle omits descriptive fields.
  const DEFAULT_MODEL_META = Object.freeze({
    cobalt: Object.freeze({
      id: 'cobalt',
      name: 'Cobalt',
      role_badge: 'Adaptive Trees',
      tagline: 'Pattern-driven decision trees across ERCOT power, reserves & congestion',
      how_it_works:
        'Cobalt uses gradient-boosted decision trees trained on historical Texas load, weather, and reserve patterns to size day-ahead positions inside fixed $500k paper risk limits.',
      accent: '#5ad2ff',
      live_start_day: '2026-12-20',
      replay_range_label: 'Dec 9–17',
    }),
    prism: Object.freeze({
      id: 'prism',
      name: 'Prism',
      role_badge: 'Pure Statistical',
      tagline: 'Zero-tree statistical pricing across Texas energy, reserves & congestion',
      how_it_works:
        'Prism prices ERCOT power, reserves, and congestion spreads with regularized statistical models and zero decision trees, providing an independent signal benchmark.',
      accent: '#c084fc',
      live_start_day: '2026-12-27',
      replay_range_label: 'Dec 9–25',
    }),
    aegis: Object.freeze({
      id: 'aegis',
      name: 'Aegis',
      role_badge: 'Special Model',
      tagline: 'Flagship special model across Texas energy, reserves & congestion',
      how_it_works:
        'Aegis is a proprietary flagship special model operating behind calibrated multi-horizon risk limits that automatically scale back exposure during grid or congestion stress.',
      accent: '#f6c876',
      live_start_day: '2026-12-27',
      replay_range_label: 'Dec 9–25',
    }),
  });

  const STAGE_LABEL = Object.freeze({
    SETTLED: 'Settled',
    INTRADAY_LIVE: 'Partial RT',
    DAM_CLEARED: 'DA cleared',
    PRE_DAM_PENDING: 'Pre-DAM',
    PRE_DAM_LOCKED: 'Sealed (<10:00 CT)',
    STANDBY_OR_EMPTY: 'Standby',
    NOT_STARTED: 'Not active',
  });

  // ERCOT Ancillary Service product codes open Hourly Auction across all locations rather than a single node.
  const AS_PRODUCTS = Object.freeze(new Set(['RRS', 'NSPIN', 'ECRS', 'REGUP', 'REGDN']));

  const num2 = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const intFmt = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });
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
  const chicagoDayFmt = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Chicago',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });

  // --- Pure formatting & numeric helpers ---

  const finite = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
  const parseIso = (iso) => new Date(`${iso}T00:00:00Z`);
  const fmtDayShort = (iso) => (iso ? shortDayFmt.format(parseIso(iso)) : '—');
  const fmtDayFull = (iso) => (iso ? fullDayFmt.format(parseIso(iso)) : '—');

  /**
   * Round a numeric dollar amount to display cents using half-to-even ties,
   * matching the Python exporter and suppressing signed negative zero.
   */
  function displayCents(v) {
    const n = finite(v);
    if (n === null) return null;
    const units = Math.round(Math.abs(n) * 1e8);
    if (!Number.isSafeInteger(units)) return n;
    const whole = Math.floor(units / 1e6);
    const fraction = units % 1e6;
    const cents = whole + Number(fraction > 500000 || (fraction === 500000 && whole % 2 === 1));
    return cents === 0 ? 0 : (Math.sign(n) * cents) / 100;
  }

  /** Format an unsigned or signed dollar amount with two decimal places. */
  function fmtUsd(v) {
    const n = displayCents(v);
    if (n === null) return '—';
    return (n < 0 ? '−$' : '$') + num2.format(Math.abs(n));
  }

  /** Format a signed dollar P&L value with explicit '+' or typographic minus. */
  function fmtSignedUsd(v) {
    const n = displayCents(v);
    if (n === null) return '—';
    if (Math.abs(n) < 0.005) return '$0.00';
    return (n > 0 ? '+$' : '−$') + num2.format(Math.abs(n));
  }

  /** Format a compact whole-dollar signed P&L for secondary replay pills (e.g. "+$10,489"). */
  function fmtWholeSignedUsd(v) {
    const n = finite(v);
    if (n === null) return '—';
    const rounded = Math.round(n);
    if (rounded === 0) return '$0';
    return (rounded > 0 ? '+$' : '−$') + intFmt.format(Math.abs(rounded));
  }

  /** Format a signed percentage with fixed decimal precision. */
  function fmtPct(v, digits = 2) {
    const n = finite(v);
    if (n === null) return '—';
    if (Math.abs(n) < 1e-6) return `${(0).toFixed(digits)}%`;
    return (n > 0 ? '+' : '−') + Math.abs(n).toFixed(digits) + '%';
  }

  /** Compute public paper return percentage from observed P&L and modeled capital. */
  const returnPct = (pnl, capital) =>
    finite(pnl) !== null && finite(capital) > 0 ? (100 * pnl) / capital : null;

  /** Map a signed dollar value to its semantic tone CSS class. */
  function toneClass(v) {
    const n = displayCents(v);
    if (n === null || Math.abs(n) < 0.005) return '';
    return n > 0 ? 'positive' : 'negative';
  }

  /** Format an ERCOT 0-indexed Central delivery hour boundary (0..24) as 12-hour clock components. */
  function fmtClockBound(h24) {
    const mod = ((h24 % 24) + 24) % 24;
    return { num: String(mod % 12 || 12), mer: mod < 12 ? 'AM' : 'PM' };
  }

  /** Format a 1-hour Central delivery window (e.g. "6–7 AM"). */
  function fmtHourRange(hb) {
    const s = fmtClockBound(hb);
    const e = fmtClockBound(hb + 1);
    return s.mer === e.mer ? `${s.num}–${e.num} ${e.mer}` : `${s.num} ${s.mer}–${e.num} ${e.mer}`;
  }

  /** Format a delivery hour with its ERCOT Hour-Ending badge (e.g. "6–7 AM (HE 07)"). */
  function fmtHourRangeHe(hb) {
    const h = Number(hb);
    if (!Number.isFinite(h)) return '—';
    const he = String(h + 1).padStart(2, '0');
    return `${fmtHourRange(h)} (HE ${he})`;
  }

  /** Format a compact x-axis hour tick (e.g. "12a", "6p"). */
  function fmtHourTick(hb) {
    const h = ((Number(hb) % 24) + 24) % 24;
    return `${h % 12 || 12}${h < 12 ? 'a' : 'p'}`;
  }

  /** Select non-overlapping x-axis tick indices prioritizing the active selection and endpoints. */
  function axisLabels(count, step, minWidth, selected) {
    const labels = new Set();
    const stride = Math.max(2, Math.ceil(minWidth / step));
    const add = (i) => {
      if (i >= 0 && i < count && [...labels].every((j) => Math.abs(i - j) * step >= minWidth)) {
        labels.add(i);
      }
    };
    if (Number.isInteger(selected)) add(selected);
    add(0);
    add(count - 1);
    for (let i = stride; i < count; i += stride) add(i);
    return labels;
  }

  /** Format a cleared-volume label strictly from awarded paper MW (never submitted MW pre-DAM). */
  function clearedVolume(book) {
    if (!book) return '—';
    if (book.stage === 'PRE_DAM_LOCKED') return 'Sealed (<10:00 CT)';
    if (book.stage === 'PRE_DAM_PENDING') return 'Pending DAM';
    const cleared = finite(book.cleared_mw);
    if (cleared === null) return book.disclosure_pending ? 'Pending RT' : '—';
    return `${mwFmt.format(cleared)} MW`;
  }

  /** Return true when a public day pack is under the hard pre-10:00 AM CT trade blackout. */
  function isLockedPre10am(pack) {
    return Boolean(pack && (pack.disclosure_state === 'LOCKED_PRE_10AM_CT' || pack.stage === 'PRE_DAM_LOCKED'));
  }

  /** Return true when all 24 hours of an active public day pack are currently sealed pending 10:00 CT or RT settlement. */
  function isFullySealedDay(pack) {
    if (!pack || !pack.available) return false;
    if (pack.disclosure_state === 'LOCKED_PRE_10AM_CT' || pack.disclosure_state === 'PENDING_SETTLEMENT') {
      return true;
    }
    return Array.isArray(pack.hourly) && pack.hourly.length > 0 && pack.hourly.every((r) => Boolean(r.disclosure_pending));
  }

  /** Return true when an active intraday public day has settled hours revealed and future hours still sealed. */
  function isPartialSealedDay(pack) {
    return Boolean(pack && pack.available && pack.disclosure_state === 'PARTIAL_SETTLED');
  }

  /** Count how many hours in a day pack are currently sealed pending Real-Time settlement. */
  function sealedHourCount(pack) {
    if (!pack) return 0;
    if (finite(pack.sealed_hours) !== null) return Number(pack.sealed_hours);
    return (pack.hourly || []).filter((r) => Boolean(r.disclosure_pending)).length;
  }

  /** Extract the pre-cutoff commitment SHA-256 digest for `pack` from submission partitions or audit receipts. */
  function dayCommitmentSha(pack) {
    if (!pack) return '';
    const partSha = pack.submission_summary?.partitions?.find((p) => p && p.sha256)?.sha256;
    if (partSha) return String(partSha);
    const rec = (summary.audit_receipts || []).find((r) => r && r.operating_day === pack.day && r.entry_sha256);
    return rec ? String(rec.entry_sha256) : '';
  }

  // --- Pure bundle normalization & domain selectors ---

  /**
   * Normalize a single model record into a consistent immutable shape with safe defaults.
   * Accepts both v6 `models[id]` entries and synthesized single-model legacy entries.
   */
  function normalizeModelRecord(id, rawModel, fallbackSummary, fallbackDays) {
    const base = DEFAULT_MODEL_META[id] || {
      id,
      name: id ? id[0].toUpperCase() + id.slice(1) : 'Model',
      role_badge: 'Systematic',
      tagline: 'Systematic ERCOT day-ahead power, reserves & congestion model',
      how_it_works: 'Systematic day-ahead ERCOT paper simulation bounded by a $500,000 modeled account.',
      accent: COLORS.combined,
      live_start_day: '2026-12-20',
      replay_range_label: 'Offline',
    };
    const summary = (rawModel && rawModel.summary) || fallbackSummary || {};
    const days = (rawModel && rawModel.days) || fallbackDays || {};
    const series = Array.isArray(summary.series) ? summary.series : [];
    const totals = summary.totals || {};
    const liveTotals = totals.prospective_live || {};
    const replayTotals = totals.out_of_sample_replay || {};

    const liveDays = finite(rawModel?.live_days) ?? (finite(liveTotals.n_days) || 0);
    const isLive = typeof rawModel?.is_live === 'boolean' ? rawModel.is_live : liveDays > 0;
    const liveHasRt =
      typeof rawModel?.live_has_rt === 'boolean' ? rawModel.live_has_rt : Boolean(liveTotals.has_rt);
    const liveNetUsd =
      finite(rawModel?.live_net_usd) ?? (liveHasRt ? finite(liveTotals.cum_actual_usd) ?? 0 : 0);
    const replayDays = finite(rawModel?.replay_days) ?? (finite(replayTotals.n_days) || 0);
    const replayNetUsd =
      finite(rawModel?.replay_net_usd) ?? finite(replayTotals.cum_actual_usd) ?? 0;
    const liveStartDay = rawModel?.live_start_day || base.live_start_day;
    const statusLabel =
      rawModel?.status_label ||
      (isLive ? `Live · ${liveDays}d` : `Armed · ${fmtDayShort(liveStartDay)}`);

    return {
      id,
      name: rawModel?.name || base.name,
      role_badge: rawModel?.role_badge || base.role_badge,
      tagline: rawModel?.tagline || base.tagline,
      how_it_works: rawModel?.how_it_works || base.how_it_works,
      accent: rawModel?.accent || base.accent,
      status_label: statusLabel,
      is_live: isLive,
      live_days: liveDays,
      live_net_usd: liveNetUsd,
      live_has_rt: liveHasRt,
      live_start_day: liveStartDay,
      replay_days: replayDays,
      replay_net_usd: replayNetUsd,
      replay_range_label: rawModel?.replay_range_label || base.replay_range_label,
      has_granular_locations: Boolean(rawModel?.has_granular_locations),
      reference_summary: rawModel?.reference_summary || null,
      summary,
      days,
      series,
      totals,
      posted: summary.account_config?.total_posted_usd,
    };
  }

  /**
   * Normalize the top-level `window.ERCOT_MODEL_PUBLIC_SHOWCASE` payload without mutating it.
   * Supports both v6 multi-model bundles (`models`, `model_order`, `default_model`) and
   * single-model legacy payloads (`summary`, `days`).
   */
  function normalizeBundle(rawBundle) {
    const rawModels = rawBundle && rawBundle.models && typeof rawBundle.models === 'object'
      ? rawBundle.models
      : null;

    if (!rawModels || !Object.keys(rawModels).length) {
      const only = normalizeModelRecord('cobalt', null, rawBundle?.summary, rawBundle?.days);
      return {
        raw: rawBundle,
        modelOrder: ['cobalt'],
        defaultModel: 'cobalt',
        modelsById: { cobalt: only },
      };
    }

    const declaredOrder = Array.isArray(rawBundle.model_order) && rawBundle.model_order.length
      ? rawBundle.model_order
      : Object.keys(rawModels);
    const modelOrder = declaredOrder.filter((id) => Boolean(rawModels[id]));
    const modelsById = {};
    for (const id of modelOrder) {
      modelsById[id] = normalizeModelRecord(id, rawModels[id], null, null);
    }
    const defaultModel =
      rawBundle.default_model && modelsById[rawBundle.default_model]
        ? rawBundle.default_model
        : modelOrder[0];

    return {
      raw: rawBundle,
      modelOrder,
      defaultModel,
      modelsById,
    };
  }

  /**
   * Parse an optional model identifier from `#model/<id>` or `#model?model=<id>`.
   * Returns null for non-model hashes such as `#auction` or `#positioning`.
   */
  function parseModelFromHash(hash, validIds) {
    if (!hash) return null;
    const slashMatch = /^#model\/([a-z0-9_-]+)$/i.exec(hash);
    if (slashMatch && validIds.includes(slashMatch[1].toLowerCase())) {
      return slashMatch[1].toLowerCase();
    }
    if (hash.startsWith('#model?')) {
      const candidate = (new URLSearchParams(hash.slice('#model?'.length)).get('model') || '').toLowerCase();
      if (validIds.includes(candidate)) return candidate;
    }
    return null;
  }

  /** Check whether a series entry has an active book on that date. */
  function hasBook(daysMap, item) {
    const pack = daysMap[item.day];
    return Boolean(item.available && pack?.available && pack.book && pack.stage !== 'NOT_STARTED');
  }

  /** Return today's ISO date if the active model has an operating book on that day. */
  function pickCurrentOperatingDay(series, daysMap, today) {
    return series.find((x) => x.day === today && hasBook(daysMap, x))?.day || null;
  }

  /** Return tomorrow's ISO date if a prospective next-day DAM book is already published. */
  function pickNextDayDam(series, daysMap, today) {
    const next = parseIso(today);
    next.setUTCDate(next.getUTCDate() + 1);
    const tomorrow = next.toISOString().slice(0, 10);
    return (
      series.find(
        (x) =>
          x.day === tomorrow &&
          x.regime === 'prospective_live' &&
          hasBook(daysMap, x) &&
          daysMap[x.day].regime === 'prospective_live',
      )?.day || null
    );
  }

  /**
   * Pick the best landing day for a model: today's live day if available, else the latest
   * settled/active day on or before today, else today's slot, else next-day DAM, else latest day.
   */
  function pickSmartDefaultDay(series, daysMap, today) {
    const past = series.filter((x) => x.day <= today && hasBook(daysMap, x));
    return (
      past.reduce((last, x) => (x.day > last ? x.day : last), '') ||
      series.find((x) => x.day === today)?.day ||
      pickNextDayDam(series, daysMap, today) ||
      series.at(-1)?.day ||
      null
    );
  }

  /** Return the summary object for the active instrument filter ('all' or one of the 4 sleeves). */
  function activeSleeveSummary(pack, sleeveId) {
    if (!pack || !pack.available || !pack.book) return null;
    if (sleeveId === 'all') return pack.book;
    return (pack.book.sleeves && pack.book.sleeves[sleeveId]) || null;
  }

  /** Read ex-ante expected P&L for an hourly row under the selected instrument filter. */
  function rowExp(r, sleeveId) {
    if (sleeveId === 'all') return finite(r.exp_usd);
    const inst = INSTRUMENT_BY_ID[sleeveId];
    return inst ? finite(r[`${inst.prefix}_exp_usd`]) : finite(r.exp_usd);
  }

  /** Read whether published RT prices have arrived for an hourly row under the selected instrument. */
  function rowHasRt(r, sleeveId) {
    if (sleeveId === 'all') return Boolean(r.has_rt);
    const inst = INSTRUMENT_BY_ID[sleeveId];
    return inst ? Boolean(r[`${inst.prefix}_has_rt`]) : Boolean(r.has_rt);
  }

  /** Read observed paper P&L for an hourly row (null while pending RT). */
  function rowActual(r, sleeveId) {
    if (!rowHasRt(r, sleeveId)) return null;
    if (sleeveId === 'all') return finite(r.actual_usd);
    const inst = INSTRUMENT_BY_ID[sleeveId];
    return inst ? finite(r[`${inst.prefix}_actual_usd`]) : finite(r.actual_usd);
  }

  /** Read scheduled MW for an hourly row under the selected instrument filter. */
  function rowMw(r, sleeveId) {
    if (sleeveId === 'all') {
      return INSTRUMENTS.reduce((sum, inst) => sum + (finite(r[`${inst.prefix}_mw`]) || 0), 0);
    }
    const inst = INSTRUMENT_BY_ID[sleeveId];
    return inst ? finite(r[`${inst.prefix}_mw`]) || 0 : 0;
  }

  /** Return true if a day pack or its hourly rows contain Congestion (PTP) activity. */
  function dayHasCongestion(pack) {
    const ptpSleeve = pack?.book?.sleeves?.congestion_ptp;
    if (ptpSleeve && ((ptpSleeve.n_orders || 0) > 0 || (ptpSleeve.mw || 0) > 0)) return true;
    return (pack?.hourly || []).some(
      (r) => (finite(r.ptp_mw) || 0) > 0 || Math.abs(finite(r.ptp_exp_usd) || 0) >= 0.005,
    );
  }

  /**
   * Build category-level Instrument Mix rows from `pack.book.sleeves` when a sanitized
   * day payload omits granular settlement points (`locations` empty) for IP protection.
   */
  function buildInstrumentMixRows(pack) {
    if (!pack || !pack.available || !pack.book) return [];
    const sleeves = pack.book.sleeves || {};
    const hourly = pack.hourly || [];
    return INSTRUMENTS.map((inst) => {
      const d = sleeves[inst.id] || {};
      const activeHours = hourly.filter((r) => (finite(r[`${inst.prefix}_mw`]) || 0) > 0).length;
      const nOrders = Number(d.n_orders || 0);
      return {
        code: inst.id,
        name: inst.categoryName,
        type: 'Category',
        sleeve: inst.id,
        instrument: inst.label,
        n_hours: activeHours,
        hours_summary:
          nOrders === 0
            ? 'Cash standby'
            : activeHours === 24
              ? 'All 24h (HE 01–24)'
              : activeHours > 0
                ? `${activeHours} active ${activeHours === 1 ? 'hour' : 'hours'}`
                : 'Active book',
        n_orders: nOrders,
        cleared_orders: Number(d.cleared_orders || 0),
        mw: finite(d.mw) ?? 0,
        cleared_mw: finite(d.cleared_mw) ?? 0,
        expected_usd: finite(d.expected_usd) ?? 0,
        actual_usd: nOrders === 0 ? 0 : d.has_rt ? finite(d.actual_usd) : null,
        has_rt: nOrders === 0 ? true : Boolean(d.has_rt),
        is_category_summary: true,
      };
    });
  }

  // --- DOM helpers ---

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

  /** Return today's date in America/Chicago (`YYYY-MM-DD`) so cached snapshots roll over at Texas midnight. */
  function effectiveTodayCt() {
    const parts = Object.fromEntries(chicagoDayFmt.formatToParts(new Date()).map((p) => [p.type, p.value]));
    return `${parts.year}-${parts.month}-${parts.day}`;
  }

  // --- Application state & active model bindings ---

  let BUNDLE_NORM = normalizeBundle(window.ERCOT_MODEL_PUBLIC_SHOWCASE);
  let BUNDLE = BUNDLE_NORM.raw;

  const state = {
    modelId: null,
    day: null,
    sleeve: 'all', // 'all' | 'energy_offer' | 'energy_bid' | 'as_offer' | 'congestion_ptp'
    hour: null, // null (all 24h) | 0..23
    chartMode: 'hourly', // 'hourly' | 'cumulative'
    tableTab: 'hourly', // 'hourly' | 'locations' | 'receipts'
    sortCol: 'hour',
    sortAsc: true,
    locSortCol: 'mw',
    locSortAsc: false,
  };

  let activeModel = null;
  let summary = {};
  let daysMap = {};
  let series = [];
  let totals = {};
  let posted = null;

  /** Bind convenience views to the active model without mutating the normalized bundle. */
  function bindActiveModel(modelId) {
    const chosenId = BUNDLE_NORM.modelsById[modelId] ? modelId : BUNDLE_NORM.defaultModel;
    state.modelId = chosenId;
    activeModel = BUNDLE_NORM.modelsById[chosenId];
    summary = activeModel.summary;
    daysMap = activeModel.days;
    series = activeModel.series;
    totals = activeModel.totals;
    posted = activeModel.posted;
  }

  function currentDayPack() {
    return daysMap[state.day] || null;
  }

  /**
   * Update the URL hash to `#model/<id>` only when the user is viewing the Trading System tab,
   * preserving `#auction` and `#positioning` navigation untouched.
   */
  function syncModelHash(modelId) {
    if (view.hidden) return;
    const rawHash = location.hash || '';
    if (rawHash && !rawHash.startsWith('#model')) return;
    try {
      const nextHash = `#model/${modelId}`;
      if (location.hash !== nextHash && window.history && typeof window.history.replaceState === 'function') {
        window.history.replaceState(null, '', nextHash);
      }
    } catch {
      // Static file:// origins may restrict replaceState; ignore safely.
    }
  }

  /** Ensure the Financial Instruments dropdown carries all 4 plain-English instruments. */
  function syncInstrumentSelect() {
    const legSel = $('model-leg');
    if (!legSel) return;
    const desired = [
      ['all', 'All 4 instruments'],
      ...INSTRUMENTS.map((inst) => [inst.id, inst.label]),
    ];
    const current = [...legSel.options].map((o) => `${o.value}:${o.textContent}`);
    const target = desired.map(([v, l]) => `${v}:${l}`);
    if (current.length !== target.length || current.some((v, idx) => v !== target[idx])) {
      legSel.replaceChildren(...desired.map(([val, label]) => new Option(label, val)));
    }
  }

  /** Ensure `#public-model-switcher` exists in the DOM (auto-creating for legacy HTML wrappers). */
  function ensureSwitcherContainer() {
    let container = $('public-model-switcher');
    if (container) return container;
    container = document.createElement('div');
    container.id = 'public-model-switcher';
    container.className = 'public-model-switcher';
    container.setAttribute('role', 'tablist');
    container.setAttribute('aria-label', 'Select trading model');
    const content = $('model-content');
    if (content && content.parentNode) {
      content.parentNode.insertBefore(container, content);
    } else {
      view.prepend(container);
    }
    return container;
  }

  /** Render the 3-model selector cards (`Cobalt`, `Prism`, `Aegis`) with strict Live vs Replay separation. */
  function renderModelSwitcher() {
    const container = ensureSwitcherContainer();
    const ids = BUNDLE_NORM.modelOrder;
    if (ids.length <= 1) {
      container.hidden = true;
      container.replaceChildren();
      return;
    }

    container.hidden = false;
    container.replaceChildren();

    for (const id of ids) {
      const m = BUNDLE_NORM.modelsById[id];
      const selected = id === state.modelId;

      const card = document.createElement('button');
      card.type = 'button';
      card.id = `public-model-tab-${id}`;
      card.className = 'public-model-card';
      card.setAttribute('role', 'tab');
      card.setAttribute('aria-selected', String(selected));
      card.setAttribute('tabindex', selected ? '0' : '-1');
      card.dataset.modelId = id;
      card.style.setProperty('--model-accent', m.accent);

      // Top row: Model Name + Role Badge on left, Status Badge on right.
      const top = el('span', null, 'public-model-top');
      const identity = el('span', null, 'public-model-identity');
      identity.append(
        el('span', null, 'public-model-dot'),
        el('span', m.name, 'public-model-name'),
        el('span', m.role_badge, 'public-model-role'),
      );
      const status = el(
        'span',
        m.status_label,
        `public-model-status ${m.is_live ? 'is-live' : 'is-armed'}`,
      );
      top.append(identity, status);

      // Middle: 1-line plain-English tagline.
      const tagline = el('span', m.tagline, 'public-model-tagline');

      // Bottom: Clear Live Paper P&L figure + strictly separated secondary Replay summary pill.
      const metrics = el('span', null, 'public-model-metrics');
      const liveBlock = el('span', null, 'public-model-live');
      liveBlock.append(el('span', 'Live paper', 'public-model-live-label'));

      let liveValueText = '$0.00';
      let liveValueCls = 'public-model-live-pnl is-armed-zero';
      if (m.is_live) {
        if (!m.live_has_rt) {
          liveValueText = 'Pending RT';
          liveValueCls = 'public-model-live-pnl is-armed-zero';
        } else {
          liveValueText = fmtSignedUsd(m.live_net_usd);
          liveValueCls = `public-model-live-pnl ${toneClass(m.live_net_usd)}`;
        }
      }
      liveBlock.append(el('strong', liveValueText, liveValueCls));
      metrics.append(liveBlock);

      if (m.replay_days > 0) {
        const pill = el('span', null, 'public-model-replay-pill');
        pill.append(
          document.createTextNode(`${m.replay_days}d Replay `),
          el('strong', fmtWholeSignedUsd(m.replay_net_usd), toneClass(m.replay_net_usd)),
        );
        metrics.append(pill);
      }

      card.append(top, tagline, metrics);
      card.addEventListener('click', () => {
        if (state.modelId !== id) selectModel(id, { updateHash: true });
      });
      card.addEventListener('keydown', (event) => {
        const idx = ids.indexOf(id);
        let nextIdx = -1;
        if (event.key === 'ArrowRight') nextIdx = (idx + 1) % ids.length;
        else if (event.key === 'ArrowLeft') nextIdx = (idx - 1 + ids.length) % ids.length;
        else if (event.key === 'Home') nextIdx = 0;
        else if (event.key === 'End') nextIdx = ids.length - 1;
        if (nextIdx >= 0) {
          event.preventDefault();
          const nextId = ids[nextIdx];
          selectModel(nextId, { updateHash: true });
          const nextEl = $(`public-model-tab-${nextId}`);
          if (nextEl) nextEl.focus();
        }
      });

      container.append(card);
    }
  }

  /** Populate the delivery-date and delivery-hour select elements for the active model. */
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
    if (hrSel.options.length !== 25) {
      hrSel.replaceChildren(new Option('All 24 hours', ''));
      for (let h = 0; h < 24; h++) {
        hrSel.append(new Option(fmtHourRangeHe(h), String(h)));
      }
    }
  }

  /** Synchronize toolbar controls, pressed states, and Today / Next-day DAM quick-jump buttons. */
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
    const todayDay = pickCurrentOperatingDay(series, daysMap, today);
    const nextDamDay = pickNextDayDam(series, daysMap, today);
    const jumpWrap = $('model-day-jump');
    if (jumpWrap) jumpWrap.hidden = !todayDay && !nextDamDay;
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

  /** Render the top status line and timestamp stamp for the active model and selected day. */
  function renderHeader() {
    const pack = currentDayPack();
    const statusEl = $('model-status');
    const stampEl = $('model-stamp');
    const stage = pack && pack.available ? pack.stage : 'NOT_STARTED';
    const reg = pack ? pack.regime : 'inactive';

    let stDetail = STAGE_LABEL[stage] || stage;
    if (stage === 'PRE_DAM_LOCKED') stDetail = 'Committed pre-09:30 CT · Sealed until 10:00 AM CT';
    else if (pack?.disclosure_state === 'PENDING_SETTLEMENT') {
      stDetail = `${stage === 'PRE_DAM_PENDING' ? 'Pre-DAM' : 'DA cleared'} · Sealed until RT settlement`;
    } else if (pack?.disclosure_state === 'PARTIAL_SETTLED') {
      const nRev = finite(pack.revealed_hours) ?? 0;
      const nSeal = sealedHourCount(pack);
      stDetail = `Partial RT · ${nRev}/24h settled (${nSeal}h sealed)`;
    } else if (stage === 'DAM_CLEARED') stDetail = 'DA cleared · Pending RT';
    else if (stage === 'PRE_DAM_PENDING') stDetail = 'Pre-DAM · Pending RT';

    const modelPrefix = BUNDLE_NORM.modelOrder.length > 1 ? `${activeModel.name} · ` : '';
    let stText = stDetail;
    if (reg === 'prospective_live') stText = `${modelPrefix}Prospective Paper Record · ${stDetail}`;
    else if (reg === 'out_of_sample_replay') stText = `${modelPrefix}Out-of-Sample Replay (Offline) · ${stDetail}`;
    else stText = `${modelPrefix}Not active on this date · Live paper starts ${fmtDayShort(activeModel.live_start_day)}`;

    const today = effectiveTodayCt();
    const showTodayUnavailable =
      activeModel.is_live && !pickCurrentOperatingDay(series, daysMap, today) && state.day < today;
    statusEl.textContent = showTodayUnavailable
      ? `Today unavailable · ${fmtDayShort(state.day)} · ${stText}`
      : stText;
    statusEl.className = stage === 'SETTLED' ? 'ready' : '';

    const expStr = BUNDLE.exported_utc ? `Updated ${ctClock.format(new Date(BUNDLE.exported_utc))} CT` : '';
    stampEl.textContent = [expStr, 'Simulated $500k Paper Account · Zero Live Capital'].filter(Boolean).join(' · ');
  }

  /** Render the 4 headline KPI figures above the main chart (hourly or cumulative mode). */
  function renderKpis() {
    const pack = currentDayPack();
    const sl = activeSleeveSummary(pack, state.sleeve);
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
      const nLive = live.n_days || 0;
      const nRep = rep.n_days || 0;

      l1.textContent = nLive > 0 ? `Prospective Exp (${nLive}d)` : 'Prospective Live';
      if (nLive > 0) {
        if (finite(live.cum_exp_usd) === null) {
          v1.textContent = 'Pending RT';
          v1.className = 'pending';
        } else {
          v1.textContent = fmtSignedUsd(live.cum_exp_usd);
          v1.className = 'ev';
        }
      } else {
        v1.textContent = `Armed · ${fmtDayShort(activeModel.live_start_day)}`;
        v1.className = 'pending';
      }

      l2.textContent = 'Prospective actual · Paper';
      if (nLive === 0) {
        v2.textContent = '$0.00';
        v2.className = 'pending';
      } else if (!live.has_rt) {
        v2.textContent = 'Pending RT';
        v2.className = 'pending';
      } else {
        v2.textContent = fmtSignedUsd(live.cum_actual_usd);
        v2.className = (live.cum_actual_usd || 0) > 0 ? 'up' : (live.cum_actual_usd || 0) < 0 ? 'down' : '';
      }

      l3.textContent = `Replay paper (${nRep}d)`;
      v3.textContent = nRep > 0 ? fmtSignedUsd(rep.cum_actual_usd) : '—';
      v3.className = (rep.cum_actual_usd || 0) > 0 ? 'up' : (rep.cum_actual_usd || 0) < 0 ? 'down' : '';

      l4.textContent = 'Peak reserve usage';
      const pk = Math.max(finite(live.peak_tpea_usd) || 0, finite(rep.peak_tpea_usd) || 0);
      v4.textContent = pk > 0 ? fmtUsd(pk) : '—';
      v4.className = '';
      return;
    }

    if (!pack || !pack.available || !sl) {
      l1.textContent = 'Expected P&L';
      v1.textContent = '—';
      v1.className = '';
      l2.textContent = 'Actual P&L · Paper';
      v2.textContent = '—';
      v2.className = '';
      l3.textContent = 'Cleared · MW';
      v3.textContent = '0/0 · 0 MW';
      v3.className = '';
      l4.textContent = 'Estimated reserve';
      v4.textContent = '—';
      v4.className = '';
      return;
    }

    if (isFullySealedDay(pack)) {
      const locked = isLockedPre10am(pack);
      l1.textContent = 'Expected P&L';
      v1.textContent = locked ? 'Sealed (<10:00 CT)' : 'Sealed until RT';
      v1.className = 'pending';
      l2.textContent = 'Actual P&L · Paper';
      v2.textContent = locked ? 'Sealed (<10:00 CT)' : 'Pending RT';
      v2.className = 'pending';
      l3.textContent = 'Cleared · MW';
      v3.textContent = locked ? 'Sealed' : 'Pending RT';
      v3.className = 'pending';
      l4.textContent = 'Estimated reserve';
      v4.textContent = 'Sealed';
      v4.className = 'pending';
      return;
    }

    if (sl.disclosure_pending && finite(sl.expected_usd) === null) {
      l1.textContent = 'Expected P&L';
      v1.textContent = 'Pending RT';
      v1.className = 'pending';
      l2.textContent = 'Actual P&L · Partial RT';
      v2.textContent = 'Pending RT';
      v2.className = 'pending';
      l3.textContent = 'Cleared · MW';
      v3.textContent = 'Pending RT';
      v3.className = 'pending';
      l4.textContent = 'Estimated reserve';
      v4.textContent = 'Sealed until close';
      v4.className = 'pending';
      return;
    }

    const isStandby = state.sleeve !== 'all' && !sl.disclosure_pending && (sl.n_orders || 0) === 0;
    const isPartial = isPartialSealedDay(pack);
    l1.textContent = isPartial ? 'Expected P&L · Settled hrs' : 'Expected P&L';
    v1.textContent = isStandby ? '$0.00' : fmtSignedUsd(sl.expected_usd);
    v1.className = isStandby ? '' : 'ev';

    l2.textContent = sl.stage === 'INTRADAY_LIVE' ? 'Actual P&L · Partial RT' : 'Actual P&L · Paper';
    if (isStandby) {
      v2.textContent = '$0.00';
      v2.className = '';
    } else if (!sl.has_rt || finite(sl.actual_usd) === null) {
      v2.textContent = 'Pending RT';
      v2.className = 'pending';
    } else {
      v2.textContent = fmtSignedUsd(sl.actual_usd);
      v2.className = sl.actual_usd > 0 ? 'up' : sl.actual_usd < 0 ? 'down' : '';
    }

    l3.textContent = isPartial ? 'Settled · MW' : 'Cleared · MW';
    if (finite(sl.n_orders) === null) {
      v3.textContent = `${clearedVolume(sl)} · Settled hrs`;
    } else {
      v3.textContent = `${sl.cleared_orders}/${sl.n_orders} · ${clearedVolume(sl)}`;
    }
    v3.className = '';

    l4.textContent = 'Estimated reserve';
    v4.textContent = finite(sl.credit_usd) === null ? 'Sealed until close' : fmtUsd(sl.credit_usd);
    v4.className = finite(sl.credit_usd) === null ? 'pending' : '';
  }

  /** Render the interactive Instrument Breakdown panel (Combined + all 4 financial instruments). */
  function renderInstrumentBreakdown() {
    const list = $('model-list');
    const badge = $('model-hub-hour');
    const foot = $('model-hub-foot');
    const titleEl = $('model-hubs-title');
    if (titleEl) titleEl.textContent = 'Instrument breakdown';
    const firstLabel = view.querySelector('.model-hub-labels > span:first-child');
    if (firstLabel && /sleeve/i.test(firstLabel.textContent || '')) {
      firstLabel.textContent = 'Instrument';
    }
    const pack = currentDayPack();

    if (pack && pack.available) {
      const reg = pack.regime === 'prospective_live' ? 'Prospective' : 'OOS Replay';
      const shortStage = isLockedPre10am(pack)
        ? 'Sealed (<10:00 CT)'
        : pack.disclosure_state === 'PENDING_SETTLEMENT'
          ? 'Sealed until RT'
          : isPartialSealedDay(pack)
            ? `${pack.revealed_hours || 0}/24h settled`
            : pack.stage === 'DAM_CLEARED' || pack.stage === 'PRE_DAM_PENDING'
              ? 'Pending RT'
              : STAGE_LABEL[pack.stage] || pack.stage;
      badge.textContent = `${reg} · ${shortStage}`;
    } else {
      badge.textContent = `${fmtDayShort(state.day)} · Not active`;
    }

    const sleeves = (pack && pack.book && pack.book.sleeves) || {};
    const items = [
      {
        id: 'all',
        name: 'All Instruments',
        sub: '$500k Paper Book',
        color: COLORS.combined,
        data: pack && pack.available ? pack.book : null,
      },
      ...INSTRUMENTS.map((inst) => {
        const d = pack && pack.available ? sleeves[inst.id] || null : null;
        const standby = d && !d.disclosure_pending && (d.n_orders || 0) === 0;
        return {
          id: inst.id,
          name: inst.label,
          sub: standby ? inst.standbySub : inst.sub,
          color: inst.color,
          data: d,
        };
      }),
    ];

    list.replaceChildren();
    for (const item of items) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'hub-row';
      btn.dataset.instrument = item.id;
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
        const isSealedRow = Boolean(d.disclosure_pending) && finite(d.expected_usd) === null;
        const isCashStandby = item.id !== 'all' && !d.disclosure_pending && (d.n_orders || 0) === 0;

        if (isSealedRow) {
          const locked = isLockedPre10am(pack);
          const ordCell = el('span', null, 'model-hub-cell');
          ordCell.append(el('strong', locked ? 'Sealed' : 'Pending RT', 'pending-val'), el('small', locked ? '<10:00 CT' : 'Until RT'));
          const expCell = el('span', null, 'model-hub-cell');
          expCell.append(el('strong', 'Sealed', 'pending-val'), el('small', locked ? '<10:00 CT' : 'Until RT'));
          const actCell = el('span', null, 'model-hub-cell');
          actCell.append(
            el('strong', locked ? 'Locked' : 'Pending RT', 'pending-val'),
            el('small', locked ? 'Pre-10:00 CT' : 'Awaiting RT'),
          );
          btn.append(ordCell, expCell, actCell);
        } else {
          const ordCell = el('span', null, 'model-hub-cell');
          if (isCashStandby) {
            ordCell.append(el('strong', '0/0'), el('small', '0 MW · Cash'));
          } else if (finite(d.n_orders) === null) {
            ordCell.append(el('strong', clearedVolume(d)), el('small', 'Settled hrs'));
          } else {
            ordCell.append(el('strong', `${d.cleared_orders}/${d.n_orders}`), el('small', clearedVolume(d)));
          }

          const expCell = el('span', null, 'model-hub-cell');
          expCell.append(
            el('strong', isCashStandby ? '$0.00' : fmtSignedUsd(d.expected_usd), isCashStandby ? '' : 'ev-val'),
            el('small', isCashStandby ? 'Standby' : d.disclosure_pending ? 'Settled hrs' : 'Forecast'),
          );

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
        }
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
    const liveStartLabel = fmtDayShort(activeModel.live_start_day);
    r1.append(
      el(
        'span',
        (live.n_days || 0) > 0
          ? `Prospective Paper (${liveStartLabel}+ · ${live.n_days}d)`
          : `Prospective Paper (${liveStartLabel}+)`,
      ),
      el(
        'strong',
        (live.n_days || 0) > 0
          ? live.has_rt
            ? `Paper ${fmtSignedUsd(live.cum_actual_usd)} (${fmtPct(returnPct(live.cum_actual_usd, posted), 3)}) · Exp ${fmtSignedUsd(live.cum_exp_usd)}`
            : finite(live.cum_exp_usd) === null
              ? 'Committed pre-09:30 CT · Sealed until RT settlement'
              : `Exp ${fmtSignedUsd(live.cum_exp_usd)} · Paper result pending RT`
          : `Armed · Live tracking starts ${liveStartLabel}`,
        (live.n_days || 0) > 0 && live.has_rt ? toneClass(live.cum_actual_usd) : '',
      ),
    );
    foot.append(r1);

    const r2 = el('div', null, 'model-hub-foot-row');
    const repRange = activeModel.replay_range_label || 'Offline';
    r2.append(
      el('span', `OOS Replay (${repRange} · ${rep.n_days || 0}d offline)`),
      el(
        'strong',
        (rep.n_days || 0) > 0
          ? `Paper ${fmtSignedUsd(rep.cum_actual_usd)} (${fmtPct(returnPct(rep.cum_actual_usd, posted), 2)} RoC) · Exp ${fmtSignedUsd(rep.cum_exp_usd)}`
          : '—',
        toneClass(rep.cum_actual_usd),
      ),
    );
    foot.append(r2);
  }

  /** Map sanitized public cash-leg status codes to plain-English labels and tone classes. */
  function publicSettlementBadge(code) {
    const map = {
      CLEARED: ['Cleared', 'cleared'],
      INVOICED: ['Invoiced', 'invoiced'],
      INVOICED_THU: ['Weekly invoice', 'invoiced'],
      RTMIS_POSTED: ['RTMIS posted', 'invoiced'],
      IN_TRANSIT: ['In transit', 'transit'],
      DAM_CLEARED: ['DAM cleared', 'transit'],
      PRE_RTMIS: ['Awaiting OD+5', 'transit'],
      INTRADAY: ['Intraday', 'transit'],
      AWAITING_DELIVERY: ['Awaiting delivery', ''],
      PENDING_DAM: ['Pre-auction', ''],
      PRE_DAM: ['Pre-auction', ''],
    };
    return map[code] || [String(code || 'Pending'), ''];
  }

  /** Render the public ERCOT §9 settlement schedule strip plus optional open cash-in-transit pipeline. */
  function drawStatementDates(grid, cr) {
    const dates = cr.statement_schedule;
    const ab = cr.account_balance || null;
    if ((!cr.active && !(ab && (ab.open_settlement_queue || []).length)) || !dates?.da || !dates?.rt) return;
    const panel = el('div', null, 'settlement-strip');
    const table = el('table', null, 'settlement-table');
    const heading = el('caption', `Settlement schedule · ${fmtDayShort(cr.day)} delivery`);
    const head = el('thead');
    const labels = el('tr');
    for (const name of ['Market', 'Statement / Invoice', 'If payable (pay-in)', 'If receivable (payout)']) {
      const th = el('th', name);
      th.scope = 'col';
      labels.append(th);
    }
    head.append(labels);
    const body = el('tbody');
    const rows = [
      ['Day-ahead (§9.2)', dates.da.post, dates.da.payable, dates.da.receivable],
      ['Initial RT (§9.5.4)', dates.rt.post, dates.rt.payable, dates.rt.receivable],
    ];
    if (dates.rt_invoice && dates.rt_invoice.issue) {
      rows.push([
        'Weekly RTM invoice (§9.6)',
        dates.rt_invoice.issue,
        dates.rt_invoice.payable,
        dates.rt_invoice.receivable,
      ]);
    }
    for (const [name, d1, d2, d3] of rows) {
      const tr = el('tr');
      const th = el('th', name);
      th.scope = 'row';
      tr.append(th);
      for (const iso of [d1, d2, d3]) {
        const cell = el('td');
        const time = el('time', fmtDayShort(iso));
        time.dateTime = iso;
        time.title = fmtDayFull(iso);
        cell.append(time);
        tr.append(cell);
      }
      body.append(tr);
    }
    table.append(heading, head, body);
    const detail = el(
      'p',
      'DAM settles daily (OD+2 business days → +2/3 bank business days). Initial RT posts OD+5 (min 3 business days) and batches onto Thursday weekly invoices. Unsettled losses reduce spendable headroom immediately while unsettled profits clear after OD+5 settlement. Final (OD+55) and True-Up (OD+180) reflect metered adjustments. All amounts are simulated.',
    );
    panel.append(table, detail);

    const queue = ab && Array.isArray(ab.open_settlement_queue) ? ab.open_settlement_queue : [];
    if (queue.length > 0) {
      const det = document.createElement('details');
      det.className = 'settlement-pipeline';
      const sum = document.createElement('summary');
      const left = el(
        'span',
        `Cash & settlement pipeline · ${queue.length} open delivery ${queue.length === 1 ? 'day' : 'days'}`,
      );
      const transitVal = finite(ab.cash_in_transit_usd) ?? 0;
      const damT = finite(ab.dam_in_transit_usd) ?? 0;
      const rtmT = (finite(ab.rtm_invoiced_pending_usd) ?? 0) + (finite(ab.rtm_pre_rtmis_usd) ?? 0);
      const intraT = finite(ab.intraday_unsettled_usd) ?? 0;
      const parts = [
        `In transit ${fmtSignedUsd(transitVal)}`,
        `DAM ${fmtSignedUsd(damT)}`,
        `RTM ${fmtSignedUsd(rtmT)}`,
      ];
      if (Math.abs(intraT) >= 0.01) parts.push(`Intraday ${fmtSignedUsd(intraT)}`);
      sum.append(left, el('span', parts.join(' · '), 'settlement-pipeline-meta'));
      det.append(sum);

      const wrap = el('div', null, 'settlement-pipeline-wrap');
      const ptbl = el('table', null, 'settlement-pipeline-table');
      const phead = el('thead');
      const phr = el('tr');
      for (const col of ['Delivery Day', 'DAM Leg', 'DAM Cash', 'RTM Leg', 'Initial RT (OD+5)', 'Thu Inv → Cash', 'Net P&L', 'Order Lockup']) {
        const th = el('th', col);
        th.scope = 'col';
        phr.append(th);
      }
      phead.append(phr);
      const pbody = el('tbody');
      for (const item of queue) {
        const tr = el('tr');
        tr.append(el('th', fmtDayShort(item.operating_day)));

        const tdDam = document.createElement('td');
        const damTxt =
          finite(item.da_cashflow_usd) !== null
            ? fmtSignedUsd(item.da_cashflow_usd)
            : item.disclosure_pending
              ? 'Sealed '
              : '—';
        tdDam.append(document.createTextNode(damTxt));
        const [daLbl, daCls] = publicSettlementBadge(item.da_status);
        tdDam.append(el('span', daLbl, `settle-pill ${daCls}`.trim()));
        tr.append(tdDam);

        tr.append(el('td', item.da_cash_date ? fmtDayShort(item.da_cash_date) : '—'));

        const tdRt = document.createElement('td');
        const rtTxt =
          finite(item.rt_cashflow_usd) !== null
            ? fmtSignedUsd(item.rt_cashflow_usd)
            : item.disclosure_pending
              ? 'Sealed '
              : '—';
        tdRt.append(document.createTextNode(rtTxt));
        const [rtLbl, rtCls] = publicSettlementBadge(item.rt_status);
        tdRt.append(el('span', rtLbl, `settle-pill ${rtCls}`.trim()));
        tr.append(tdRt);

        tr.append(el('td', item.rtmis_post_date ? fmtDayShort(item.rtmis_post_date) : '—'));
        tr.append(
          el(
            'td',
            item.rt_invoice_date && item.rt_cash_date
              ? `${fmtDayShort(item.rt_invoice_date)} → ${fmtDayShort(item.rt_cash_date)}`
              : '—',
          ),
        );
        const netCls = finite(item.net_pnl_usd) !== null ? toneClass(item.net_pnl_usd) : '';
        tr.append(
          el(
            'td',
            finite(item.net_pnl_usd) !== null ? fmtSignedUsd(item.net_pnl_usd) : item.disclosure_pending ? 'Pending RT' : '—',
            netCls,
          ),
        );
        const lockTxt =
          finite(item.credit_lockup_usd) === null
            ? item.disclosure_pending
              ? 'Sealed'
              : '—'
            : finite(item.credit_lockup_usd) > 0
              ? fmtUsd(item.credit_lockup_usd)
              : '$0.00';
        tr.append(el('td', lockTxt));
        pbody.append(tr);
      }
      ptbl.append(phead, pbody);
      wrap.append(ptbl);
      det.append(wrap);
      panel.append(det);
    }
    grid.append(panel);
  }

  /** Ensure `#model-how-it-works` exists inside `#model-ercot-panel` right above the disclosure note. */
  function ensureHowItWorksEl() {
    let node = $('model-how-it-works');
    if (node) return node;
    const panel = $('model-ercot-panel');
    if (!panel) return null;
    node = el('p', null, 'public-model-explainer');
    node.id = 'model-how-it-works';
    const note = $('model-ercot-note');
    if (note && note.parentNode === panel) panel.insertBefore(node, note);
    else panel.append(node);
    return node;
  }

  /** Render the sleek 3-card Account & Capital summary plus the 1-line model explainer. */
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

    const isPendingRt =
      cr.stage === 'DAM_CLEARED' || cr.stage === 'PRE_DAM_PENDING' || cr.stage === 'PRE_DAM_LOCKED';
    const isCreditSealed = Boolean(cr.disclosure_pending) || finite(cr.dam_credit_4410_usd) === null;
    const utilPct = finite(cr.util_working_pct);
    const colTone = !cr.active || utilPct === null ? '' : utilPct >= 80 ? 'negative' : utilPct >= 50 ? 'ev' : 'positive';
    const point = series.find((item) => item.day === state.day);
    const actual = point?.cum_actual_usd;
    const pct = returnPct(actual, cr.total_posted_usd);
    const workingPct = returnPct(actual, cr.working_collateral_usd);
    const rocMain = !cr.active
      ? '—'
      : cr.stage === 'PRE_DAM_LOCKED'
        ? 'Sealed (<10:00 CT)'
        : isPendingRt
          ? 'Pending RT'
          : fmtPct(pct, 3);
    const rocSub = !cr.active
      ? 'No open exposure on inactive day'
      : cr.stage === 'PRE_DAM_LOCKED'
        ? 'Order figures unlock publicly after ERCOT’s 10:00 AM CT DAM deadline'
        : isPendingRt
          ? finite(pack.book?.expected_usd) !== null
            ? `Expected for this day ${fmtPct(returnPct(pack.book?.expected_usd, cr.total_posted_usd), 3)}`
            : 'Sealed until operating hours settle in Real-Time'
          : `${fmtPct(workingPct, 3)} on working capital${cr.stage === 'INTRADAY_LIVE' ? ' · Partial RT' : ''}`;

    const ab = cr.account_balance || null;
    const unsettledCash = finite(cr.pending_completed_usd);
    const cash = finite(cr.modeled_cash_through_day_usd);
    const baseAccount = finite(ab && ab.posted_cash_balance_usd) ?? finite(cr.tcl_usd) ?? finite(cr.total_posted_usd) ?? 500000;
    const iaAmount = finite(cr.independent_amount_usd) ?? 200000;
    const workingNow = finite(cr.working_collateral_usd) ?? Math.max(0, baseAccount - iaAmount);
    const count = cr.pending_complete_days;
    const unsetLoss = finite(ab && ab.unsettled_loss_haircut_usd) ?? 0;
    const unsetGain = finite(ab && ab.unsettled_locked_gain_usd) ?? 0;
    const asymNote = ab
      ? (unsetLoss < -0.005
        ? `${fmtSignedUsd(unsetLoss)} unsettled loss deducted now`
        : unsetGain > 0.005
          ? `+${fmtUsd(unsetGain)} unsettled profit awaiting OD+5`
          : 'No unsettled balance')
      : null;
    const lagDetail = ab
      ? `MTM ${fmtUsd(ab.mtm_equity_usd)} · OD+5 settled ${fmtUsd(ab.settled_equity_od5_usd)} · ${asymNote}`
      : (unsettledCash !== null && count > 0
        ? `${fmtSignedUsd(unsettledCash)} pending from ${count} delivery ${count === 1 ? 'day' : 'days'}`
        : cash !== null && Math.abs(cash) >= 0.01
          ? `${fmtSignedUsd(cash)} modeled cash`
          : cr.active
            ? 'No completed cash flow'
            : 'Inactive');

    const reserveUsage = finite(cr.tpea_usd) ?? finite(cr.dam_credit_4410_usd);
    const acldPreDam = finite(cr.acld_pre_dam_usd);
    const acldHeadroom = finite(cr.acld_post_dam_usd);
    const headroomVal = ab
      ? (acldHeadroom !== null ? fmtUsd(acldHeadroom) : acldPreDam !== null ? fmtUsd(acldPreDam) : 'Sealed')
      : (reserveUsage !== null ? fmtUsd(reserveUsage) : 'Sealed');
    const headroomSub = ab
      ? (!cr.active
        ? `No active paper orders · ${fmtUsd(reserveUsage)} minimum exposure floor`
        : isCreditSealed
          ? (acldPreDam !== null
            ? `Pre-DAM headroom after $200k IA & ${fmtUsd(reserveUsage)} prior exposure · Order lockup sealed until settlement`
            : 'Order credit lockup sealed until open operating hours settle in Real-Time')
          : `After $200k IA, ${fmtUsd(reserveUsage)} exposure, ${fmtUsd(cr.aclirf_buffer_usd || 0)} buffer & ${fmtUsd(cr.dam_credit_4410_usd || 0)} orders (${(utilPct ?? 0).toFixed(2)}% working)`)
      : (cr.active
        ? (isCreditSealed
          ? 'Order reserve usage sealed until Real-Time settlement'
          : `${(utilPct ?? 0).toFixed(2)}% of working capital${acldHeadroom !== null ? ` · ${fmtUsd(acldHeadroom)} headroom` : ''}`)
        : 'No active paper orders');
    const isReplayDay = pack?.regime === 'out_of_sample_replay';
    const cards = [
      {
        label: ab ? 'Modeled Cash Balance (§9)' : '$500,000 Modeled Account',
        value: fmtUsd(baseAccount),
        sub: ab
          ? lagDetail
          : `${fmtUsd(iaAmount)} reserve base · ${fmtUsd(workingNow)} working · ${lagDetail}`,
        tone: unsetLoss < -0.005 ? 'negative' : '',
      },
      {
        label: ab ? (isCreditSealed && acldPreDam !== null ? 'Pre-DAM Headroom (ACLD)' : 'Spendable Headroom (ACLD)') : 'Estimated Reserve Usage',
        value: headroomVal,
        sub: headroomSub,
        tone: unsetLoss < -0.005 ? 'negative' : colTone,
      },
      {
        label: isPendingRt
          ? 'Paper Return · Daily'
          : isReplayDay
            ? 'Paper Return · Replay'
            : 'Paper Return',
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

    const explainerEl = ensureHowItWorksEl();
    if (explainerEl) {
      if (activeModel.how_it_works) {
        explainerEl.hidden = false;
        explainerEl.replaceChildren(
          el('span', `How ${activeModel.name} works`, 'public-model-explainer-label'),
          el('span', activeModel.how_it_works, 'public-model-explainer-text'),
        );
      } else {
        explainerEl.hidden = true;
      }
    }

    if (noteEl) {
      noteEl.hidden = false;
      noteEl.textContent =
        'Paper results assume fills at published prices. Funding, market impact and account charges are excluded.';
    }
  }

  /** Render either the hourly 4-instrument chart or the cumulative replay/live chart. */
  function renderChart() {
    const titleEl = $('model-profile-title');
    const axisLabel = $('model-chart-axis-label');
    if (state.chartMode === 'cumulative') {
      titleEl.textContent = activeModel.is_live
        ? 'Cumulative paper P&L · Replay and prospective'
        : 'Cumulative paper P&L · Out-of-sample replay';
      axisLabel.textContent = 'Delivery date · Click any day to inspect';
      drawCumulativeChart();
    } else {
      const inst = INSTRUMENT_BY_ID[state.sleeve];
      const suffix = inst ? ` · ${inst.label}` : '';
      titleEl.textContent = `Hourly expected vs actual P&L${suffix}`;
      axisLabel.textContent = 'Central time · Select an hour to filter results';
      drawHourlyChart();
    }
  }

  /**
   * Draw the 24-hour stacked forecast columns across all active financial instruments,
   * overlaid with horizontal white actual-P&L bars only on hours with observed RT prices.
   */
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
        `${activeModel.name} was not active on ${fmtDayFull(state.day)} (prospective paper tracking starts ${fmtDayFull(activeModel.live_start_day)}; zero retrospective backfill).`,
        'empty',
      );
      msg.style.padding = '72px 20px';
      msg.style.textAlign = 'center';
      msg.style.color = '#b2ada6';
      box.append(msg);
      return;
    }

    if (isFullySealedDay(pack)) {
      const locked = isLockedPre10am(pack);
      const sha = dayCommitmentSha(pack);
      const card = el('div', null, 'public-sealed-chart');
      card.style.cssText =
        'padding:44px 20px;text-align:center;color:#d6d1ca;display:flex;flex-direction:column;align-items:center;gap:8px;';
      const headline = el(
        'strong',
        locked
          ? `${activeModel.name} · Pre-10:00 AM CT Trade Blackout`
          : `${activeModel.name} · Sealed Until Real-Time Settlement`,
      );
      headline.style.cssText = 'font-size:15px;color:#f6efe6;letter-spacing:.01em;';
      const detail = el(
        'p',
        locked
          ? `Pre-cutoff paper orders for ${fmtDayFull(state.day)} are cryptographically committed before 09:30 AM CT and stay sealed publicly until ERCOT’s 10:00 AM CT Day-Ahead submission deadline, after which all hourly forecasts publish openly.`
          : `Pre-cutoff paper orders for ${fmtDayFull(state.day)} cleared the 09:30 AM CT commitment lock (${STAGE_LABEL[pack.stage] || pack.stage}).`,
      );
      detail.style.cssText = 'margin:0;max-width:560px;font-size:13px;line-height:1.5;color:#b2ada6;';
      card.append(headline, detail);
      if (sha) {
        const badge = el('span', `Pre-09:30 CT Commitment SHA-256: ${sha.slice(0, 16)}… · 6/6 gates PASS`);
        badge.style.cssText =
          'margin-top:4px;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:11.5px;padding:4px 10px;border-radius:999px;background:#ffffff10;border:1px solid #ffffff1c;color:#f6c876;';
        card.append(badge);
      }
      box.append(card);
      legend.append(
        el(
          'span',
          locked
            ? 'Public disclosure gate: zero trade figures before 10:00 AM CT · Inspect Verification receipts for SHA-256 hash'
            : 'Public disclosure shield: hourly figures unlock progressively as ERCOT Real-Time intervals settle',
          'paper-basis-key',
        ),
      );
      return;
    }

    const w = Math.max(300, box.clientWidth || 720);
    const h = Math.max(200, box.clientHeight || 224);
    const pad = { l: 52, r: 14, t: 14, b: 28 };
    const pw = w - pad.l - pad.r;
    const ph = h - pad.t - pad.b;

    const selectedInst = INSTRUMENT_BY_ID[state.sleeve] || null;
    const legs = selectedInst ? [selectedInst] : INSTRUMENTS;
    const amounts = hourly.map((r) => {
      const sealed = Boolean(r.disclosure_pending);
      return {
        sealed,
        forecast: sealed
          ? []
          : legs.map((inst) => ({
              name: inst.shortLabel,
              fill: inst.color,
              val: finite(r[`${inst.prefix}_exp_usd`]) || 0,
            })),
        expected: sealed ? null : rowExp(r, state.sleeve),
        actual: sealed ? null : rowActual(r, state.sleeve),
      };
    });

    const marked = amounts.map((v, i) => (v.sealed || v.actual === null ? -1 : i)).filter((i) => i >= 0);
    const last = marked.at(-1);
    const focus = state.hour !== null && Number.isInteger(state.hour) ? state.hour : last;
    const actualColor = (v) => (v < 0 ? COLORS.neg : v > 0 ? COLORS.pos : '#f2eee7');

    const min = Math.min(
      0,
      ...amounts.flatMap(({ sealed, forecast, actual }) =>
        sealed
          ? [0]
          : [
              actual ?? 0,
              forecast.reduce((sum, x) => sum + Math.min(0, x.val), 0),
            ],
      ),
    );
    const max = Math.max(
      0,
      ...amounts.flatMap(({ sealed, forecast, actual }) =>
        sealed
          ? [0]
          : [
              actual ?? 0,
              forecast.reduce((sum, x) => sum + Math.max(0, x.val), 0),
            ],
      ),
    );
    const raw = (max - min || 4) / 4;
    const unit = Math.pow(10, Math.floor(Math.log10(raw)));
    const step = ([1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10].find((v) => v * unit >= raw) || 10) * unit;
    const bottom = Math.floor(min / step);
    const top = max === min ? 4 : Math.ceil(max / step);
    const yPos = (v) => pad.t + ((top - v / step) * ph) / (top - bottom);
    const stepX = pw / 24;

    const svg = svgEl('svg', {
      viewBox: `0 0 ${w} ${h}`,
      role: 'img',
      'aria-label':
        'Hourly expected P&L by financial instrument. Horizontal white bars show actual paper P&L from published real-time prices.',
    });

    const tickPrice = new Intl.NumberFormat('en-US', {
      maximumFractionDigits: Math.max(0, Math.min(3, 1 - Math.floor(Math.log10(step)))),
      notation: Math.max(max, -min) >= 1000 ? 'compact' : 'standard',
    });
    for (let t = bottom; t <= top; t++) {
      const y = yPos(t * step);
      svg.append(
        svgEl('line', {
          x1: pad.l,
          x2: w - pad.r,
          y1: y,
          y2: y,
          'data-axis-usd': t * step,
          stroke: t ? '#363238' : '#776d66',
          'stroke-width': t ? 1 : 1.3,
        }),
      );
      svg.append(
        svgEl(
          'text',
          { x: pad.l - 7, y: y + 4, 'text-anchor': 'end' },
          (t < 0 ? '−$' : '$') + tickPrice.format(Math.abs(t) * step),
        ),
      );
    }

    const labels = axisLabels(24, stepX, 24, state.hour);
    const barW = Math.min(26, stepX * 0.64);
    const actualW = Math.min(32, stepX * 0.82);
    const actualH = stepX < 14 ? 2.7 : 3.2;

    for (let i = 0; i < hourly.length; i++) {
      const row = hourly[i];
      const { sealed, forecast, expected, actual } = amounts[i];
      const cx = pad.l + stepX * (i + 0.5);
      const isSelected = state.hour === i;
      const hrHasRt = !sealed && actual !== null;
      const bx = cx - barW / 2;

      if (sealed) {
        svg.append(
          svgEl('rect', {
            x: pad.l + stepX * i + 1,
            y: pad.t,
            width: Math.max(2, stepX - 2),
            height: ph,
            fill: isSelected ? '#f6c8761c' : '#ffffff08',
            stroke: '#5c585366',
            'stroke-width': 0.75,
            'stroke-dasharray': '3 3',
            rx: 2,
            'data-sealed': 'true',
            'data-hour': i,
          }),
        );
      } else if (isSelected || (i === last && state.hour === null)) {
        svg.append(
          svgEl('rect', {
            x: pad.l + stepX * i,
            y: pad.t,
            width: stepX,
            height: ph,
            fill: isSelected ? '#f6c87620' : '#fff7dc0a',
            rx: 3,
          }),
        );
      }

      let up = 0;
      let down = 0;
      for (const { name, fill, val } of forecast) {
        if (Math.abs(val) < 0.005) continue;
        const y1 = yPos(val > 0 ? up : down);
        if (val > 0) up += val;
        else down += val;
        const y2 = yPos(val > 0 ? up : down);
        const bar = svgEl('rect', {
          x: bx,
          y: val > 0 ? Math.min(y2, y1 - 1.25) : y1,
          width: barW,
          height: Math.max(1.25, Math.abs(y2 - y1)),
          rx: Math.min(2, barW / 4),
          fill,
          'fill-opacity': 0.68,
          stroke: fill,
          'stroke-width': 0.75,
          'stroke-opacity': 0.88,
          'stroke-dasharray': '2.5 2',
          'data-basis': 'forecast',
          'data-hour': i,
          'data-usd': val,
          'data-product': name,
        });
        bar.append(svgEl('title', {}, `${fmtHourTick(i)} · ${name} expected ${fmtSignedUsd(val)}`));
        svg.append(bar);
      }

      if (hrHasRt) {
        // Draw the observed paper marker last so it stays visible over stacked forecast columns.
        const bar = svgEl('rect', {
          x: cx - actualW / 2,
          y: yPos(actual) - actualH / 2,
          width: actualW,
          height: actualH,
          rx: 0.7,
          fill: '#ffffff',
          stroke: '#141316',
          'stroke-width': 2,
          'paint-order': 'stroke',
          'data-basis': 'paper',
          'data-series': 'actual',
          'data-hour': i,
          'data-usd': actual,
        });
        bar.append(svgEl('title', {}, `${fmtHourTick(i)} · Actual P&L ${fmtSignedUsd(actual)}`));
        svg.append(bar);
      }

      if (labels.has(i)) {
        svg.append(
          svgEl(
            'text',
            { x: cx, y: h - 8, 'text-anchor': 'middle', class: isSelected ? 'selected-tick' : '' },
            fmtHourTick(i),
          ),
        );
      }

      const hit = svgEl('rect', {
        x: pad.l + stepX * i,
        y: pad.t,
        width: stepX,
        height: ph,
        fill: 'transparent',
        style: 'cursor:pointer',
        'data-inspect-hour': i,
        'aria-label': sealed
          ? `${fmtHourRangeHe(i)} · Sealed until Real-Time settlement`
          : `${fmtHourRangeHe(i)} · Expected ${fmtSignedUsd(expected)} · Actual ${hrHasRt ? fmtSignedUsd(actual) : 'pending RT'}`,
      });
      hit.addEventListener('mouseenter', () => {
        tip.hidden = false;
        if (sealed) {
          tip.replaceChildren(
            el('strong', `${fmtHourRangeHe(row.hour)} CT · Sealed until RT`),
            el('div', 'Hourly MW, direction, and P&L unlock once Real-Time settlement completes.'),
          );
          tip.style.left = `${Math.max(6, Math.min(w - tip.offsetWidth - 6, cx - tip.offsetWidth / 2))}px`;
          tip.style.top = '18px';
          return;
        }
        const isMissedHr = row.stage === 'SETTLED' && (row.n_cleared || 0) === 0;
        const status = hrHasRt
          ? STAGE_LABEL[row.stage] || row.stage
          : isMissedHr
            ? 'No cleared fill'
            : row.stage === 'PRE_DAM_PENDING'
              ? 'Before DAM'
              : 'Pending RT';
        const lines = [
          el('strong', `${fmtHourRangeHe(row.hour)} CT · ${status}`),
          el('div', `Expected ${fmtSignedUsd(expected)}`),
          el('div', `Actual P&L ${hrHasRt ? fmtSignedUsd(actual) : isMissedHr ? '$0.00 (no fill)' : 'pending RT'}`),
        ];
        if (!selectedInst) {
          for (const inst of INSTRUMENTS) {
            const result = row[`${inst.prefix}_has_rt`] ? finite(row[`${inst.prefix}_actual_usd`]) : null;
            const exp = finite(row[`${inst.prefix}_exp_usd`]) || 0;
            const mw = finite(row[`${inst.prefix}_mw`]) || 0;
            if (result === null && Math.abs(exp) < 0.005 && mw <= 0) continue;
            lines.push(
              el('div', `${inst.shortLabel} · ${fmtSignedUsd(exp)} / ${result === null ? 'Pending' : fmtSignedUsd(result)}`),
            );
          }
        }
        lines.push(el('div', `Whole book · ${row.n_cleared}/${row.n_orders} cleared in simulation`));
        tip.replaceChildren(...lines);
        tip.style.left = `${Math.max(6, Math.min(w - tip.offsetWidth - 6, cx - tip.offsetWidth / 2))}px`;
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

    // Legend: show only the active instrument(s) with activity on this day so the chart stays uncluttered.
    const sleeves = pack.book?.sleeves || {};
    const legendLegs = selectedInst
      ? [selectedInst]
      : INSTRUMENTS.filter((inst) => {
          const sl = sleeves[inst.id];
          if (sl && ((sl.n_orders || 0) > 0 || Math.abs(finite(sl.expected_usd) || 0) >= 0.005)) {
            return true;
          }
          return hourly.some(
            (r) =>
              !r.disclosure_pending &&
              ((finite(r[`${inst.prefix}_mw`]) || 0) > 0 || Math.abs(finite(r[`${inst.prefix}_exp_usd`]) || 0) >= 0.005),
          );
        });
    const visibleLegs = legendLegs.length ? legendLegs : INSTRUMENTS.slice(0, 3);

    const addKey = (name, color, cls) => {
      const sp = el('span');
      const sw = document.createElement('i');
      sw.style.setProperty('--key', color);
      sw.className = cls;
      sp.append(sw, document.createTextNode(name));
      legend.append(sp);
    };
    for (const inst of visibleLegs) addKey(inst.shortLabel, inst.color, 'fc-expected');
    addKey('Actual P&L', '#ffffff', 'fc-actual');
    const nSealed = sealedHourCount(pack);
    if (nSealed > 0) addKey(`Sealed (${nSealed}h)`, '#776d66', 'fc-expected');

    const status = el('span', undefined, 'paper-basis-key');
    if (focus != null && amounts[focus]) {
      const r = amounts[focus];
      if (r.sealed) {
        status.append(el('span', `${fmtHourRangeHe(focus)} CT`), el('b', 'Sealed until RT settlement'));
      } else {
        const value = el('b', 'Actual ' + (r.actual === null ? 'pending RT' : fmtSignedUsd(r.actual)));
        if (r.actual !== null) value.style.color = actualColor(r.actual);
        status.append(el('span', `${fmtHourRangeHe(focus)} CT`), el('span', `Expected ${fmtSignedUsd(r.expected)}`), value);
      }
    } else {
      status.textContent = 'Expected P&L · Awaiting real-time prices';
    }
    legend.append(status);
  }

  /**
   * Draw the cumulative P&L curve keeping offline replay and prospective live paper strictly
   * separated (never interpolating across inactive calendar gaps).
   */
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
    const pad = { l: 58, r: 24, t: 16, b: 28 };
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
    const svg = svgEl('svg', { viewBox: `0 0 ${w} ${h}`, role: 'img', 'aria-label': 'Cumulative Expected vs Paper P&L' });

    const tickFmt = new Intl.NumberFormat('en-US', {
      maximumFractionDigits: 1,
      notation: Math.max(Math.abs(yMax), Math.abs(yMin)) >= 1000 ? 'compact' : 'standard',
    });
    for (let t = 0; t <= 4; t++) {
      const tv = yMin + ((yMax - yMin) * t) / 4;
      const y = yPos(tv);
      svg.append(svgEl('line', { x1: pad.l, x2: w - pad.r, y1: y, y2: y, stroke: '#2c2a2e', 'stroke-width': 1 }));
      svg.append(
        svgEl(
          'text',
          { x: pad.l - 7, y: y + 4, 'text-anchor': 'end' },
          (tv < -0.5 ? '−$' : '$') + tickFmt.format(Math.abs(Math.round(tv))),
        ),
      );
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
    const labels = axisLabels(series.length, stepX, 50, series.findIndex((pt) => pt.day === state.day));
    const hasLivePoints = series.some((pt) => pt.regime === 'prospective_live' && pt.available);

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
        svg.append(
          svgEl(
            'text',
            { x: cx, y: h - 8, 'text-anchor': 'middle', class: isSelected ? 'selected-tick' : '' },
            fmtDayShort(pt.day),
          ),
        );
      }
      const hit = svgEl('rect', {
        x: Math.max(pad.l, cx - stepX / 2),
        y: pad.t,
        width: Math.max(12, stepX),
        height: ph,
        fill: 'transparent',
        style: 'cursor:pointer',
      });
      hit.addEventListener('mouseenter', () => {
        tip.hidden = false;
        const regLbl =
          pt.regime === 'prospective_live'
            ? 'Prospective Paper'
            : pt.regime === 'out_of_sample_replay'
              ? 'OOS Replay (offline)'
              : 'Not active';
        if (pt.available) {
          if (pt.disclosure_pending && finite(pt.expected_usd) === null) {
            const sealedLbl =
              pt.stage === 'PRE_DAM_LOCKED'
                ? 'Sealed until 10:00 AM CT (ERCOT DAM deadline)'
                : 'Committed pre-09:30 CT · Sealed until RT settlement';
            tip.replaceChildren(
              el('strong', `${fmtDayFull(pt.day)} · ${regLbl}`),
              el('div', sealedLbl),
              el(
                'div',
                `Cumulative paper total ${finite(pt.cum_actual_usd) !== null ? fmtSignedUsd(pt.cum_actual_usd) : 'Pending RT'}`,
              ),
            );
          } else {
            const actDayStr = pt.has_rt ? fmtSignedUsd(pt.actual_usd) : 'Pending RT';
            const actCumStr = pt.has_rt && finite(pt.cum_actual_usd) !== null ? fmtSignedUsd(pt.cum_actual_usd) : 'Pending RT';
            const volStr =
              finite(pt.n_orders) !== null
                ? `Cleared: ${pt.cleared_orders}/${pt.n_orders} · MW: ${mwFmt.format(pt.total_mw || 0)}`
                : `Settled MW: ${mwFmt.format(pt.total_mw || 0)}`;
            tip.replaceChildren(
              el('strong', `${fmtDayFull(pt.day)} · ${regLbl}`),
              el('div', `Daily forecast ${fmtSignedUsd(pt.expected_usd)} · Paper result ${actDayStr}`),
              el('div', `Cumulative forecast ${fmtSignedUsd(pt.cum_exp_usd)} · Paper total ${actCumStr}`),
              el('div', volStr),
            );
          }
        } else {
          tip.replaceChildren(
            el('strong', `${fmtDayFull(pt.day)} · ${regLbl}`),
            el('div', `Live paper record starts ${fmtDayShort(activeModel.live_start_day)} (zero backfill).`),
          );
        }
        tip.style.left = `${Math.min(Math.max(12, cx - 125), Math.max(12, w - 260))}px`;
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
    addLine('Replay paper', COLORS.replay, 'line');
    if (hasLivePoints) addLine('Prospective paper', COLORS.live, 'line');
    addLine('Expected P&L', COLORS.expLine, 'dashed');
    if (!hasLivePoints) {
      const note = el('span', `Live starts ${fmtDayShort(activeModel.live_start_day)}`, 'paper-basis-key');
      legend.append(note);
    }
  }

  /**
   * Return true only on the multi-tab Public Site where Hourly Auction (`#auction-view`) is present.
   * Remains false in standalone `ERCOT_Model_Showcase.html`, which omits `#auction-view` and stays plain text.
   */
  function canOpenPublicAuction() {
    return (
      Boolean(window.ERCOT_PUBLIC_SITE) &&
      (typeof window.ERCOT_OPEN_AUCTION === 'function' || Boolean($('auction-view')))
    );
  }

  /**
   * Jump from the Public Trading System tab to the Public Hourly Auction tab (`#auction`)
   * in `DA vs RT` compare mode at the requested operating date, settlement point, and delivery hour.
   */
  function openInPublicAuction({ day, point = '', hour = null, series = 'compare' } = {}) {
    if (!window.ERCOT_PUBLIC_SITE) return;
    const targetDay = day || state.day || '';
    const cleanPoint = point ? String(point).trim() : '';
    const cleanHour =
      hour !== null && hour !== undefined && hour !== '' && Number.isFinite(Number(hour))
        ? Math.floor(Number(hour))
        : null;
    if (typeof window.ERCOT_OPEN_AUCTION === 'function') {
      window.ERCOT_OPEN_AUCTION({
        day: targetDay,
        point: cleanPoint,
        hour: cleanHour,
        series: series || 'compare',
      });
      return;
    }
    const params = new URLSearchParams();
    if (targetDay) params.set('day', targetDay);
    if (cleanPoint) params.set('point', cleanPoint);
    if (cleanHour !== null && cleanHour >= 0 && cleanHour <= 23) {
      params.set('hour', String(cleanHour + 1).padStart(2, '0'));
    }
    params.set('series', series || 'compare');
    location.hash = `#auction?${params.toString()}`;
  }

  /**
   * Resolve the 0-indexed delivery hour (`0..23`) for a location or category click-through.
   * Prefers the active hour filter, then the first `HE XX` in `hours_summary`, then the first active
   * hour for that instrument (or the day's book) in `pack.hourly`.
   */
  function resolveFirstActiveHour(row, pack) {
    if (state.hour !== null && Number.isInteger(state.hour) && state.hour >= 0 && state.hour <= 23) {
      return state.hour;
    }
    const summaryText = String(row?.hours_summary || '');
    const heMatch = /\bHE\s*(\d{1,2})\b/i.exec(summaryText);
    if (heMatch) {
      const heNum = parseInt(heMatch[1], 10);
      if (heNum >= 1 && heNum <= 24) return heNum - 1;
    }
    const hourly = (pack && Array.isArray(pack.hourly) && pack.hourly) || [];
    const inst = row?.sleeve ? INSTRUMENT_BY_ID[row.sleeve] : null;
    if (inst) {
      const firstInst = hourly.find((h) => (finite(h[`${inst.prefix}_mw`]) || 0) > 0);
      if (firstInst && Number.isInteger(firstInst.hour)) return firstInst.hour;
    }
    const firstAny = hourly.find((h) => (h.n_orders || 0) > 0);
    return firstAny && Number.isInteger(firstAny.hour) ? firstAny.hour : null;
  }

  /** Build a clickable `.inst-jump-btn` button for Public Trading System -> Hourly Auction drill-downs. */
  function makeAuctionJumpButton({ day, point = '', hour = null, title, labelNode, codeText = '', extraClass = '' }) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = extraClass ? `inst-jump-btn ${extraClass}` : 'inst-jump-btn';
    btn.dataset.day = day || '';
    btn.dataset.point = point || '';
    if (hour !== null && hour !== undefined && Number.isInteger(hour)) {
      btn.dataset.hour = String(hour);
    }
    btn.title = title;

    const arrow = el('span', '↗', 'inst-jump-arrow');
    arrow.setAttribute('aria-hidden', 'true');

    if (codeText) {
      const wrap = document.createElement('span');
      const topLine = el('span', null, 'inst-jump-top');
      topLine.append(labelNode, document.createTextNode(' '), arrow);
      wrap.append(topLine, el('small', codeText));
      btn.append(wrap);
    } else {
      btn.append(labelNode, arrow);
    }

    btn.addEventListener('click', () => {
      openInPublicAuction({ day, point, hour, series: 'compare' });
    });
    return btn;
  }

  // --- Bottom detail tables (Hourly breakdown / Instrument mix / Verification receipts) ---

  const LOCATION_COLS = [
    { key: 'name', label: 'Location / Product', align: 'left' },
    { key: 'type', label: 'Type', align: 'left' },
    { key: 'instrument', label: 'Instrument', align: 'left' },
    { key: 'n_hours', label: 'Active Hours', align: 'left' },
    { key: 'mw', label: 'MW (Clr / Sub)' },
    { key: 'expected_usd', label: 'Expected $' },
    { key: 'actual_usd', label: 'Paper $' },
  ];

  const CATEGORY_MIX_COLS = [
    { key: 'name', label: 'Instrument', align: 'left' },
    { key: 'n_hours', label: 'Active Window', align: 'left' },
    { key: 'cleared_orders', label: 'Cleared / Orders' },
    { key: 'mw', label: 'MW (Clr / Sub)' },
    { key: 'expected_usd', label: 'Expected $' },
    { key: 'actual_usd', label: 'Paper $' },
  ];

  /** Build a sortable table header row for the given column specification. */
  function buildSortableHead(cols, activeCol, sortAsc, onSort) {
    const trHead = document.createElement('tr');
    for (const col of cols) {
      const th = document.createElement('th');
      th.scope = 'col';
      if (col.align === 'left') th.className = 'left-align';
      if (activeCol === col.key) th.setAttribute('aria-sort', sortAsc ? 'ascending' : 'descending');
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.append(document.createTextNode(col.label));
      const ico = svgEl('svg', { 'aria-hidden': 'true', class: 'icon' });
      ico.append(svgEl('use', { href: '#ic-sort' }));
      btn.append(ico);
      btn.addEventListener('click', () => onSort(col));
      th.append(btn);
      trHead.append(th);
    }
    return trHead;
  }

  /** Sort rows cleanly without mutating the source array, keeping nulls last. */
  function sortRows(rows, colKey, asc, tieBreaker) {
    const dir = asc ? 1 : -1;
    return [...rows].sort((a, b) => {
      const va = a[colKey];
      const vb = b[colKey];
      if (va === vb) return tieBreaker(a, b);
      if (va === null || va === undefined) return 1;
      if (vb === null || vb === undefined) return -1;
      if (typeof va === 'number' && typeof vb === 'number') return (va - vb) * dir;
      return String(va || '').localeCompare(String(vb || '')) * dir;
    });
  }

  /** Render the Instrument Mix / Settlement Points tab cleanly for both granular and category-only payloads. */
  function renderInstrumentMixTab(pack, thead, tbody, titleEl, badge, noteEl) {
    const instFilter = INSTRUMENT_BY_ID[state.sleeve] || null;
    const sleeveLbl = instFilter ? ` · ${instFilter.label}` : '';
    const rawLocs = (pack && pack.available && Array.isArray(pack.locations) && pack.locations) || [];
    const isCategoryMode =
      !pack ||
      !pack.available ||
      pack.locations_mode === 'category_mix' ||
      rawLocs.length === 0 ||
      rawLocs.every((loc) => Boolean(loc.is_category_summary) || loc.type === 'Category');

    if (isCategoryMode) {
      titleEl.textContent = `Instrument Mix${sleeveLbl}`;
      const sealedAll = isFullySealedDay(pack);
      const partialDay = isPartialSealedDay(pack);
      const baseRows = sealedAll || partialDay ? rawLocs : rawLocs.length ? rawLocs : buildInstrumentMixRows(pack);
      const filtered = baseRows.filter((loc) => state.sleeve === 'all' || loc.sleeve === state.sleeve);
      const cols = CATEGORY_MIX_COLS;
      thead.replaceChildren(
        buildSortableHead(cols, state.locSortCol, state.locSortAsc, (col) => {
          if (state.locSortCol === col.key) state.locSortAsc = !state.locSortAsc;
          else {
            state.locSortCol = col.key;
            state.locSortAsc = col.align === 'left';
          }
          renderTable();
        }),
      );
      tbody.replaceChildren();

      if (sealedAll) {
        const locked = isLockedPre10am(pack);
        badge.textContent = locked ? 'Sealed until 10:00 AM CT' : 'Sealed until RT settlement';
        const tr = document.createElement('tr');
        const td = el(
          'td',
          locked
            ? `Instrument mix for ${fmtDayFull(state.day)} is sealed publicly prior to ERCOT’s 10:00 AM CT Day-Ahead deadline. Inspect Verification receipts for the pre-09:30 CT SHA-256 hash.`
            : `Instrument mix for ${fmtDayFull(state.day)} unlocks progressively as each operating hour settles in Real-Time. Inspect Verification receipts for the pre-09:30 CT SHA-256 hash.`,
          'model-empty-row',
        );
        td.colSpan = cols.length;
        tr.append(td);
        tbody.append(tr);
        noteEl.textContent =
          'Public disclosure shield: active instrument categories reveal only after ERCOT Real-Time settlement completes.';
        return;
      }

      if (!pack || !pack.available || !filtered.length) {
        badge.textContent = partialDay ? '0 settled instruments yet' : '0 active instruments';
        const tr = document.createElement('tr');
        const td = el(
          'td',
          partialDay
            ? `No settled ${instFilter ? instFilter.label.toLowerCase() : 'instrument'} positions have finalized yet on ${fmtDayFull(state.day)}; remaining hours stay sealed until Real-Time settlement.`
            : `${activeModel.name} was not active on ${fmtDayFull(state.day)}.`,
          'model-empty-row',
        );
        td.colSpan = cols.length;
        tr.append(td);
        tbody.append(tr);
        noteEl.textContent =
          'Displays daily exposure aggregated by financial instrument category for clarity and IP protection.';
        return;
      }

      const sorted = sortRows(filtered, state.locSortCol, state.locSortAsc, (a, b) =>
        String(a.name || '').localeCompare(String(b.name || '')),
      );
      const activeCount = sorted.filter((x) => (x.n_orders || 0) > 0 || (x.mw || 0) > 0).length;
      const totClearedMw = sorted.reduce((acc, x) => acc + (finite(x.cleared_mw) || 0), 0);
      badge.textContent = partialDay
        ? `${activeCount} settled ${activeCount === 1 ? 'instrument' : 'instruments'} · ${mwFmt.format(totClearedMw)} MW · ${sealedHourCount(pack)}h sealed`
        : `${activeCount} active ${activeCount === 1 ? 'instrument' : 'instruments'} · ${mwFmt.format(totClearedMw)} MW cleared`;

      const canJump = canOpenPublicAuction();
      for (const row of sorted) {
        const tr = document.createElement('tr');
        const instMeta = INSTRUMENT_BY_ID[row.sleeve];
        const tagCls = instMeta ? instMeta.tagClass : 'eo';
        const isStandby = !row.disclosure_pending && (row.n_orders || 0) === 0 && (row.mw || 0) === 0;
        const catLabel = row.name || instMeta?.categoryName || row.instrument;

        const tdInst = el('td', null, 'left-align');
        const catPill = el('span', catLabel, `book-tag ${tagCls}`);
        if (canJump) {
          const firstHour = resolveFirstActiveHour(row, pack);
          const heNote = firstHour !== null ? ` · HE ${String(firstHour + 1).padStart(2, '0')}` : '';
          tdInst.append(
            makeAuctionJumpButton({
              day: state.day,
              point: '',
              hour: firstHour,
              title: `Open Hourly Auction · ${state.day}${heNote}`,
              labelNode: catPill,
              extraClass: 'inst-jump-cat',
            }),
          );
        } else {
          tdInst.append(catPill);
        }

        const tdHrs = el(
          'td',
          isStandby ? 'Cash standby' : row.hours_summary || `${row.n_hours || 0}h`,
          isStandby ? 'left-align unreported' : 'left-align',
        );
        const tdOrd = el(
          'td',
          finite(row.n_orders) === null ? 'Settled hrs' : `${row.cleared_orders || 0} / ${row.n_orders || 0}`,
          isStandby || finite(row.n_orders) === null ? 'unreported' : '',
        );
        const tdMw = el(
          'td',
          isStandby ? '0 / 0' : `${mwFmt.format(row.cleared_mw || 0)} / ${mwFmt.format(row.mw || 0)}`,
          isStandby ? 'unreported' : '',
        );
        const tdExp = el('td', isStandby ? '$0.00' : fmtSignedUsd(row.expected_usd), isStandby ? 'unreported' : 'ev-cell');
        const tdAct = isStandby
          ? el('td', '$0.00', 'unreported')
          : row.has_rt && finite(row.actual_usd) !== null
            ? el('td', fmtSignedUsd(row.actual_usd), toneClass(row.actual_usd))
            : el('td', 'Pending RT', 'pending-cell');

        tr.append(tdInst, tdHrs, tdOrd, tdMw, tdExp, tdAct);
        tbody.append(tr);
      }

      noteEl.textContent = partialDay
        ? 'Reflects settled hours only; upcoming operating hours remain sealed until ERCOT Real-Time settlement completes.'
        : 'Aggregated by financial instrument category for clarity and IP protection. Paper results use published ERCOT settlement prices.';
      return;
    }

    // Granular public settlement-point breakdown (Cobalt Dec 9–26).
    titleEl.textContent = `Instrument Mix & Settlement Points${sleeveLbl}`;
    thead.replaceChildren(
      buildSortableHead(LOCATION_COLS, state.locSortCol, state.locSortAsc, (col) => {
        if (state.locSortCol === col.key) state.locSortAsc = !state.locSortAsc;
        else {
          state.locSortCol = col.key;
          state.locSortAsc = col.align === 'left';
        }
        renderTable();
      }),
    );
    tbody.replaceChildren();

    const filtered = rawLocs.filter((loc) => state.sleeve === 'all' || loc.sleeve === state.sleeve);
    if (!filtered.length) {
      badge.textContent = '0 active locations';
      const tr = document.createElement('tr');
      const emptyMsg =
        state.sleeve === 'energy_bid' || state.sleeve === 'congestion_ptp'
          ? `${instFilter.label} held 0 MW cash standby on ${fmtDayFull(state.day)}.`
          : `No active book positions on ${fmtDayFull(state.day)}.`;
      const td = el('td', emptyMsg, 'model-empty-row');
      td.colSpan = LOCATION_COLS.length;
      tr.append(td);
      tbody.append(tr);
      noteEl.textContent =
        'Displays daily portfolio exposure aggregated by ERCOT Hub, Load Zone, Resource Node, and Ancillary Service product.';
      return;
    }

    const locs = sortRows(filtered, state.locSortCol, state.locSortAsc, (a, b) =>
      String(a.code || '').localeCompare(String(b.code || '')),
    );
    const totLocMw = locs.reduce((acc, x) => acc + (x.mw || 0), 0);
    const uniquePts = new Set(locs.map((x) => x.code)).size;
    badge.textContent = `${uniquePts} active ${uniquePts === 1 ? 'location' : 'locations'} · ${mwFmt.format(totLocMw)} MW`;

    const canJump = canOpenPublicAuction();
    for (const loc of locs) {
      const tr = document.createElement('tr');
      const tdName = el('td', null, 'left-align');
      if (canJump) {
        const isAs =
          loc.sleeve === 'as_offer' ||
          loc.type === 'Ancillary Service' ||
          AS_PRODUCTS.has(String(loc.code || '').toUpperCase());
        const isPtp =
          loc.sleeve === 'congestion_ptp' ||
          loc.type === 'PTP Corridor' ||
          String(loc.code || '').includes('->');
        const targetPoint = isAs || isPtp ? '' : String(loc.code || '');
        const firstHour = resolveFirstActiveHour(loc, pack);
        const heNote = firstHour !== null ? ` · HE ${String(firstHour + 1).padStart(2, '0')}` : '';
        const jumpTitle = targetPoint
          ? `Open ${targetPoint} in Hourly Auction · ${state.day}${heNote}`
          : `Open Hourly Auction · ${state.day}${heNote}`;
        const displayCode =
          loc.code && loc.code !== loc.name ? String(loc.code).replace('->', ' → ') : '';
        tdName.append(
          makeAuctionJumpButton({
            day: state.day,
            point: targetPoint,
            hour: firstHour,
            title: jumpTitle,
            labelNode: el('strong', loc.name),
            codeText: displayCode,
          }),
        );
      } else {
        const displayCode = String(loc.code || '').replace('->', ' → ');
        tdName.append(el('strong', loc.name), document.createTextNode(' '), el('small', displayCode, 'unreported'));
      }

      const tdType = el('td', loc.type, 'left-align');
      const tdInst = el('td', null, 'left-align');
      const slCls = INSTRUMENT_BY_ID[loc.sleeve]?.tagClass || 'eo';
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
      'Location totals use simulated awards. Paper results use published real-time prices. Pending hours remain forecasts.';
  }

  /** Render the Verification Receipts tab (pre-cutoff cryptographic commitments). */
  function renderReceiptsTab(pack, thead, tbody, titleEl, badge, noteEl) {
    titleEl.textContent = 'Pre-Cutoff Verification Receipts';
    const receipts = summary.audit_receipts || [];
    const subSum = pack && pack.submission_summary;
    badge.textContent = `${receipts.length} live commitment ${receipts.length === 1 ? 'receipt' : 'receipts'}`;

    const trH = document.createElement('tr');
    for (const [lbl, left] of [
      ['Operating Day', true],
      ['Verification Scope', true],
      ['Locked (UTC)', true],
      ['Orders · MW', false],
      ['Est. Reserve', false],
      ['Checks', true],
      ['Commitment SHA-256', true],
    ]) {
      const th = el('th', lbl, left ? 'left-align' : '');
      th.scope = 'col';
      trH.append(th);
    }
    thead.replaceChildren(trH);
    tbody.replaceChildren();

    if (subSum && (subSum.partitions || []).length) {
      const locked = isLockedPre10am(pack);
      for (const p of subSum.partitions) {
        const tr = document.createElement('tr');
        const isSealedPart = Boolean(p.disclosure_pending) || finite(p.n_offers) === null;
        const sizeNote = finite(p.bytes) !== null && p.bytes > 0 ? ` (${(p.bytes / 1024).toFixed(1)} KB)` : '';
        tr.append(
          el('td', fmtDayFull(state.day), 'left-align'),
          el('td', `${p.partition}${sizeNote}`, 'left-align'),
          el('td', pack.lock_timestamp_utc ? pack.lock_timestamp_utc.slice(0, 19).replace('T', ' ') : 'Pre-09:30 CT', 'left-align'),
          el('td', isSealedPart ? (locked ? 'Sealed (<10:00 CT)' : 'Sealed until settled') : `${p.n_offers} · ${mwFmt.format(p.total_mw || 0)} MW`),
          el('td', isSealedPart || finite(p.dam_credit_usd) === null ? 'Sealed' : fmtUsd(p.dam_credit_usd)),
          (() => {
            const td = el('td', null, 'left-align');
            td.append(el('span', `${subSum.gates_passed}/${subSum.gates_total} PASS`, 'book-tag live'));
            return td;
          })(),
          el('td', `${(p.sha256 || '').slice(0, 16)}…`, 'bid-id-cell left-align'),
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
          td.append(
            el(
              'span',
              r.is_strictly_pre_cutoff ? 'PRE-09:30 CT' : 'POST-CUTOFF',
              `book-tag ${r.is_strictly_pre_cutoff ? 'live' : 'warn'}`,
            ),
          );
          return td;
        })(),
        el('td', `${(r.entry_sha256 || '').slice(0, 16)}…`, 'bid-id-cell left-align'),
      );
      tbody.append(tr);
    }

    if (!tbody.childElementCount) {
      const tr = document.createElement('tr');
      const msg = !activeModel.is_live
        ? `Pre-cutoff verification receipts for ${activeModel.name} will publish automatically once live paper tracking begins on ${fmtDayFull(activeModel.live_start_day)}.`
        : 'No active verification receipts for this date.';
      const td = el('td', msg, 'model-empty-row');
      td.colSpan = 7;
      tr.append(td);
      tbody.append(tr);
    }
    noteEl.textContent =
      'Cryptographic SHA-256 commitments verify that daily paper orders were locked before the 09:30 AM Central cutoff without exposing proprietary signals or pre-delivery positions.';
  }

  /** Render the active bottom detail table (Hourly breakdown, Instrument mix, or Verification receipts). */
  function renderTable() {
    const thead = $('model-table-head');
    const tbody = $('model-table-rows');
    const titleEl = $('model-table-title');
    const badge = $('model-row-count');
    const noteEl = $('model-table-note');
    const pack = currentDayPack();

    if (state.tableTab === 'locations' || state.tableTab === 'mix') {
      renderInstrumentMixTab(pack, thead, tbody, titleEl, badge, noteEl);
      return;
    }
    if (state.tableTab === 'receipts') {
      renderReceiptsTab(pack, thead, tbody, titleEl, badge, noteEl);
      return;
    }

    const instFilter = INSTRUMENT_BY_ID[state.sleeve] || null;
    const sleeveLabel = instFilter ? ` · ${instFilter.label}` : '';
    titleEl.textContent =
      state.hour === null
        ? `Hourly Breakdown${sleeveLabel}`
        : `Hourly Breakdown${sleeveLabel} · ${fmtHourRangeHe(state.hour)} CT`;

    const showPtpCol = dayHasCongestion(pack) || state.sleeve === 'congestion_ptp';
    if (!showPtpCol && state.sortCol === 'ptp_mw') {
      state.sortCol = 'hour';
      state.sortAsc = true;
    }
    const hourlyCols = [
      { key: 'hour', label: 'Delivery Hour · CT', align: 'left' },
      { key: 'eo_mw', label: 'Offers MW' },
      { key: 'eb_mw', label: 'Bids MW' },
      { key: 'as_mw', label: 'Reserves MW' },
      ...(showPtpCol ? [{ key: 'ptp_mw', label: 'PTP MW' }] : []),
      { key: 'n_cleared', label: 'Cleared' },
      { key: 'exp_val', label: 'Expected $' },
      { key: 'act_val', label: 'Paper $' },
      { key: 'stage', label: 'Status', align: 'left' },
    ];

    thead.replaceChildren(
      buildSortableHead(hourlyCols, state.sortCol, state.sortAsc, (col) => {
        if (state.sortCol === col.key) state.sortAsc = !state.sortAsc;
        else {
          state.sortCol = col.key;
          state.sortAsc = col.align === 'left';
        }
        renderTable();
      }),
    );
    tbody.replaceChildren();

    if (!pack || !pack.available || !(pack.hourly || []).length) {
      badge.textContent = '0 active hours';
      const tr = document.createElement('tr');
      const td = el(
        'td',
        `${activeModel.name} was not active on ${fmtDayFull(state.day)} (live paper record starts ${fmtDayFull(activeModel.live_start_day)}; zero retrospective backfill).`,
        'model-empty-row',
      );
      td.colSpan = hourlyCols.length;
      tr.append(td);
      tbody.append(tr);
      noteEl.textContent = activeModel.is_live
        ? `Select ${fmtDayShort(activeModel.live_start_day)}+ for prospective paper results or ${activeModel.replay_range_label} for offline replay.`
        : `Select any day in ${activeModel.replay_range_label} for offline replay; live paper tracking starts ${fmtDayShort(activeModel.live_start_day)}.`;
      return;
    }

    if (isFullySealedDay(pack)) {
      const locked = isLockedPre10am(pack);
      badge.textContent = locked ? '24h sealed until 10:00 AM CT' : '24h sealed until RT settlement';
      const tr = document.createElement('tr');
      const td = el(
        'td',
        locked
          ? `Hourly positions for ${fmtDayFull(state.day)} are cryptographically committed pre-09:30 CT and remain sealed publicly until ERCOT’s 10:00 AM CT Day-Ahead deadline. Open Verification receipts to inspect the SHA-256 commitment.`
          : `Hourly positions for ${fmtDayFull(state.day)} are committed (${STAGE_LABEL[pack.stage] || pack.stage}) and unlock hour-by-hour only after ERCOT Real-Time prices settle. Open Verification receipts to verify the pre-09:30 CT SHA-256 hash.`,
        'model-empty-row',
      );
      td.colSpan = hourlyCols.length;
      tr.append(td);
      tbody.append(tr);
      noteEl.textContent =
        'Public disclosure shield: zero pre-10:00 AM CT trade visibility; each operating hour publishes automatically once Real-Time settlement clears.';
      return;
    }

    if (state.hour !== null && (pack.hourly || [])[state.hour]?.disclosure_pending) {
      badge.textContent = `${fmtHourRangeHe(state.hour)} CT · Sealed until RT`;
      const tr = document.createElement('tr');
      const td = el(
        'td',
        `${fmtHourRangeHe(state.hour)} CT on ${fmtDayFull(state.day)} is still sealed pending Real-Time settlement.`,
        'model-empty-row',
      );
      td.colSpan = hourlyCols.length;
      tr.append(td);
      tbody.append(tr);
      noteEl.textContent =
        'Upcoming operating hours remain sealed until ERCOT Real-Time prices finalize.';
      return;
    }

    let rows = (pack.hourly || [])
      .filter((r) => {
        if (r.disclosure_pending) return false;
        if (state.hour !== null && r.hour !== state.hour) return false;
        if (instFilter) return (finite(r[`${instFilter.prefix}_mw`]) || 0) > 0;
        return (r.n_orders || 0) > 0;
      })
      .map((r) => ({
        ...r,
        ptp_mw: finite(r.ptp_mw) || 0,
        exp_val: rowExp(r, state.sleeve),
        act_val: rowActual(r, state.sleeve),
      }));

    const nSealedHrs = sealedHourCount(pack);
    if (!rows.length && instFilter) {
      badge.textContent = nSealedHrs > 0 ? `0 settled hours · ${nSealedHrs}h sealed` : '0 active hours · Cash standby';
      const tr = document.createElement('tr');
      const td = el(
        'td',
        nSealedHrs > 0
          ? `${instFilter.label} has 0 settled hours so far on ${fmtDayFull(state.day)}; ${nSealedHrs} remaining hours stay sealed until Real-Time settlement.`
          : `${instFilter.label} held 0 MW cash standby on ${fmtDayFull(state.day)}.`,
        'model-empty-row',
      );
      td.colSpan = hourlyCols.length;
      tr.append(td);
      tbody.append(tr);
      noteEl.textContent = nSealedHrs > 0
        ? 'Upcoming operating hours stay sealed until ERCOT Real-Time settlement completes.'
        : 'Standby instruments stay in 0 MW cash when pre-cutoff signal thresholds are not met.';
      return;
    }

    rows = sortRows(rows, state.sortCol, state.sortAsc, (a, b) => a.hour - b.hour);
    const totMw = rows.reduce((acc, r) => acc + rowMw(r, state.sleeve), 0);
    badge.textContent =
      nSealedHrs > 0
        ? `${rows.length} settled hours · ${mwFmt.format(totMw)} MW · ${nSealedHrs}h sealed until RT`
        : `${rows.length} active hours · ${mwFmt.format(totMw)} MW`;

    const canJump = canOpenPublicAuction();
    for (const r of rows) {
      const tr = document.createElement('tr');
      if (state.hour === r.hour) tr.className = 'active-hour';
      const hrHasRt = r.act_val !== null;

      const tdHe = el('td', null, 'left-align');
      if (canJump) {
        const heStr = String(r.he || String(Number(r.hour) + 1).padStart(2, '0'));
        tdHe.append(
          makeAuctionJumpButton({
            day: state.day,
            point: '',
            hour: Number(r.hour),
            title: `Open HE ${heStr} in Hourly Auction · ${state.day}`,
            labelNode: el('span', fmtHourRangeHe(r.hour)),
          }),
        );
      } else {
        const heBtn = el('button', fmtHourRangeHe(r.hour), 'point-link');
        heBtn.type = 'button';
        heBtn.addEventListener('click', () => {
          state.hour = state.hour === r.hour ? null : r.hour;
          renderAll();
        });
        tdHe.append(heBtn);
      }

      const tdEoMw = el('td', r.eo_mw > 0 ? mwFmt.format(r.eo_mw) : '—', r.eo_mw > 0 ? '' : 'unreported');
      const tdEbMw = el('td', r.eb_mw > 0 ? mwFmt.format(r.eb_mw) : '—', r.eb_mw > 0 ? '' : 'unreported');
      const tdAsMw = el('td', r.as_mw > 0 ? mwFmt.format(r.as_mw) : '—', r.as_mw > 0 ? '' : 'unreported');
      const tdOrd = el('td', `${r.n_cleared} / ${r.n_orders}`);
      const tdExp = el('td', fmtSignedUsd(r.exp_val), 'ev-cell');
      const isMissedHour = r.stage === 'SETTLED' && (r.n_cleared || 0) === 0;
      const tdAct = hrHasRt
        ? el('td', fmtSignedUsd(r.act_val), toneClass(r.act_val))
        : isMissedHour
          ? el('td', '$0.00', 'unreported')
          : el('td', 'Pending RT', 'pending-cell');

      const tdSt = el('td', null, 'left-align');
      const stLbl = isMissedHour ? 'No fill' : STAGE_LABEL[r.stage] || r.stage;
      const stCls = isMissedHour ? 'missed' : r.stage === 'SETTLED' ? 'live' : 'eval';
      tdSt.append(el('span', stLbl, `book-tag ${stCls}`));

      if (showPtpCol) {
        const tdPtpMw = el('td', r.ptp_mw > 0 ? mwFmt.format(r.ptp_mw) : '—', r.ptp_mw > 0 ? '' : 'unreported');
        tr.append(tdHe, tdEoMw, tdEbMw, tdAsMw, tdPtpMw, tdOrd, tdExp, tdAct, tdSt);
      } else {
        tr.append(tdHe, tdEoMw, tdEbMw, tdAsMw, tdOrd, tdExp, tdAct, tdSt);
      }
      tbody.append(tr);
    }
    noteEl.textContent =
      nSealedHrs > 0
        ? `Showing settled hours only (${nSealedHrs} upcoming ${nSealedHrs === 1 ? 'hour remains' : 'hours remain'} sealed until ERCOT Real-Time settlement completes).`
        : 'Expected values use the pre-cutoff forecast. Paper results use published real-time prices. Pending hours remain forecasts.';
  }

  /** Render every section of the Public Showcase view for the current state. */
  function renderAll() {
    $('model-content').hidden = false;
    renderModelSwitcher();
    syncInstrumentSelect();
    syncControls();
    renderHeader();
    renderKpis();
    renderInstrumentBreakdown();
    renderCollateralPanel();
    renderChart();
    renderTable();
  }

  /**
   * Explicit state transition for switching between Cobalt, Prism, and Aegis.
   * Swaps the active model's data, chooses its smart default day, resets hour focus,
   * optionally updates `#model/<id>` cleanly, and re-renders.
   */
  function selectModel(nextModelId, { updateHash = true } = {}) {
    bindActiveModel(nextModelId);
    populateSelectors();
    state.day = pickSmartDefaultDay(series, daysMap, effectiveTodayCt());
    state.hour = null;
    if (state.sleeve !== 'all' && !INSTRUMENT_BY_ID[state.sleeve]) state.sleeve = 'all';
    if (updateHash) syncModelHash(state.modelId);
    if (state.day) renderAll();
  }

  // --- Wire user interaction handlers ---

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
    const next = e.target.value || 'all';
    state.sleeve = next === 'all' || INSTRUMENT_BY_ID[next] ? next : 'all';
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
      const d = pickCurrentOperatingDay(series, daysMap, effectiveTodayCt());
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
      const d = pickNextDayDam(series, daysMap, effectiveTodayCt());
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
  // Upgrade detail tables to Hourly Auction click-throughs once deferred `auction-view.js` registers `ERCOT_OPEN_AUCTION`.
  const refreshAuctionLinks = () => {
    if (state.day && canOpenPublicAuction()) renderTable();
  };
  window.addEventListener('ercot:auction-ready', refreshAuctionLinks);
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', refreshAuctionLinks, { once: true });
  }
  window.addEventListener('hashchange', () => {
    const hashModel = parseModelFromHash(location.hash, BUNDLE_NORM.modelOrder);
    if (hashModel && hashModel !== state.modelId) {
      selectModel(hashModel, { updateHash: false });
    }
  });

  // Boot immediately from hash-selected model (if valid) or bundle default_model.
  syncInstrumentSelect();
  const initialModel = parseModelFromHash(location.hash, BUNDLE_NORM.modelOrder) || BUNDLE_NORM.defaultModel;
  selectModel(initialModel, { updateHash: false });

  // --- Safe background refresh & America/Chicago midnight calendar rollover ---

  let fetchingBook = false;
  let lastBookPoll = 0;

  /** Swap the normalized bundle while preserving the active model selection. */
  function assignBundle(packet) {
    BUNDLE_NORM = normalizeBundle(packet);
    BUNDLE = BUNDLE_NORM.raw;
    bindActiveModel(state.modelId);
  }

  /**
   * Poll `model-data.js` strictly as JSON data on hosted HTTP/HTTPS sites only.
   * Rejects incomplete or regressive snapshots and rolls back cleanly on error.
   */
  async function updateBook() {
    if (
      !window.ERCOT_PUBLIC_SITE ||
      !/^https?:$/.test(location.protocol) ||
      view.hidden ||
      document.hidden ||
      fetchingBook ||
      Date.now() - lastBookPoll < 60000 ||
      document.querySelector('dialog[open]')
    ) {
      return;
    }
    lastBookPoll = Date.now();
    fetchingBook = true;
    const abort = new AbortController();
    const timer = setTimeout(() => abort.abort(), 18000);
    try {
      const response = await fetch(`./model-data.js?t=${Date.now()}`, {
        cache: 'no-store',
        signal: abort.signal,
      });
      if (!response.ok) throw new Error('Export unavailable');
      const raw = (await response.text()).trim();
      const prefix = 'window.ERCOT_MODEL_PUBLIC_SHOWCASE=';
      if (!raw.startsWith(prefix) || !raw.endsWith(';')) throw new Error('Unexpected export');
      const packet = JSON.parse(raw.slice(prefix.length, -1));
      if (!(Date.parse(packet.exported_utc) > Date.parse(BUNDLE.exported_utc))) return;
      if (packet.schema_version !== BUNDLE.schema_version) throw new Error('Schema mismatch');

      const candidate = normalizeBundle(packet);
      const nextModel = candidate.modelsById[state.modelId] || candidate.modelsById[candidate.defaultModel];
      if (
        !nextModel ||
        !nextModel.summary?.totals ||
        !Array.isArray(nextModel.series) ||
        !nextModel.days?.[state.day] ||
        !nextModel.series.some((r) => r.day === state.day)
      ) {
        throw new Error('Incomplete export');
      }

      const oldDay = currentDayPack();
      const nextDay = nextModel.days[state.day];
      if (
        (oldDay?.available && (!nextDay.available || !nextDay.book || nextDay.hourly?.length !== 24)) ||
        (oldDay?.hourly || []).some((r, i) => r.has_rt && !nextDay.hourly?.[i]?.has_rt)
      ) {
        throw new Error('Missing previously published hour');
      }
      if (view.hidden || document.hidden || document.querySelector('dialog[open]')) return;

      const prior = BUNDLE;
      try {
        assignBundle(packet);
        populateSelectors();
        renderAll();
        window.ERCOT_MODEL_PUBLIC_SHOWCASE = packet;
      } catch (error) {
        assignBundle(prior);
        populateSelectors();
        renderAll();
        throw error;
      }
    } catch {
      const stamp = $('model-stamp');
      if (stamp && !stamp.textContent.includes('refresh unavailable')) {
        stamp.append(' · Latest refresh unavailable');
      }
    } finally {
      clearTimeout(timer);
      fetchingBook = false;
    }
  }

  let lastDay = effectiveTodayCt();
  function refreshCalendar() {
    const today = effectiveTodayCt();
    if (today === lastDay) updateBook();
    if (!state.day || lastDay === today) return;
    if (state.day === lastDay) {
      state.day = pickSmartDefaultDay(series, daysMap, today);
      state.hour = null;
    }
    lastDay = today;
    renderAll();
  }
  window.addEventListener('ercot:model-tab-shown', updateBook);
  window.addEventListener('pageshow', refreshCalendar);
  document.addEventListener('visibilitychange', refreshCalendar);
  window.setInterval(refreshCalendar, 30000);
  if (window.ERCOT_PUBLIC_SITE) updateBook();
})();
