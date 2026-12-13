"""Compare the browser's compiled models cycle-for-cycle with independent RTL simulation."""
import json
import random
import shutil
import subprocess

import pytest

from analysis.studio_data import BASELINE, MUTANT, OUTPUT, PREFIX, REFERENCE, ROOT

NODE = shutil.which("node") or shutil.which("node.exe")


@pytest.mark.skipif(not NODE or not shutil.which("iverilog"), reason="needs Node and Icarus Verilog")
def test_studio_netlist_matches_real_rtl(tmp_path):
    data = json.loads(OUTPUT.read_text().removeprefix(PREFIX).rstrip().removesuffix(";"))["circuit"]
    rng = random.Random(20261212)
    vectors = data["scenario"] + data["witness"]
    vectors.extend([int(rng.random() > 0.12), rng.randrange(2), rng.randrange(65536), rng.randrange(65536)]
                   for _ in range(512))
    assignments = "\n".join(
        f"rst_n={rst}; valid_i={valid}; a_i=16'd{a}; b_i=16'd{b}; #5; clk=1; #1; "
        '$display("edge %0d %0d", v, y); #4; clk=0;'
        for rst, valid, a, b in vectors
    )
    expected = []
    for rtl, top in [(REFERENCE, "addpipe16_ref"), (BASELINE, "addpipe16"), (MUTANT, "addpipe16")]:
        bench = tmp_path / "trace.sv"
        bench.write_text(f"""
module tb;
reg clk=0, rst_n, valid_i;
reg [15:0] a_i, b_i;
wire v;
wire [15:0] y;
{top} dut(clk, rst_n, valid_i, a_i, b_i, v, y);
initial begin
{assignments}
$finish;
end
endmodule
""")
        image = str(tmp_path / "trace")
        subprocess.run(["iverilog", "-g2012", "-s", "tb", "-o", image, rtl, str(bench)],
                       cwd=ROOT, check=True, timeout=30)
        simulation = subprocess.check_output(["vvp", image], text=True, timeout=30)
        values = [tuple(map(int, line.split()[1:])) for line in simulation.splitlines()
                  if line.startswith("edge ")]
        assert len(values) == len(vectors)
        expected.append(values)
    reference, candidate, mutant = expected
    assert candidate == reference

    javascript = """
    const fs = require('node:fs');
    require('./docs/studio/evidence.js');
    const { simulatePair, toVcd } = require('./docs/studio/netlist.js');
    const circuit = globalThis.CHIP_RL_EVIDENCE.circuit;
    const vectors = JSON.parse(fs.readFileSync(0, 'utf-8'));
    const correct = simulatePair(circuit.reference, circuit.candidate, vectors);
    const mutant = simulatePair(circuit.reference, circuit.mutant, vectors);
    const witness = simulatePair(circuit.reference, circuit.mutant, circuit.witness);
    const vcd = toVcd(mutant);
    console.log(JSON.stringify({
      reference: mutant.map(r => [r.refValid, r.refY]),
      candidate: correct.map(r => [r.dutValid, r.dutY]),
      mutant: mutant.map(r => [r.dutValid, r.dutY]),
      witness: witness.some(r => r.mismatch),
      vcd: vcd.includes('candidate_y_o') && vcd.endsWith('#' + vectors.length * 10 + '\\n0!\\n'),
    }));
    """
    browser = json.loads(subprocess.check_output([NODE, "-e", javascript], cwd=ROOT,
                                                input=json.dumps(vectors), text=True, timeout=30))
    assert list(map(tuple, browser["reference"])) == reference
    assert list(map(tuple, browser["candidate"])) == reference
    assert list(map(tuple, browser["mutant"])) == mutant
    assert browser["witness"] and browser["vcd"]
