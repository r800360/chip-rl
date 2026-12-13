# FPGA benchmark

How much of an adder's performance comes from carry mapping? The two equivalent 32-bit adders below were originally evaluated in Nangate45. I routed them through the same internal FPGA timing harness, with and without Yosys carry inference.

| RTL | Carry inference | SB_CARRY | Packed logic cells | Median Fmax | Seed range |
|---|---|---:|---:|---:|---:|
| Inferred `+` | Enabled | 31 | 103 | 157.505 MHz | 152.952–157.505 MHz |
| Inferred `+` | Disabled | 0 | 142 | 47.101 MHz | 45.698–49.933 MHz |
| Ling prefix | Enabled | 0 | 190 | 51.832 MHz | 51.295–53.325 MHz |
| Ling prefix | Disabled | 0 | 190 | 53.325 MHz | 48.924–53.325 MHz |

The carry ablation reduces the inferred adder's median by 70%. At default synthesis, the inferred adder is 3.04× as fast as the Ling prefix and uses 46% fewer packed cells in this harness. The Ling candidate's ASIC score improved by +0.169, illustrating why architecture rankings depend on the target fabric and mapper. [Original ASIC comparison](RESULTS.md#6-agentic-claude-eval)

## Protocol

1. Run the existing edge, reset, hold, and 10,000-transaction testbench against both adders with Icarus. Check sequential equivalence to the same reference in Yosys.
2. Add identical launch registers to the inputs. Candidate output registers serve as the timing endpoints. Outside reset, input valid controls whether the data register updates.
3. Synthesize each variant with `synth_ice40`. Toggle `-nocarry` as the intervention. Route for iCE40 HX8K/CT256 at a 50 MHz target with seeds 1–5 and unconstrained I/O. Retain timing misses so every seed contributes.
4. Record mapped carry primitives, packed logic cells, and the achieved internal clock frequency. Save critical-path segments with logic, routing, clock-to-Q, and setup delays.

One device, one width, two formulations, and five placement seeds characterize this experiment. Internal timing comes from the nextpnr device model. Board constraints, real clocks, power, and device-family generalization require separate measurements.

## Reproduce

```bash
python -m analysis.fpga_benchmark --output .chiprl/fpga/addpipe32_ice40.json
cmp results/fpga/addpipe32_ice40.json .chiprl/fpga/addpipe32_ice40.json
```

The recorded run used Yosys 0.52, nextpnr-ice40 0.9-3, and Icarus 12.0. Two complete runs produced identical reports. [Harness](../fpga/addpipe32_harness.v) · [Per-seed reports and source hashes](../results/fpga/addpipe32_ice40.json)
