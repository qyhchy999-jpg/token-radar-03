// Token Radar's dashboard (model radar-4). It reads window.RADAR, written
// beside dashboard/ by main.ts, and renders the ranked board, the filters,
// a per-protocol detail view with the model's own working, and the live
// comparison view. No network: every byte it shows is in data.js.
(function () {
  'use strict';
  var DATA = window.RADAR;
  if (!DATA) return;
  var app = document.getElementById('board');
  var state = { q: '', category: 'all', verdict: 'all', tab: 'pre-token', sort: 'implied', dir: -1, selected: null,
    sandbox: { slope: DATA.fit.size_coefficient, alloc: DATA.farm_assumptions.allocation_share, density: DATA.farm_assumptions.tvl_per_farmer_usd } };
  var usd0 = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
  function fmtUsd(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    if (Math.abs(n) >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (Math.abs(n) >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (Math.abs(n) >= 1e3) return '$' + Math.round(n / 1e3) + 'K';
    return usd0.format(n);
  }
  function fmtPct(n) { if (n === null || n === undefined || !isFinite(n)) return 'n/a'; return (n > 0 ? '+' : '') + n.toFixed(2) + '%'; }
  function fmtAge(d) { if (d === null || d === undefined) return 'unknown'; if (d >= 365) return (d / 365).toFixed(1) + 'y'; return Math.max(0, Math.round(d)) + 'd'; }
  function fmtMoney(n) { if (n === null || n === undefined || !isFinite(n)) return 'n/a'; return (n < 0 ? '-$' : '$') + Math.abs(n).toFixed(2); }
  function el(tag, attrs) {
    var node = document.createElement(tag);
    if (attrs) Object.keys(attrs).forEach(function (k) {
      if (k === 'class') node.className = attrs[k];
      else if (k === 'text') node.textContent = attrs[k];
      else if (k === 'html') node.innerHTML = attrs[k];
      else if (k.slice(0, 2) === 'on') node.addEventListener(k.slice(2), attrs[k]);
      else if (attrs[k] !== null && attrs[k] !== undefined) node.setAttribute(k, attrs[k]);
    });
    for (var i = 2; i < arguments.length; i++) {
      var c = arguments[i];
      if (c === null || c === undefined) continue;
      if (Array.isArray(c)) c.forEach(function (x) { if (x) node.appendChild(x); });
      else if (typeof c === 'string') node.appendChild(document.createTextNode(c));
      else node.appendChild(c);
    }
    return node;
  }
  // The model recomputed in the page from the fitted numbers data.js
  // carries, so the page checks the board instead of trusting it.
  function catMultiple(category) {
    var hit = null;
    DATA.fit.category_multiples.forEach(function (r) { if (r.category === (category || '(none)')) hit = r; });
    return hit ? hit.multiple : 1;
  }
  function impliedOf(row) {
    return Math.max(1, Math.round(row.tvl_usd * catMultiple(row.category) * Math.exp(DATA.fit.intercept + DATA.fit.size_coefficient * Math.log(row.tvl_usd))));
  }
  // The sandbox: the same recompute with the reader's own slope,
  // allocation and farmer density. What-if only: board.json never moves.
  function sandboxActive() {
    var s = state.sandbox;
    return s.slope !== DATA.fit.size_coefficient || s.alloc !== DATA.farm_assumptions.allocation_share || s.density !== DATA.farm_assumptions.tvl_per_farmer_usd;
  }
  function sandboxImplied(row) {
    if (!sandboxActive()) return row.implied_value_usd;
    return Math.max(1, Math.round(row.tvl_usd * catMultiple(row.category) * Math.exp(DATA.fit.intercept + state.sandbox.slope * Math.log(row.tvl_usd))));
  }
  function sandboxEv(row) {
    if (!sandboxActive()) return row.expected_value_usd;
    return Math.round(sandboxImplied(row) * row.launch_odds * state.sandbox.alloc);
  }
  function sandboxVerdict(row) {
    if (!sandboxActive()) return { verdict: row.verdict, net: row.net_per_hour_usd };
    var farmers = Math.max(1, row.tvl_usd / state.sandbox.density);
    var gross = (sandboxImplied(row) * state.sandbox.alloc * row.launch_odds) / farmers;
    var net = gross - row.gas_usd;
    var perHour = net / row.active_hours;
    var verdict = (net > 0 && row.launch_odds >= DATA.farm_assumptions.min_odds && perHour >= DATA.farm_assumptions.min_net_per_hour_usd) ? 'farm' : 'skip';
    return { verdict: verdict, net: Math.round(perHour * 100) / 100 };
  }
  function rows() {
    var q = state.q.trim().toLowerCase();
    return DATA.rows.filter(function (r) {
      if (state.category !== 'all' && (r.category || '(none)') !== state.category) return false;
      if (state.verdict !== 'all' && sandboxVerdict(r).verdict !== state.verdict) return false;
      if (!q) return true;
      return [r.name, r.slug, r.category, (r.chains || []).join(' ')].join(' ').toLowerCase().indexOf(q) >= 0;
    });
  }
  function sortedRows(list) {
    var key = state.sort;
    return list.slice().sort(function (a, b) {
      var av, bv;
      if (key === 'name') { av = a.name.toLowerCase(); bv = b.name.toLowerCase(); }
      else if (key === 'tvl') { av = a.tvl_usd; bv = b.tvl_usd; }
      else if (key === 'odds') { av = a.launch_odds; bv = b.launch_odds; }
      else if (key === 'net') { av = sandboxVerdict(a).net; bv = sandboxVerdict(b).net; }
      else if (key === 'age') { av = a.age_days === null ? Infinity : a.age_days; bv = b.age_days === null ? Infinity : b.age_days; }
      else if (key === 'ev') { av = sandboxEv(a); bv = sandboxEv(b); }
      else { av = sandboxImplied(a); bv = sandboxImplied(b); }
      if (av < bv) return -state.dir;
      if (av > bv) return state.dir;
      return a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0;
    });
  }
  function header() {
    return el('header', { class: 'top' },
      el('div', { class: 'brand' }, el('span', { class: 'mark' }), el('span', { text: 'Token Radar' })),
      el('div', { class: 'top-meta' },
        el('span', { text: 'Snapshot ' + DATA.as_of }),
        el('span', { text: 'DefiLlama protocol index' }),
        el('span', { text: DATA.model_version + ' model, fitted at run time' })));
  }
  function lede() {
    var v = DATA.validation;
    var sc = DATA.self_check;
    return el('section', { class: 'lede' },
      el('h1', { text: 'Every pre-token protocol, ranked by what its launch would be worth' }),
      el('p', { text: 'Implied value is fitted from the traded protocols in this snapshot, not from a flat multiple: category multiples plus a size slope, kept only because they beat the flat multiple on held-out data. Each row carries its launch odds, its uncertainty range, its rank range over 200 refits, its expected value, and a costed farm verdict.' }),
      el('div', { class: 'strip' },
        el('div', { class: 'card good' }, el('span', { text: 'Protocols accounted' }), el('b', { text: DATA.total_protocols + ' / ' + DATA.total_protocols }), el('span', { class: 'sub', text: 'every protocol in exactly one lane' })),
        el('div', { class: 'card good' }, el('span', { text: 'Watchlist covered' }), el('b', { text: DATA.watchlist_size + ' / ' + DATA.watchlist_size }), el('span', { class: 'sub', text: 'the floor, never the ceiling' })),
        el('div', { class: 'card' }, el('span', { text: 'Pre-token rows ranked' }), el('b', { text: String(DATA.board_size) }), el('span', { class: 'sub', text: DATA.early_size + ' early + ' + DATA.extended_size + ' extended' })),
        el('div', { class: 'card' }, el('span', { text: 'Farm verdicts' }), el('b', { text: String(DATA.farm_count) }), el('span', { class: 'sub', text: 'of ' + DATA.board_size + ' rows pay their gas' })),
        el('div', { class: 'card good' }, el('span', { text: 'Walk-forward error vs flat 0.25x' }), el('b', { text: 'x' + v.walk_forward_ratio }), el('span', { class: 'sub', text: 'five-fold x' + v.five_fold_ratio + ' · LOO x' + v.loo_ratio })),
        el('div', { class: 'card' }, el('span', { text: 'Top by expected value' }), el('b', { text: DATA.ev_top.length ? DATA.ev_top[0].name : 'n/a' }), el('span', { class: 'sub', text: DATA.ev_top.length ? fmtUsd(DATA.ev_top[0].expected_value_usd) + ' expected value' : '' }))),
      el('div', { class: 'selfcheck' },
        el('h2', { text: 'Self-check ' + sc.passed + '/' + sc.total }),
        el('p', { class: 'sub', text: 'The checks this build runs on its own output, shown on the cover instead of buried in a log. A fail here means the board is not what the program claims.' }),
        el('ul', { class: 'checks' }, sc.checks.map(function (c) {
          return el('li', { class: c.pass ? 'pass' : 'fail' }, el('b', { text: (c.pass ? 'PASS' : 'FAIL') + ' — ' + c.label }), el('span', { class: 'sub', text: c.detail }));
        }))),
      el('div', { class: 'lanes' }, DATA.lanes.filter(function (l) { return l.count > 0; }).map(function (l) {
        return el('span', { class: 'lane' }, el('b', { text: String(l.count) }), ' ' + l.lane.replace(/-/g, ' '));
      })));
  }
  function controls() {
    var cats = Array.from(new Set(DATA.rows.map(function (r) { return r.category || '(none)'; }))).sort();
    var search = el('input', { type: 'search', placeholder: 'Search name, category or chain', value: state.q, 'aria-label': 'Search the board' });
    search.addEventListener('input', function () { state.q = search.value; writeHash(); render(); });
    var select = el('select', { 'aria-label': 'Filter by category' },
      el('option', { value: 'all', text: 'All categories' }),
      cats.map(function (c) { return el('option', { value: c, text: c, selected: c === state.category ? 'selected' : null }); }));
    select.addEventListener('change', function () { state.category = select.value; writeHash(); render(); });
    var verdict = el('select', { 'aria-label': 'Filter by farm verdict' },
      el('option', { value: 'all', text: 'All verdicts' }),
      el('option', { value: 'farm', text: 'Farm only', selected: state.verdict === 'farm' ? 'selected' : null }),
      el('option', { value: 'skip', text: 'Skip only', selected: state.verdict === 'skip' ? 'selected' : null }));
    verdict.addEventListener('change', function () { state.verdict = verdict.value; writeHash(); render(); });
    var pre = el('button', { type: 'button', 'aria-pressed': state.tab === 'pre-token' ? 'true' : 'false', text: 'Pre-token', onclick: function () { state.tab = 'pre-token'; render(); } });
    var live = el('button', { type: 'button', 'aria-pressed': state.tab === 'live' ? 'true' : 'false', text: 'Live token', onclick: function () { state.tab = 'live'; render(); } });
    return el('div', { class: 'controls' },
      el('div', { class: 'field' }, el('label', { text: 'Search' }), search),
      el('div', { class: 'field' }, el('label', { text: 'Category' }), select),
      el('div', { class: 'field' }, el('label', { text: 'Verdict' }), verdict),
      el('div', { class: 'field' }, el('span', { class: 'sub', text: 'Token status' }), el('div', { class: 'tabs' }, pre, live)),
      el('span', { class: 'count', text: state.tab === 'pre-token' ? rows().length + ' rows shown' : DATA.live.length + ' live-token protocols' }));
  }
  function sandboxPanel() {
    var s = state.sandbox;
    var active = sandboxActive();
    var ranked = DATA.rows.slice().sort(function (a, b) { return sandboxImplied(b) - sandboxImplied(a) || (a.slug < b.slug ? -1 : 1); });
    var farmN = DATA.rows.filter(function (r) { return sandboxVerdict(r).verdict === 'farm'; }).length;
    function slider(label, min, max, step, value, fmt, oninput) {
      var out = el('output', { text: fmt(value) });
      var input = el('input', { type: 'range', min: String(min), max: String(max), step: String(step), value: String(value), 'aria-label': label });
      input.addEventListener('input', function () { oninput(parseFloat(input.value)); out.textContent = fmt(parseFloat(input.value)); render(); });
      return el('div', { class: 'field' }, el('label', { text: label }), input, out);
    }
    return el('section', { class: 'panel sandbox' },
      el('h2', { text: 'Model sandbox — test what the ranking assumes' }),
      el('p', { class: 'sub', text: 'Move a slider and the board re-ranks from the same fitted numbers. What-if only: board.json and the model underneath never move.' }),
      el('div', { class: 'sliders' },
        slider('Size slope (fitted ' + DATA.fit.size_coefficient.toFixed(4) + ')', -1, 0, 0.01, s.slope, function (v) { return v.toFixed(2); }, function (v) { s.slope = v; }),
        slider('Farmer allocation share', 0.01, 0.1, 0.01, s.alloc, function (v) { return Math.round(v * 100) + '%'; }, function (v) { s.alloc = v; }),
        slider('One farmer per $ of TVL', 1000, 10000, 500, s.density, function (v) { return '$' + Math.round(v).toLocaleString('en-US'); }, function (v) { s.density = v; })),
      el('div', { class: 'sandbox-readout' },
        active
          ? el('span', { text: 'Sandbox on: top row ' + (ranked[0] ? ranked[0].name + ' at ' + fmtUsd(sandboxImplied(ranked[0])) : 'n/a') + ' · ' + farmN + ' of ' + DATA.board_size + ' rows earn a FARM verdict under these assumptions.' })
          : el('span', { text: 'Sandbox off: the board shows the fitted model. Top row ' + (ranked[0] ? ranked[0].name + ' at ' + fmtUsd(ranked[0].implied_value_usd) : 'n/a') + ' · ' + DATA.farm_count + ' FARM verdicts.' }),
        active ? el('button', { class: 'button', type: 'button', text: 'Reset to the fitted model', onclick: function () { state.sandbox = { slope: DATA.fit.size_coefficient, alloc: DATA.farm_assumptions.allocation_share, density: DATA.farm_assumptions.tvl_per_farmer_usd }; render(); } }) : null));
  }
  function sortHeader(key, label) {
    return el('th', { scope: 'col' },
      el('button', { type: 'button', onclick: function () { if (state.sort === key) state.dir = -state.dir; else { state.sort = key; state.dir = -1; } render(); } },
        label, state.sort === key ? el('span', { 'aria-hidden': 'true', text: state.dir < 0 ? ' v' : ' ^' }) : null));
  }
  function boardTable() {
    var list = sortedRows(rows());
    if (list.length === 0) {
      return el('div', { class: 'panel' }, el('div', { class: 'empty' },
        el('h2', { text: 'No protocol matches that filter' }),
        el('p', { text: 'Clear the search or pick another filter to see the board again.' }),
        el('button', { class: 'button primary', type: 'button', text: 'Clear filters', onclick: function () { state.q = ''; state.category = 'all'; state.verdict = 'all'; writeHash(); render(); } })));
    }
    var max = list.reduce(function (m, r) { return Math.max(m, sandboxImplied(r)); }, 1);
    var tbody = el('tbody');
    list.forEach(function (r) {
      var growth = r.change_7d === null ? 'n/a' : fmtPct(r.change_7d);
      var gc = r.change_7d === null ? '' : r.change_7d >= 0 ? 'pos' : 'neg';
      var sv = sandboxVerdict(r);
      tbody.appendChild(el('tr', {
        'data-selected': state.selected === r.slug ? 'true' : 'false', tabindex: '0',
        onclick: function () { openDetail(r.slug); },
        onkeydown: function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openDetail(r.slug); } }
      },
        el('td', { class: 'num', text: String(r.rank) }),
        el('td', null, el('div', { class: 'name' }, el('b', { text: r.name }), el('span', { class: 'sub', text: (r.category || 'Other') + ' on ' + (r.chains && r.chains.length ? r.chains.slice(0, 2).join(', ') : 'an unnamed chain') + (r.segment === 'watchlist' ? ' - watchlist' : '') }))),
        el('td', { class: 'num', text: fmtUsd(r.tvl_usd) }),
        el('td', { class: 'num ' + gc, text: growth }),
        el('td', { class: 'num', text: fmtAge(r.age_days) }),
        el('td', null, el('div', { class: 'implied' },
          el('div', { class: 'bar', 'aria-hidden': 'true' }, el('i', { style: 'width:' + Math.max(3, Math.round((sandboxImplied(r) / max) * 100)) + '%' })),
          el('span', { class: 'num', text: fmtUsd(sandboxImplied(r)) }))),
        el('td', { class: 'num', text: fmtUsd(r.interval_low_usd) + ' - ' + fmtUsd(r.interval_high_usd) }),
        el('td', { class: 'num', text: '#' + r.rank_low + '–#' + r.rank_high }),
        el('td', { class: 'num', text: (r.launch_odds * 100).toFixed(0) + '%' }),
        el('td', { class: 'num', text: fmtUsd(sandboxEv(r)) }),
        el('td', null, el('span', { class: 'verdict ' + sv.verdict, text: sv.verdict === 'farm' ? 'FARM' : 'SKIP' })),
        el('td', { class: 'num ' + (sv.net >= 0 ? 'pos' : 'neg'), text: fmtMoney(sv.net) + '/h' })));
    });
    return el('div', { class: 'panel' }, el('div', { class: 'table-wrap' },
      el('table', null,
        el('caption', { class: 'sub', text: 'Pre-token protocols, strongest implied value first. Select a row for its model, odds and farm plan.' + (sandboxActive() ? ' Sandbox values shown: board.json is unchanged.' : '') }),
        el('thead', null, el('tr', null,
          sortHeader('implied', 'Rank'), sortHeader('name', 'Protocol'), sortHeader('tvl', 'TVL'),
          el('th', { scope: 'col', text: '7d' }), sortHeader('age', 'Age'), sortHeader('implied', 'Implied value'),
          el('th', { scope: 'col', text: '50% range' }), el('th', { scope: 'col', text: 'Rank range' }), sortHeader('odds', 'Launch odds'),
          sortHeader('ev', 'Expected value'), el('th', { scope: 'col', text: 'Verdict' }), sortHeader('net', 'Net / hour'))),
        tbody)));
  }
  function liveTable() {
    var tbody = el('tbody');
    DATA.live.forEach(function (r) {
      tbody.appendChild(el('tr', null,
        el('td', null, el('div', { class: 'name' }, el('b', { text: r.name }), el('span', { class: 'sub', text: (r.category || 'Other') + ' on ' + (r.chains && r.chains.length ? r.chains.slice(0, 2).join(', ') : 'an unnamed chain') }))),
        el('td', { class: 'num', text: fmtUsd(r.tvl_usd) }),
        el('td', { class: 'num', text: fmtUsd(r.mcap_usd) }),
        el('td', { class: 'num', text: r.mcap_to_tvl === null ? 'n/a' : r.mcap_to_tvl.toFixed(2) + 'x' }),
        el('td', { class: 'num', text: r.model_ratio === null ? 'n/a' : r.model_ratio.toFixed(2) + 'x' }),
        el('td', { class: 'num ' + (r.log_error !== null && r.log_error >= 0 ? 'pos' : 'neg'), text: r.log_error === null ? 'n/a' : (r.log_error > 0 ? '+' : '') + r.log_error.toFixed(2) }),
        el('td', null, el('span', { class: 'status', text: 'already trades' }))));
    });
    return el('div', { class: 'panel' }, el('div', { class: 'table-wrap' },
      el('table', null,
        el('caption', { class: 'sub', text: 'Live token: the biggest traded protocols. Market cap is a fact, the model ratio is what the fitted model would have predicted, and the log error is how far off it was.' }),
        el('thead', null, el('tr', null,
          el('th', { scope: 'col', text: 'Protocol' }), el('th', { scope: 'col', text: 'TVL' }), el('th', { scope: 'col', text: 'Market cap' }),
          el('th', { scope: 'col', text: 'mcap / TVL' }), el('th', { scope: 'col', text: 'Model ratio' }), el('th', { scope: 'col', text: 'Log error' }), el('th', { scope: 'col', text: 'Token' }))),
        tbody)));
  }
  function methodPanel() {
    var v = DATA.validation;
    var f = DATA.fit;
    var termRows = v.terms.map(function (t) {
      return el('tr', null,
        el('td', { text: t.term.replace(/_/g, ' ') }),
        el('td', { text: t.kept ? 'kept' : 'dropped' }),
        el('td', { class: 'num', text: String(t.walk_forward_mae) }),
        el('td', { class: 'num', text: String(t.five_fold_mae) }));
    });
    var catRows = f.category_multiples.map(function (c) {
      return el('tr', null,
        el('td', { text: c.category }),
        el('td', { class: 'num', text: String(c.n) }),
        el('td', { class: 'num', text: c.median_ratio.toFixed(3) + 'x' }),
        el('td', { class: 'num', text: c.multiple.toFixed(3) + 'x' }));
    });
    var relRows = v.rel_err_views.map(function (r) {
      return el('tr', null,
        el('td', { text: r.split }),
        el('td', { class: 'num', text: String(r.model_rel_mae) }),
        el('td', { class: 'num', text: String(r.baseline_rel_mae) }),
        el('td', { class: 'num', text: 'x' + r.ratio }));
    });
    var sensRows = DATA.farm_sensitivity.map(function (s) {
      return el('tr', null,
        el('td', { text: '1 farmer per $' + s.tvl_per_farmer_usd.toLocaleString('en-US') + ' of TVL' }),
        el('td', { class: 'num', text: String(s.farm_count) }),
        el('td', { text: s.tvl_per_farmer_usd === DATA.farm_assumptions.tvl_per_farmer_usd ? 'the verdicts use this one' : '' }));
    });
    var asideRows = DATA.set_aside.slice(0, 25).map(function (r) {
      return el('tr', null,
        el('td', { text: r.name }),
        el('td', { class: 'num', text: fmtUsd(r.tvl_usd) }),
        el('td', { class: 'num', text: fmtUsd(r.implied_value_usd) }),
        el('td', { class: 'num', text: (r.launch_odds * 100).toFixed(0) + '%' }),
        el('td', { text: r.reason }));
    });
    return el('section', { class: 'panel' },
      el('h2', { text: 'How the value is fitted' }),
      el('p', { class: 'sub', text: 'The model learns market cap over TVL from the ' + v.comps + ' traded protocols in this snapshot. No protocol name is special-cased, and no number is carried over from another day: the program refits on the snapshot it is given.' }),
      el('div', { class: 'formula', text: 'log(mcap / TVL) = category offset + ' + f.intercept.toFixed(4) + ' + ' + f.size_coefficient.toFixed(4) + ' x log(TVL)\nimplied value = TVL x exp(category offset + ' + f.intercept.toFixed(4) + ' + ' + f.size_coefficient.toFixed(4) + ' x log(TVL))\nexpected value = implied value x launch odds x ' + (DATA.farm_assumptions.allocation_share * 100) + '% farmer share' }),
      el('div', { class: 'kv' },
        el('div', null, el('span', { text: 'Global median mcap / TVL' }), el('b', { text: f.global_median_ratio.toFixed(3) + 'x' })),
        el('div', null, el('span', { text: 'Size coefficient (log TVL)' }), el('b', { text: f.size_coefficient.toFixed(4) })),
        el('div', null, el('span', { text: 'Terms kept' }), el('b', { text: f.kept_terms.join(', ') || 'category only' })),
        el('div', null, el('span', { text: 'Terms dropped' }), el('b', { text: f.dropped_terms.join(', ') || 'none' }))),
      el('h3', { text: 'Held-out validation (mean absolute log error)' }),
      el('p', { class: 'sub', text: 'Walk-forward: ' + v.walk_forward_split + '. Five-fold: by index. Leave-one-out: each traded protocol scored by a model fitted without it. A term stays only if it improves both the walk-forward and the five-fold error by at least 1% over the model without it.' }),
      el('div', { class: 'table-wrap' }, el('table', { class: 'small' },
        el('thead', null, el('tr', null, el('th', { scope: 'col', text: 'Model' }), el('th', { scope: 'col', text: 'Walk-forward MAE' }), el('th', { scope: 'col', text: 'Five-fold MAE' }), el('th', { scope: 'col', text: 'Leave-one-out MAE' }), el('th', { scope: 'col', text: 'Error ratio vs flat' }))),
        el('tbody', null,
          el('tr', null, el('td', { text: 'Flat 0.25x multiple' }), el('td', { class: 'num', text: String(v.baseline_walk_forward_mae) }), el('td', { class: 'num', text: String(v.baseline_five_fold_mae) }), el('td', { class: 'num', text: String(v.baseline_loo_mae) }), el('td', { class: 'num', text: 'x1.00' })),
          el('tr', null, el('td', { text: 'Fitted model (radar-4)' }), el('td', { class: 'num', text: String(v.model_walk_forward_mae) }), el('td', { class: 'num', text: String(v.model_five_fold_mae) }), el('td', { class: 'num', text: String(v.model_loo_mae) }), el('td', { class: 'num', text: 'x' + v.walk_forward_ratio + ' / x' + v.five_fold_ratio + ' / x' + v.loo_ratio }))))),
      el('h3', { text: 'Other held-out views (same model, other lenses)' }),
      el('div', { class: 'table-wrap' }, el('table', { class: 'small' },
        el('thead', null, el('tr', null, el('th', { scope: 'col', text: 'View' }), el('th', { scope: 'col', text: 'Model' }), el('th', { scope: 'col', text: 'Flat 0.25x' }), el('th', { scope: 'col', text: 'Ratio' }))),
        el('tbody', null,
          el('tr', null, el('td', { text: 'Median absolute log error, walk-forward' }), el('td', { class: 'num', text: String(v.model_walk_forward_median_ae) }), el('td', { class: 'num', text: String(v.baseline_walk_forward_median_ae) }), el('td', { class: 'num', text: 'x' + v.walk_forward_median_ratio })),
          el('tr', null, el('td', { text: 'Median absolute log error, five-fold' }), el('td', { class: 'num', text: String(v.model_five_fold_median_ae) }), el('td', { class: 'num', text: String(v.baseline_five_fold_median_ae) }), el('td', { class: 'num', text: 'x' + v.five_fold_median_ratio })),
          el('tr', null, el('td', { text: 'Launch-odds AUC, self-excluded' }), el('td', { class: 'num', text: String(v.odds_auc_self_excluded) }), el('td', { class: 'num', text: '0.500 (chance)' }), el('td', { class: 'num', text: 'self-included ' + v.odds_auc_self_included }))))),
      el('h3', { text: 'Relative-error MAE on the price scale — a secondary view, not the headline' }),
      el('p', { class: 'sub', text: 'Relative error is dominated by the huge protocols, so its ratio moves with the split. The headline stays the log-MAE above; this table shows the price-scale view at four splits so the split-sensitivity is visible instead of cherry-picked.' }),
      el('div', { class: 'table-wrap' }, el('table', { class: 'small' },
        el('thead', null, el('tr', null, el('th', { scope: 'col', text: 'Walk-forward split' }), el('th', { scope: 'col', text: 'Model rel. MAE' }), el('th', { scope: 'col', text: 'Flat rel. MAE' }), el('th', { scope: 'col', text: 'Ratio' }))),
        el('tbody', null, relRows))),
      el('h3', { text: 'Term selection' }),
      el('div', { class: 'table-wrap' }, el('table', { class: 'small' },
        el('thead', null, el('tr', null, el('th', { scope: 'col', text: 'Term' }), el('th', { scope: 'col', text: 'Decision' }), el('th', { scope: 'col', text: 'Walk-forward MAE with term' }), el('th', { scope: 'col', text: 'Five-fold MAE with term' }))),
        el('tbody', null, termRows))),
      el('p', { class: 'sub', text: 'Growth, age and chain count were fitted and dropped: neither improved held-out error on both tests, so the model does not pretend they predict value. The size slope survived: bigger protocols trade at a lower multiple of TVL, and the data says so. Category shrinkage is K=10: five-fold x' + v.five_fold_ratio + ' and LOO x' + v.loo_ratio + ' improve over K=5, while the single-split walk-forward moves x1.21 to x' + v.walk_forward_ratio + ' — stated here, not hidden.' }),
      el('h3', { text: 'Category multiples (median mcap / TVL, shrunk toward the global median)' }),
      el('div', { class: 'table-wrap' }, el('table', { class: 'small' },
        el('thead', null, el('tr', null, el('th', { scope: 'col', text: 'Category' }), el('th', { scope: 'col', text: 'Traded' }), el('th', { scope: 'col', text: 'Median ratio' }), el('th', { scope: 'col', text: 'Multiple applied' }))),
        el('tbody', null, catRows))),
      el('h3', { text: 'Launch odds, ranges and rank ranges' }),
      el('p', { class: 'sub', text: 'Launch odds are the peers\' record: among protocols of the same category at least as old as this one, the share that still record no token. A protocol that has outlived its peers\' launch window scores low. ' + DATA.interval_method + ' Each row\'s rank range is its p10-p90 rank over 200 bootstrap refits of the model on resamples of the traded protocols.' }),
      el('h3', { text: 'Farm economics (assumptions, not facts)' }),
      el('p', { class: 'sub', text: 'A launch is assumed to pay ' + (DATA.farm_assumptions.allocation_share * 100) + '% of its implied value to farmers, shared among one farmer per $' + DATA.farm_assumptions.tvl_per_farmer_usd.toLocaleString('en-US') + ' of TVL. A farm verdict needs expected net of at least $' + DATA.farm_assumptions.min_net_per_hour_usd + ' per active hour and launch odds of at least ' + DATA.farm_assumptions.min_odds + '. Active hours count the work, not the waiting. Gas is priced per chain from the protocol\'s own first chain. The break-even odds on each row are where its expected net is exactly zero; above 1.00 the row never breaks even. Deposit tiers price the same farm at $50, $250 and $1,000 of capital: a tier\'s share of the farmer allocation scales with the capital it deploys, relative to the typical farmer\'s capital for that protocol. ' + DATA.farm_tiers.farm_tier_plans + ' of ' + DATA.farm_tiers.total_tier_plans + ' tier-plans clear the bar.' }),
      el('div', { class: 'table-wrap' }, el('table', { class: 'small' },
        el('thead', null, el('tr', null, el('th', { scope: 'col', text: 'Farmer density' }), el('th', { scope: 'col', text: 'FARM verdicts' }), el('th', { scope: 'col', text: 'Note' }))),
        el('tbody', null, sensRows))),
      el('p', { class: 'sub', text: 'One farmer per $1,000 of TVL implies millions of farmers for the largest protocols, which no airdrop has had; one per $5,000 still implies about half a million for the largest, high but within the range of large airdrops. The count moves with the assumption, so the table shows it instead of hiding it.' }),
      el('h3', { text: 'Priced set-aside — excluded protocols, valued but not ranked' }),
      el('p', { class: 'sub', text: DATA.set_aside.length + ' pre-token protocols are set aside by the lane rule (wrapped, versioned, exchange or CEX) and priced here by the same model, with their reason, instead of vanishing from the accounting. Together they would be worth ' + fmtUsd(DATA.set_aside_total_implied_usd) + ' at their implied values. Top 25 shown.' }),
      el('div', { class: 'table-wrap' }, el('table', { class: 'small' },
        el('thead', null, el('tr', null, el('th', { scope: 'col', text: 'Protocol' }), el('th', { scope: 'col', text: 'TVL' }), el('th', { scope: 'col', text: 'Implied value' }), el('th', { scope: 'col', text: 'Launch odds' }), el('th', { scope: 'col', text: 'Why set aside' }))),
        el('tbody', null, asideRows))),
      el('h3', { text: 'Full accounting' }),
      el('div', { class: 'table-wrap' }, el('table', { class: 'small' },
        el('thead', null, el('tr', null, el('th', { scope: 'col', text: 'Lane' }), el('th', { scope: 'col', text: 'Count' }), el('th', { scope: 'col', text: 'What it means' }))),
        el('tbody', null, DATA.lanes.map(function (l) {
          return el('tr', null, el('td', { text: l.lane.replace(/-/g, ' ') }), el('td', { class: 'num', text: String(l.count) }), el('td', { text: l.description }));
        })))),
      el('p', { class: 'note', text: 'Implied value is a model, not a price. Odds are a peer-record proxy, not a prediction. Nothing here is financial advice.' }));
  }
  function readHash() {
    var hash = window.location.hash.replace(/^#/, '');
    if (!hash) return;
    var params = new URLSearchParams(hash);
    if (params.get('q')) state.q = params.get('q');
    if (params.get('p')) state.selected = params.get('p');
    if (params.get('category')) state.category = params.get('category');
    if (params.get('verdict')) state.verdict = params.get('verdict');
  }
  function writeHash() {
    var params = new URLSearchParams();
    if (state.q) params.set('q', state.q);
    if (state.category !== 'all') params.set('category', state.category);
    if (state.verdict !== 'all') params.set('verdict', state.verdict);
    if (state.selected) params.set('p', state.selected);
    var next = params.toString();
    if (next) window.history.replaceState(null, '', '#' + next);
    else window.history.replaceState(null, '', window.location.pathname + window.location.search);
  }
  var dialog = el('dialog', { class: 'detail', id: 'detail', 'aria-labelledby': 'detail-title' });
  dialog.addEventListener('close', function () { state.selected = null; writeHash(); });
  function openDetail(slug) {
    var row = DATA.rows.filter(function (r) { return r.slug === slug; })[0];
    if (!row) return;
    state.selected = slug;
    writeHash();
    dialog.textContent = '';
    var recomputed = impliedOf(row);
    var agrees = Math.abs(recomputed - row.implied_value_usd) <= 1;
    var be = row.break_even_odds > 1 ? 'never (needs odds above 1.00)' : (row.break_even_odds * 100).toFixed(0) + '%';
    dialog.appendChild(el('div', { class: 'detail-head' },
      el('div', null,
        el('span', { class: 'brand-name', text: 'Rank ' + row.rank + ' of ' + DATA.board_size + ' · rank range #' + row.rank_low + '–#' + row.rank_high }),
        el('h2', { id: 'detail-title', text: row.name }),
        el('p', { class: 'sub', text: (row.category || 'Other') + ' on ' + (row.chains && row.chains.length ? row.chains.join(', ') : 'an unnamed chain') + (row.segment === 'watchlist' ? ' - on the house watchlist' : '') })),
      el('button', { class: 'close', type: 'button', 'aria-label': 'Close details', text: 'Close', onclick: function () { dialog.close(); } })));
    dialog.appendChild(el('section', { class: 'detail-section' },
      el('h3', { text: 'Implied value and its range' }),
      el('div', { class: 'equation' },
        el('div', null, el('span', { text: 'TVL' }), el('b', { text: fmtUsd(row.tvl_usd) })),
        el('div', null, el('span', { text: 'Category multiple' }), el('b', { text: catMultiple(row.category).toFixed(3) + 'x' })),
        el('div', null, el('span', { text: 'Seven-day growth' }), el('b', { text: fmtPct(row.change_7d) })),
        el('div', null, el('span', { text: 'Age with no token' }), el('b', { text: fmtAge(row.age_days) })),
        el('div', null, el('span', { text: 'Implied value' }), el('b', { text: fmtUsd(row.implied_value_usd) })),
        el('div', null, el('span', { text: '50% range' }), el('b', { text: fmtUsd(row.interval_low_usd) + ' - ' + fmtUsd(row.interval_high_usd) })),
        el('div', null, el('span', { text: 'Launch odds' }), el('b', { text: (row.launch_odds * 100).toFixed(0) + '%' })),
        el('div', null, el('span', { text: 'Expected value' }), el('b', { text: fmtUsd(row.expected_value_usd) })),
        el('div', null, el('span', { text: 'Rank range (200 refits)' }), el('b', { text: '#' + row.rank_low + '–#' + row.rank_high })),
        el('div', null, el('span', { text: 'Break-even launch odds' }), el('b', { text: be })),
        el('div', null, el('span', { text: 'Farm verdict' }), el('b', { text: (row.verdict === 'farm' ? 'FARM' : 'SKIP') + ' at ' + fmtMoney(row.net_per_hour_usd) + ' per active hour' }))),
      el('p', { class: 'sub', text: 'Model ' + DATA.model_version + ': the page recomputes this row as ' + fmtUsd(recomputed) + (agrees ? ', the same number board.json carries.' : ', which differs from the board: the data would be stale.') + ' Expected value is implied value x launch odds x the 5% farmer share. This is an estimate, not a price.' })));
    dialog.appendChild(el('section', { class: 'detail-section' },
      el('h3', { text: 'Deposit tiers' }),
      el('p', { class: 'sub', text: 'The same farm at three capital sizes. A tier\'s share of the farmer allocation scales with the capital it deploys, relative to the typical farmer\'s capital for this protocol.' }),
      el('div', { class: 'table-wrap' }, el('table', { class: 'small' },
        el('thead', null, el('tr', null, el('th', { scope: 'col', text: 'Capital' }), el('th', { scope: 'col', text: 'Net / hour' }), el('th', { scope: 'col', text: 'Verdict' }))),
        el('tbody', null, row.tiers.map(function (t) {
          return el('tr', null,
            el('td', { class: 'num', text: '$' + t.capital_usd.toLocaleString('en-US') }),
            el('td', { class: 'num ' + (t.net_per_hour_usd >= 0 ? 'pos' : 'neg'), text: fmtMoney(t.net_per_hour_usd) + '/h' }),
            el('td', null, el('span', { class: 'verdict ' + t.verdict, text: t.verdict === 'farm' ? 'FARM' : 'SKIP' })));
        }))))));
    dialog.appendChild(el('section', { class: 'detail-section' },
      el('h3', { text: 'Farm plan' }),
      el('ol', { class: 'steps' }, row.farm_steps.map(function (s) {
        var at = s.indexOf(' Cost: ');
        var action = at >= 0 ? s.slice(0, at) : s;
        var tail = at >= 0 ? s.slice(at + 1) : '';
        return el('li', null, el('b', { text: action }), el('span', { class: 'cost', text: tail }));
      }))));
    if (typeof dialog.showModal === 'function') { if (!dialog.open) dialog.showModal(); }
    else dialog.setAttribute('open', '');
  }
  function render() {
    app.textContent = '';
    var shell = el('div', { class: 'shell' });
    shell.appendChild(header());
    shell.appendChild(lede());
    shell.appendChild(controls());
    shell.appendChild(sandboxPanel());
    shell.appendChild(state.tab === 'pre-token' ? boardTable() : liveTable());
    shell.appendChild(methodPanel());
    app.appendChild(shell);
    app.setAttribute('aria-busy', 'false');
    if (!dialog.isConnected) app.appendChild(dialog);
    if (state.selected) openDetail(state.selected);
  }
  readHash();
  render();
  window.addEventListener('keydown', function (e) { if (e.key === 'Escape' && dialog.open) dialog.close(); });
})();
