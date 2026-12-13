(() => {
  'use strict';
  const { headline, circuit, learning, physical, agent } = globalThis.CHIP_RL_EVIDENCE;
  const { simulatePair, toVcd } = globalThis.ChipNetlist;
  const repo = 'https://github.com/r800360/chip-rl/blob/main/';
  const $ = id => document.getElementById(id);
  const text = (id, value) => { $(id).textContent = value; };
  const hex = n => '0x' + n.toString(16).toUpperCase().padStart(4, '0');
  const signed = (n, digits = 3) => (n > 0 ? '+' : '') + n.toFixed(digits);
  const num = n => new Intl.NumberFormat('en-US').format(n);
  const source = (id, path) => {
    $(id).hidden = !path;
    if (path) $(id).href = repo + path;
  };
  const options = (id, values) => $(id).replaceChildren(...values.map(([value, label]) => new Option(label, value)));

  function pairs(id, values) {
    $(id).replaceChildren(...values.flatMap(([key, value]) => {
      const dt = document.createElement('dt');
      dt.textContent = key;
      const dd = document.createElement('dd');
      dd.textContent = value;
      return [dt, dd];
    }));
  }

  function table(id, headers, rows) {
    const wrapper = document.createElement('div');
    wrapper.className = 'table-wrap';
    const element = wrapper.appendChild(document.createElement('table'));
    const heading = element.createTHead().insertRow();
    headers.forEach(label => {
      const cell = heading.appendChild(document.createElement('th'));
      cell.scope = 'col';
      cell.textContent = label;
    });
    const body = element.createTBody();
    rows.forEach(row => {
      const tr = body.insertRow();
      row.forEach(value => { tr.insertCell().textContent = value; });
    });
    $(id).replaceChildren(wrapper);
  }

  function transport(prefix, initial, bounds, render) {
    let current = initial;
    let timer = null;
    const timeline = $(prefix + '-timeline');
    function stop() {
      if (timer !== null) clearInterval(timer);
      timer = null;
      text(prefix + '-play', 'Play');
    }
    function seek(value) {
      const [min, max] = bounds();
      current = Math.max(min, Math.min(max, value));
      timeline.min = min;
      timeline.max = max;
      timeline.value = current;
      $(prefix + '-prev').disabled = current === min;
      $(prefix + '-next').disabled = current === max;
      if (current === max) stop();
      render(current);
    }
    $(prefix + '-prev').onclick = () => { stop(); seek(current - 1); };
    $(prefix + '-next').onclick = () => { stop(); seek(current + 1); };
    timeline.oninput = () => { stop(); seek(Number(timeline.value)); };
    $(prefix + '-play').onclick = () => {
      if (timer !== null) { stop(); return; }
      const [min, max] = bounds();
      if (current === max) seek(min);
      text(prefix + '-play', 'Pause');
      timer = setInterval(() => seek(current + 1), prefix === 'c' ? 720 : 500);
    };
    return { seek, stop, position: () => current };
  }

  const scopeLanes = [
    ['clk', 'clk'], ['rst_n', 'rstN'], ['valid_i', 'valid'], ['a_i', 'a', true],
    ['b_i', 'b', true], ['valid_o', 'refValid'],
    ['reference y_o', 'refY', true, 'wave-reference'],
    ['candidate y_o', 'dutY', true, 'wave-candidate'],
  ];

  function waveform(rows, edge) {
    const graphWidth = Math.max(300, $('waveform').clientWidth - 24);
    const left = graphWidth < 480 ? 108 : 128;
    const visible = Math.min(8, Math.max(3, Math.floor((graphWidth - left - 8) / 53)));
    const offset = Math.max(0, Math.min(rows.length - visible, edge - Math.ceil(visible / 2)));
    const view = rows.slice(offset, offset + visible);
    const width = (graphWidth - 8 - left) / view.length;
    const x = i => left + i * width;
    const edgeX = i => x(i) + width * 0.5;
    const backdrop = view.map((row, i) => {
      const fill = row.cycle === edge ? (row.mismatch ? 'wave-mismatch' : 'wave-active') : '';
      return `<rect class="${fill}" x="${x(i)}" y="6" width="${width}" height="264" fill="none"/>
        <path class="wave-edge" d="M${edgeX(i)} 25V265"/><path class="wave-grid" d="M${x(i)} 25V265"/>
        <text class="wave-tick" x="${edgeX(i)}" y="19" text-anchor="middle">${row.cycle}</text>`;
    }).join('');
    const traces = scopeLanes.map(([name, key, bus, color = ''], lane) => {
      const y = 42 + lane * 29;
      const body = view.map((row, i) => {
        const baseline = x(i);
        const edge = edgeX(i);
        const end = x(i + 1);
        const start = Number(key === 'refValid' ? rows[row.cycle - 2]?.refValid ?? 0 : row[key]);
        if (key === 'clk') {
          return `<path class="wave-digital" d="M${baseline} ${y + 7}H${edge}v-14H${end}v14"/>`;
        }
        if (!bus) {
          const before = y + (start ? -7 : 7);
          const after = y + (row[key] ? -7 : 7);
          const previous = view[i - 1]?.[key] ?? start;
          return `<path class="wave-digital" d="M${baseline} ${y + (previous ? -7 : 7)}V${before}H${edge}V${after}H${end}"/>`;
        }
        const isOutput = key === 'refY' || key === 'dutY';
        const begin = isOutput ? edge : baseline;
        const finish = isOutput && i + 1 < view.length ? edgeX(i + 1) : end;
        const label = hex(row[key]).slice(2);
        return `<path class="wave-bus ${color}" d="M${begin} ${y}l4 -8H${finish - 4}l4 8l-4 8H${begin + 4}Z"/>
          <text class="wave-value" x="${(begin + finish) / 2}" y="${y + 4}" text-anchor="middle">${label}</text>`;
      }).join('');
      return `<text class="wave-label" x="7" y="${y + 4}">${name}</text>${body}`;
    }).join('');
    return `<svg role="img" aria-label="Clock, reset, valid, operand and output waveforms" viewBox="0 0 ${graphWidth} 276">
      ${backdrop}${traces}</svg>`;
  }

  let mode = $('scenario').value;
  let operands = circuit.scenario.slice();
  const candidate = () => mode === 'correct' ? circuit.candidate : circuit.mutant;
  const cycles = () => simulatePair(circuit.reference, candidate(), operands);

  function renderEdge(edge) {
    const rows = cycles();
    const row = rows[edge - 1];
    $('waveform').innerHTML = waveform(rows, edge);
    text('edge-readout', 'Clock edge ' + edge + ' of ' + rows.length);
    text('match-status', row.mismatch ? 'Mismatch' : row.rstN === 0 ? 'Reset' : 'Outputs match');
    $('match-status').dataset.error = row.mismatch;
    text('register-note', row.rstN === 0 ? 'Synchronous reset clears valid and data.'
      : row.valid ? 'Valid is high. The rising edge stores the low 16 bits of the sum.'
        : 'Valid is low. The reference holds its previous data.');
    text('sum-data', hex((row.a + row.b) % 65536));
    text('q-data', hex(row.refY));
    pairs('register-values', [['Reference y_o', hex(row.refY)], ['Candidate y_o', hex(row.dutY)],
      ['Output valid · ref / cand', row.refValid + ' / ' + row.dutValid]]);
    source('rtl-source', candidate().path);
    text('sim-version', circuit.yosys);
    $('rtl-code').replaceChildren(...candidate().source.trimEnd().split('\n').map(line => {
      const span = document.createElement('span');
      span.className = 'code-line';
      if ((row.rstN === 0 && /!rst_n|<= (?:1'b0|16'd0)/.test(line)) ||
          (row.rstN === 1 && (line.includes('if (valid_i)') || line.includes('a_i + b_i')))) {
        span.classList.add('active');
      }
      span.textContent = line || ' ';
      return span;
    }));
  }

  const clock = transport('c', 3, () => [1, operands.length], renderEdge);
  new ResizeObserver(() => {
    if (!$('circuit').hidden) $('waveform').innerHTML = waveform(cycles(), clock.position());
  }).observe($('waveform'));
  $('scenario').onchange = () => {
    clock.stop();
    mode = $('scenario').value;
    operands = (mode === 'witness' ? circuit.witness : circuit.scenario).slice();
    const mismatch = cycles().find(row => row.mismatch);
    clock.seek(mismatch?.cycle ?? 1);
  };
  $('edge-form').onsubmit = event => {
    event.preventDefault();
    clock.stop();
    operands = operands.slice(0, clock.position());
    operands.push([Number(!$('input-reset').checked), Number($('input-valid').checked),
      Number.parseInt($('input-a').value, 16), Number.parseInt($('input-b').value, 16)]);
    clock.seek(operands.length);
  };
  $('vcd-export').onclick = async () => {
    const filename = 'chip-rl-' + mode + '.vcd';
    const trace = toVcd(cycles());
    if (globalThis.chipRlDesktop) {
      try {
        if (await globalThis.chipRlDesktop.saveTrace(filename, trace)) text('vcd-export', 'VCD saved');
      } catch {
        text('vcd-export', 'Export failed');
      }
      setTimeout(() => text('vcd-export', 'Export VCD'), 2000);
      return;
    }
    const url = URL.createObjectURL(new Blob([trace], { type: 'text/plain' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const methods = ['v2_learn', 'v2_frozen', 'count_matched_uniform'];
  const colors = ['#21624a', '#3068a4', '#687c71'];
  options('run-picker', Object.keys(learning.runs).map(key => [key, key.replace('/', ' · ')]));
  const activeRuns = () => learning.runs[$('run-picker').value];
  const runLength = () => activeRuns().v2_learn.queries.length;

  function rewardPlot(runs, query) {
    const series = methods.map(key => [0, ...runs[key].queries.map(q => q.best)]);
    const max = Math.max(0.01, ...series.flat());
    const x = i => 56 + i * 584 / runLength();
    const y = value => 219 - 188 * value / max;
    const grid = [0, 0.25, 0.5, 0.75, 1].map(f => `<path class="plot-grid" d="M56 ${y(max * f)}H640"/>
      <text class="plot-label" x="49" y="${y(max * f) + 4}" text-anchor="end">${(max * f).toFixed(3)}</text>`).join('');
    const ticks = [0, 4, 8, 12, 16].map(i =>
      `<text class="plot-label" x="${x(i)}" y="239" text-anchor="middle">${i}</text>`).join('');
    const paths = series.map((points, i) => {
      const line = points.map((point, k) => k === 0 ? `M${x(0)} ${y(point)}` : `H${x(k)}V${y(point)}`).join(' ');
      return `<path d="${line}" fill="none" stroke="${colors[i]}" stroke-width="2.5" opacity=".27"/>
        <path d="${line}" fill="none" stroke="${colors[i]}" stroke-width="2.5" clip-path="url(#revealed)"/>
        <circle cx="${x(query)}" cy="${y(points[query])}" r="${5 - i}" fill="${colors[i]}" stroke="white"/>`;
    }).join('');
    return `<svg role="img" aria-label="Best-so-far reward gain by EDA query for learning, frozen and count-matched policies" viewBox="0 0 662 259">
      <defs><clipPath id="revealed"><rect x="55" y="0" width="${x(query) - 54}" height="225"/></clipPath></defs>
      ${grid}<path class="plot-cursor" d="M${x(query)} 19V223"/>${paths}${ticks}
      <text class="plot-label" x="348" y="256" text-anchor="middle">EDA queries</text></svg>`;
  }

  function renderQuery(query) {
    const runs = activeRuns();
    const run = runs.v2_learn;
    const row = run.queries[query - 1];
    $('reward-chart').innerHTML = rewardPlot(runs, query);
    text('query-label', query + ' / ' + runLength());
    source('run-source', run.path);
    source('query-source', row?.record);
    const scores = [['Learning gain', signed(row?.best ?? 0)],
      ['Frozen gain', signed(runs.v2_frozen.queries[query - 1]?.best ?? 0)]];
    pairs('query-values', row ? [...scores, ['Action mask', row.mask], ['Cuts sampled', row.cuts],
      ['Verified score', row.score?.toFixed(4) ?? 'Rejected'], ['Step reward', signed(row.reward)]]
      : [...scores, ['Best seed score', run.start.toFixed(4)]]);
    const probabilities = run.policies[query].map((p, i) => ({ p, i })).sort((a, b) => b.p - a.p).slice(0, 6);
    $('policy-bars').replaceChildren(...probabilities.map(({ p, i }) => {
      const row = document.createElement('div');
      row.className = 'bar-row';
      const name = document.createElement('span');
      name.textContent = 'K=' + i;
      const bar = document.createElement('progress');
      bar.max = 1;
      bar.value = p;
      bar.setAttribute('aria-label', 'Probability for ' + i + ' cuts');
      const value = document.createElement('span');
      value.textContent = (100 * p).toFixed(1) + '%';
      row.append(name, bar, value);
      return row;
    }));
  }

  const replay = transport('r', 0, () => [0, runLength()], renderQuery);
  $('run-picker').onchange = () => { replay.stop(); replay.seek(0); };
  const wins = learning.pairs.filter(p => p.delta > 1e-9).length;
  const losses = learning.pairs.filter(p => p.delta < -1e-9).length;
  text('pair-summary', `Across ${learning.pairs.length} matched pairs, learning won ${wins}, lost ${losses}, and tied ${learning.pairs.length - wins - losses}.`);
  source('pair-source', learning.source);

  const { fpga, asic } = physical;
  const variantName = row => (row.design === 'ling' ? 'Ling prefix' : 'Inferred +') + (row.carry_enabled ? ' · carry on' : ' · carry off');
  options('fpga-variant', fpga.variants.map((row, i) => [i, variantName(row)]));
  options('fpga-seed', fpga.seeds.map(seed => [seed, 'Seed ' + seed]));

  function renderFpga() {
    const variant = fpga.variants[Number($('fpga-variant').value)];
    const run = variant.runs.find(record => record.seed === Number($('fpga-seed').value));
    const x = n => 144 + n * 2.56;
    const axis = [0, 50, 100, 150].map(n => `<path class="plot-grid" d="M${x(n)} 13V224"/>
      <text class="plot-label" x="${x(n)}" y="243" text-anchor="middle">${n}</text>`).join('');
    const bars = fpga.variants.map((row, i) => {
      const y = 31 + 53 * i;
      const [low, high] = row.range_fmax_mhz.map(x);
      return `<text class="plot-label" x="132" y="${y + 12}" text-anchor="end">${variantName(row)}</text>
        <rect x="${x(0)}" y="${y - 3}" width="${x(row.median_fmax_mhz) - x(0)}" height="25" rx="4" fill="${i === 0 ? '#21624a' : '#678985'}"/>
        <path d="M${low} ${y - 8}v-5h${high - low}v5" fill="none" stroke="#53655a"/>
        <text class="plot-label" x="${x(row.median_fmax_mhz) + 8}" y="${y + 13}">${row.median_fmax_mhz.toFixed(1)} MHz</text>`;
    }).join('');
    $('fpga-chart').innerHTML = `<svg role="img" aria-label="Median FPGA maximum frequency for four adder and carry configurations" viewBox="0 0 661 250">${axis}${bars}</svg>`;
    pairs('fpga-path', [['Fmax', run.fmax_mhz.toFixed(3) + ' MHz'],
      ['Packed logic cells', run.logic_cells], ['Mapped SB_CARRY', variant.carry_cells],
      ['Clock-to-Q', (run.delay_ns.clk_to_q ?? 0).toFixed(2) + ' ns'],
      ['Logic', (run.delay_ns.logic ?? 0).toFixed(2) + ' ns'],
      ['Routing', (run.delay_ns.routing ?? 0).toFixed(2) + ' ns'],
      ['Setup', (run.delay_ns.setup ?? 0).toFixed(2) + ' ns']]);
  }

  $('fpga-variant').onchange = renderFpga;
  $('fpga-seed').onchange = renderFpga;
  text('fpga-takeaway', 'The inferred adder maps to ' + fpga.variants[0].carry_cells + ' dedicated carry cells. The explicit Ling prefix uses LUT fabric.');
  source('fpga-source', fpga.source);
  const floorplan = asic.per_stage.floorplan;
  text('asic-finding', `Floorplan timing gives median Spearman ρ ${floorplan.median_spearman.toFixed(2)} at ${Math.round(floorplan.median_time_fraction_of_flow * 100)}% of tool time. Global placement retained the routed winner in every benchmark at a 25% shortlist.`);
  table('stage-table', ['Stage', 'Median ρ', 'Winner kept'], ['synth', 'floorplan', 'global_place'].map(stage => {
    const record = asic.per_stage[stage];
    return [{ synth: 'Synthesis', floorplan: 'Floorplan', global_place: 'Global placement' }[stage],
      (Math.abs(record.median_spearman) < 0.005 ? 0 : record.median_spearman).toFixed(2),
      record.true_best_kept_at_25pct];
  }));
  source('asic-source', asic.source);

  const tools = {
    simulate: ['Simulation', 'The testbench checks reset, valid traffic, and output hold under changed inputs.'],
    prove_equivalence: ['Formal equivalence', 'Yosys checks the candidate against the reference across clock edges.'],
    estimate_ppa: ['Floorplan estimate', 'Cheap static timing and area before placement.'],
    place_and_route: ['Place and route', 'A submission spends one budget unit and runs the verification gates before physical scoring.'],
    finish: ['Episode finished', 'The episode retains the highest verified routed score.'],
  };
  const responseLabels = {
    status: 'Result', estimated_area_um2: 'Estimated area (µm²)', estimated_wns_ns: 'Estimated slack (ns)',
    estimated_reward: 'Estimated score', area_um2: 'Area (µm²)', wns_ns: 'Worst setup slack (ns)',
    score: 'Verified score', score_minus_baseline: 'Gain over baseline',
    remaining: 'Routing submissions left', best_minus_baseline: 'Best gain',
    valid_submissions: 'Verified submissions', submissions: 'Submissions spent',
  };
  function showCall(index) {
    const call = agent.calls[index];
    text('call-title', tools[call.tool][0]);
    text('call-note', tools[call.tool][1]);
    pairs('call-response', [...Object.entries(call.result).map(([key, value]) =>
      [responseLabels[key], Number.isInteger(value) || typeof value === 'string' ? value : value.toFixed(4)]),
      ['Wall time', call.seconds.toFixed(2) + ' s'], ...(call.sha ? [['RTL SHA-256', call.sha.slice(0, 12)]] : [])]);
    source('call-source', call.rtl);
    [...$('agent-calls').children].forEach((button, i) => button.setAttribute('aria-pressed', i === index));
  }

  agent.calls.forEach((call, i) => {
    const button = document.createElement('button');
    button.type = 'button';
    const left = document.createElement('span');
    left.textContent = String(i + 1).padStart(2, '0') + ' ' + tools[call.tool][0];
    const right = document.createElement('span');
    right.textContent = call.result.status;
    button.append(left, right);
    button.onclick = () => showCall(i);
    $('agent-calls').append(button);
  });
  source('episode-source', agent.source);
  text('agent-takeaway', `This episode gained ${signed(agent.delta)} over baseline with a budget of ${agent.budget} routed designs. Across the full study, the material-improvement threshold was the measured null-edit noise band.`);
  table('agent-comparison', ['Tool access', 'Material wins', 'Episodes'], [
    ['Simulation, formal, estimate and route', agent.outcomes.full_tools.improved_material, agent.outcomes.full_tools.episodes],
    ['Route only', agent.outcomes.pnr_only.improved_material, agent.outcomes.pnr_only.episodes],
  ]);

  const navLinks = [...document.querySelectorAll('.tabs a')];
  const panels = [...document.querySelectorAll('[data-panel]')];
  function route() {
    const next = panels.find(panel => '#' + panel.id === location.hash)?.id ?? 'circuit';
    panels.forEach(panel => { panel.hidden = panel.id !== next; });
    navLinks.forEach(link => {
      if (link.hash === '#' + next) link.setAttribute('aria-current', 'page');
      else link.removeAttribute('aria-current');
    });
    if (next !== 'circuit') clock.stop();
    if (next !== 'learning') replay.stop();
  }
  [...navLinks, document.querySelector('.brand')].forEach(link => link.addEventListener('click', event => {
    event.preventDefault();
    if (location.hash !== link.hash) history.pushState(null, '', link.hash);
    route();
  }));
  addEventListener('hashchange', route);
  addEventListener('popstate', route);
  text('total-designs', num(headline.mf_designs));
  text('total-tasks', num(headline.mf_benchmarks));
  text('total-episodes', num(headline.agent_episodes));
  clock.seek(clock.position());
  replay.seek(0);
  renderFpga();
  showCall(0);
  route();
})();
