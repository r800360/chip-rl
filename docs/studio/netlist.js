/* Two-state clock interpreter for the exported Yosys $add/$sdff/$sdffe subset. */
(function (root) {
  function simulator(module) {
    const { ports, cells } = module;
    const bits = new Map();
    function read(bus) {
      return bus.reduce((value, wire, i) => {
        const bit = wire === '0' || wire === '1' ? Number(wire) : bits.get(wire);
        if (bit === undefined) throw new Error('Clock reset before reading state');
        return value + bit * 2 ** i;
      }, 0);
    }
    function set(bus, value) {
      bus.forEach((wire, i) => bits.set(wire, Math.floor(value / 2 ** i) % 2));
    }
    const adders = cells.filter(cell => cell.type === '$add');
    const registers = cells.filter(cell => cell.type === '$sdff' || cell.type === '$sdffe');
    if (adders.length !== 1 || adders.length + registers.length !== cells.length ||
        registers.some(cell => Number(cell.parameters.CLK_POLARITY) !== 1)) {
      throw new Error('Unsupported netlist in circuit demo');
    }
    return function clock(inputs) {
      const [reset, valid, a, b] = inputs;
      set(ports.rst_n, reset);
      set(ports.valid_i, valid);
      set(ports.a_i, a);
      set(ports.b_i, b);
      for (const { connections: c } of adders) set(c.Y, read(c.A) + read(c.B));

      // Evaluate all D/RST/EN values before committing any Q, as with nonblocking assignments.
      const updates = registers.map(({ connections: c, parameters: p }) => {
        if (read(c.SRST) === Number(p.SRST_POLARITY)) return Number.parseInt(p.SRST_VALUE, 2);
        if (!c.EN || read(c.EN) === Number(p.EN_POLARITY)) return read(c.D);
        return read(c.Q);
      });
      registers.forEach(({ connections: c }, i) => set(c.Q, updates[i]));
      return [read(ports.valid_o), read(ports.y_o)];
    };
  }

  function simulatePair(reference, candidate, inputs) {
    const clockReference = simulator(reference);
    const clockCandidate = simulator(candidate);
    return inputs.map(([rstN, valid, a, b], i) => {
      const [refValid, refY] = clockReference([rstN, valid, a, b]);
      const [dutValid, dutY] = clockCandidate([rstN, valid, a, b]);
      return { cycle: i + 1, rstN, valid, a, b, refValid, refY, dutValid, dutY,
        mismatch: refValid !== dutValid || refY !== dutY };
    });
  }

  function toVcd(rows) {
    const signals = [
      [1, '!', 'clk'], [1, '"', 'rst_n'], [1, '#', 'valid_i'],
      [16, '$', 'a_i'], [16, '%', 'b_i'], [1, '&', 'ref_valid_o'],
      [16, "'", 'ref_y_o'], [1, '(', 'candidate_valid_o'], [16, ')', 'candidate_y_o'],
    ];
    const out = ['$version Chip-RL Studio $end', '$timescale 1ns $end', '$scope module addpipe16 $end',
      ...signals.map(([width, id, name]) => '$var wire ' + width + ' ' + id + ' ' + name + ' $end'),
      '$upscope $end', '$enddefinitions $end'];
    const scalar = (value, signal) => String(value) + signals[signal][1];
    const bus = (value, signal) => 'b' + value.toString(2) + ' ' + signals[signal][1];
    rows.forEach((r, i) => {
      out.push('#' + (i * 10), '0!', scalar(r.rstN, 1), scalar(r.valid, 2), bus(r.a, 3), bus(r.b, 4));
      out.push('#' + (i * 10 + 5), '1!', scalar(r.refValid, 5), bus(r.refY, 6),
        scalar(r.dutValid, 7), bus(r.dutY, 8));
    });
    return out.concat('#' + (rows.length * 10), '0!', '').join('\n');
  }

  const model = { simulatePair, toVcd };
  if (typeof module === 'object' && module.exports) module.exports = model;
  else root.ChipNetlist = model;
}(globalThis));
