"""Reproduce the iCE40 routed add32 comparison and carry-chain ablation."""

from __future__ import annotations

import argparse
import hashlib
import json
import statistics
import subprocess
from pathlib import Path
from tempfile import TemporaryDirectory

from chiprl.benchmarks import ROOT, get_benchmark

HARNESS = "fpga/addpipe32_harness.v"
TOP = "addpipe32_harness"
REFERENCE = "rtl/reference/addpipe32_ref.v"
TESTBENCH = "sim/tb_addpipe32.sv"
VARIANTS = {
    "inferred": "rtl/addpipe32/baseline.v",
    "ling": "rtl/showcase/addpipe32_opus5_ling.v",
}
SEEDS = (1, 2, 3, 4, 5)
FPGA = "HX8K"
PACKAGE = "ct256"
TARGET_MHZ = 50


def run(*args: str) -> str:
    result = subprocess.run(args, cwd=ROOT, capture_output=True, text=True, timeout=120)
    if result.returncode:
        raise RuntimeError(f"{args[0]} failed\n{(result.stdout + result.stderr)[-6000:]}")
    return (result.stdout + result.stderr).strip()


def verify(source: str, work: Path) -> None:
    image = str(work / "simulate")
    run("iverilog", "-g2012", "-s", "tb", "-o", image, source, TESTBENCH)
    if get_benchmark("addpipe32").pass_marker not in run("vvp", image):
        raise RuntimeError(f"Simulation did not pass for {source}")
    run("yosys", "-Q", "-p", f"read_verilog -formal {REFERENCE} {source}; proc; opt; "
        "equiv_make addpipe32_ref addpipe32 equiv; hierarchy -top equiv; "
        "equiv_simple -seq 4; equiv_induct -seq 4; equiv_status -assert")


def place_and_route(netlist: Path, seed: int, work: Path) -> dict:
    report = work / "route.json"
    run("nextpnr-ice40", f"--{FPGA.lower()}", "--package", PACKAGE,
        "--json", str(netlist), "--asc", str(work / "route.asc"),
        "--seed", str(seed), "--freq", str(TARGET_MHZ), "--report", str(report),
        "--pcf-allow-unconstrained", "--timing-allow-fail")
    routed = json.loads(report.read_text())
    if len(routed["fmax"]) != 1:
        raise ValueError("Expected one clock domain in the FPGA harness")
    clock, timing = next(iter(routed["fmax"].items()))
    edge = f"posedge {clock}"
    path = next(path for path in routed["critical_paths"] if path["from"] == path["to"] == edge)
    return {
        "seed": seed,
        "fmax_mhz": round(timing["achieved"], 3),
        "logic_cells": routed["utilization"]["ICESTORM_LC"]["used"],
        "critical_path": [
            {"type": segment["type"], "delay_ns": round(segment["delay"], 4),
             "from": segment["from"]["cell"], "to": segment["to"]["cell"]}
            for segment in path["path"]
        ],
    }


def benchmark() -> dict:
    versions = {"yosys": run("yosys", "-V"), "nextpnr": run("nextpnr-ice40", "--version"),
                "iverilog": run("iverilog", "-V").splitlines()[0]}
    rows = []
    with TemporaryDirectory(prefix="chip-rl-fpga-") as temp:
        work = Path(temp)
        netlist = work / "synth.json"
        for name, source in VARIANTS.items():
            verify(source, work)
            for carry in (True, False):
                flag = "" if carry else " -nocarry"
                run("yosys", "-Q", "-p", f"read_verilog {source} {HARNESS}; "
                    f'synth_ice40 -top {TOP}{flag} -json "{netlist.as_posix()}"')
                cells = json.loads(netlist.read_text())["modules"][TOP]["cells"]
                runs = [place_and_route(netlist, seed, work) for seed in SEEDS]
                times = [record["fmax_mhz"] for record in runs]
                rows.append({
                    "design": name, "rtl": source, "carry_enabled": carry,
                    "carry_cells": sum(c["type"] == "SB_CARRY" for c in cells.values()),
                    "median_fmax_mhz": statistics.median(times),
                    "range_fmax_mhz": [min(times), max(times)], "runs": runs,
                })
    return {
        "device": FPGA, "package": PACKAGE, "target_mhz": TARGET_MHZ,
        "reference": REFERENCE, "testbench": TESTBENCH, "harness": HARNESS,
        "tools": versions, "seeds": list(SEEDS), "variants": rows,
        "source_sha256": {path: hashlib.sha256((ROOT / path).read_bytes()).hexdigest()
                          for path in (HARNESS, REFERENCE, TESTBENCH, *VARIANTS.values())},
    }


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, default=Path(".chiprl/fpga/addpipe32_ice40.json"))
    args = parser.parse_args()
    data = benchmark()
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(data, indent=2) + "\n", encoding="utf-8")
    for row in data["variants"]:
        print(f"{row['design']:8} carry={row['carry_enabled']!s:5} "
              f"SB_CARRY={row['carry_cells']:2} median Fmax={row['median_fmax_mhz']:.3f} MHz")


if __name__ == "__main__":
    main()
