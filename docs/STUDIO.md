# Chip-RL Studio

[Open in your browser](https://r800360.github.io/chip-rl/) · [Desktop downloads](https://github.com/r800360/chip-rl/releases/latest)

| View | What to inspect | Evidence |
|---|---|---|
| Circuit | Step or play the rising edges, compare register outputs, try a custom input, and export VCD. The missing-hold case changes the candidate's data on an invalid cycle. | [Reference RTL](../rtl/reference/addpipe16_ref.v), [mutant](../tests/fixtures/addpipe16_missing_hold.v), and [formal checker](../chiprl/formal_v2.py) |
| RL replay | Select a benchmark and matched RNG seed. Step through mask proposals, best-so-far reward, and saved cut-count probabilities. | [Run states](../results/rl_runs), [paired ablation](../results/crossfamily_policy_causality_v1/paired_comparisons.csv) |
| Physical design | Inspect the FPGA carry-chain sweep and critical-path components, then compare the ASIC screening stages and routed layouts. | [FPGA reports](../results/fpga/addpipe32_ice40.json), [ASIC summaries](../results/analysis/multifidelity_v1) |
| Agent tools | Inspect each recorded call, its runtime, result, and input RTL. Compare material wins by tool access. | [Episode](../results/agentic_eval_v1/priority32__full_tools__claude-sonnet-5__r1/episode.json), [protocol](../experiments/protocol_agentic_eval_v1.json) |

The browser and desktop run the same two-state simulation over Yosys-exported `$add`, `$sdff`, and `$sdffe` cells. Reset establishes the initial state. On each rising edge, the simulator computes all next values before committing register outputs. Icarus tests check equivalent outputs across seeded random vectors, wraparound, reset, holds, and the solver witness. The other tabs display archived measurements. Their controls change which record you see.

## Run locally

```bash
python -m http.server 8612 --directory docs
# Open http://localhost:8612/
```

GitHub Pages serves `docs/` from `main`. The desktop archive includes the HTML, JavaScript, data and figures. It opens offline after extraction. Source and release links open in the system browser.

```bash
python -m analysis.studio_data                         # Yosys 0.52, tracked data
cd desktop
npm ci                                                 # Node.js 22.12+
npm start
npm run package                                        # desktop/dist/
```

Windows x64 users extract the ZIP and open `chip-rl-studio.exe`. Linux x64 users extract the tarball and run `./chip-rl-studio` from the extracted folder. Desktop builds are unsigned. Verify the release checksums before launching when sharing downloaded archives.
