"""Compile the browser netlists and export selected, sourced research records."""

from __future__ import annotations

import argparse
import csv
import json
import os
import subprocess
from collections import defaultdict
from pathlib import Path
from tempfile import TemporaryDirectory

from chiprl.benchmarks import ROOT, get_benchmark
from chiprl.formal_v2 import check
from chiprl.rl_env import is_valid_result

REFERENCE = "rtl/reference/addpipe16_ref.v"
BASELINE = "rtl/addpipe16/baseline.v"
MUTANT = "tests/fixtures/addpipe16_missing_hold.v"
EPISODE = "results/agentic_eval_v1/priority32__full_tools__claude-sonnet-5__r1/episode.json"
FPGA = "results/fpga/addpipe32_ice40.json"
PROXY = "results/analysis/multifidelity_v1/summary.json"
PAIRED = "results/crossfamily_policy_causality_v1/paired_comparisons.csv"
OUTPUT = ROOT / "docs/studio/evidence.js"
PREFIX = "globalThis.CHIP_RL_EVIDENCE = "
SCENARIO = [[0, 0, 0, 0], [1, 1, 18, 52], [1, 0, 170, 21], [1, 1, 65535, 1],
            [1, 1, 11, 20], [1, 0, 0xA55A, 0x0042], [0, 1, 45, 3], [1, 1, 35, 18]]


def load(path: str) -> dict:
    return json.loads((ROOT / path).read_text(encoding="utf-8"))


def netlist(source: str, top: str, work: Path) -> dict:
    path = work / "netlist.json"
    subprocess.run(["yosys", "-Q", "-T", "-p", f"read_verilog {source}; "
                    f'hierarchy -check -top {top}; proc; opt; write_json "{path.as_posix()}"'],
                   check=True, cwd=ROOT, stdout=subprocess.DEVNULL, timeout=30)
    raw = json.loads(path.read_text())["modules"][top]
    return {
        "path": source,
        "source": (ROOT / source).read_text(encoding="utf-8"),
        "ports": {name: p["bits"] for name, p in raw["ports"].items()},
        "cells": [{"type": c["type"], "connections": c["connections"], "parameters": c["parameters"]}
                  for c in raw["cells"].values()],
    }


def circuit() -> dict:
    proof = get_benchmark("addpipe16")
    os.environ["CHIPRL_LOCAL_YOSYS"] = "1"
    assert check(BASELINE, proof)["status"] == "PROVEN"
    failure = check(MUTANT, proof)
    assert failure["status"] == "NOT_EQUIVALENT", failure
    inputs: dict[int, dict[str, int]] = defaultdict(dict)
    for row in failure["counterexample"]:
        if row["signal"].startswith("in_") and row["signal"] != "in_clk":
            inputs[row["step"]][row["signal"][3:]] = int(row["hex"], 16)
    witness = [[v["rst_n"], v["valid_i"], v["a_i"], v["b_i"]] for _, v in sorted(inputs.items())]
    with TemporaryDirectory(prefix="chip-rl-studio-") as temp:
        work = Path(temp)
        return {
            "reference": netlist(REFERENCE, "addpipe16_ref", work),
            "candidate": netlist(BASELINE, "addpipe16", work),
            "mutant": netlist(MUTANT, "addpipe16", work),
            "scenario": SCENARIO, "witness": witness,
            "yosys": subprocess.check_output(["yosys", "-V"], text=True).strip(),
        }


def count_probabilities(path: str) -> list[float]:
    return [round(p, 8) for p in load(path)["count_probabilities"]]


def rl_run(benchmark: str, method: str, seed: str) -> dict:
    path = f"results/rl_runs/{benchmark}/{method}_seed_{seed}"
    seed_rows = load(f"results/{benchmark}_shared_seed/results.json")
    start = max(row["proxy_reward_v0"] for row in seed_rows if is_valid_result(row))
    best = start
    queries = []
    for q in load(f"{path}/state.json")["queries"]:
        row = q.get("result")
        score = row["proxy_reward_v0"] if row and is_valid_result(row) else None
        previous = best
        if score is not None:
            best = max(best, score)
        queries.append({"mask": q["mask"], "cuts": int(q["boundary_mask"]).bit_count(),
                        "score": score, "best": round(best - start, 8),
                        "reward": round(best - previous, 8),
                        "record": row.get("candidate") if row else None})
    policies = []
    if method == "v2_learn":
        policies = [count_probabilities(f"{path}/policy_initial.json")] + [
            count_probabilities(f"{path}/policy_after_{i:02d}.json") for i in range(1, len(queries) + 1)]
    return {"path": f"{path}/state.json", "start": start, "queries": queries, "policies": policies}


def learning() -> dict:
    with (ROOT / PAIRED).open(newline="", encoding="utf-8") as file:
        pairs = [r for r in csv.DictReader(file) if (r["method_a"], r["method_b"]) == ("v2_learn", "v2_frozen")]
    return {
        "source": PAIRED,
        "pairs": [{"benchmark": r["benchmark"], "seed": r["rng_seed"], "delta": float(r["delta_a_minus_b"])}
                  for r in pairs],
        "runs": {
            f"{r['benchmark']}/{r['rng_seed']}": {
                method: rl_run(r["benchmark"], method, r["rng_seed"]) for method in
                ("v2_learn", "v2_frozen", "count_matched_uniform")
            } for r in pairs
        },
    }


def physical() -> dict:
    data = load(FPGA)
    for row in data["variants"]:
        for run in row["runs"]:
            delay: dict[str, float] = defaultdict(float)
            for part in run.pop("critical_path"):
                delay[part["type"]] += part["delay_ns"]
            run["delay_ns"] = {part: round(ns, 4) for part, ns in delay.items()}
    return {"fpga": {**data, "source": FPGA}, "asic": {**load(PROXY), "source": PROXY}}


def agent() -> dict:
    episode = load(EPISODE)
    calls = []
    for call in episode["calls"]:
        result = call["result"]
        calls.append({
            "tool": call["tool"], "seconds": call["wall_s"],
            "result": {k: v for k, v in result.items() if k in
                       ("status", "estimated_area_um2", "estimated_wns_ns", "estimated_reward",
                        "score", "score_minus_baseline", "area_um2", "wns_ns", "remaining",
                        "best_minus_baseline", "valid_submissions", "submissions")},
            "rtl": call.get("rtl"), "sha": call.get("rtl_sha256"),
        })
    return {"source": EPISODE, "model": episode["model"], "task": episode["task"],
            "calls": calls, "delta": episode["best_minus_baseline"],
            "budget": episode["settings"]["pnr_budget"], "baseline": episode["baseline_score"],
            "outcomes": load("results/analysis/agentic_eval_v1/summary.json")["by_condition"]}


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check", action="store_true", help="compare with the committed bundle")
    args = parser.parse_args()
    numbers = load("results/analysis/project_numbers.json")
    data = {"headline": {k: numbers[k] for k in ("mf_designs", "mf_benchmarks", "agent_episodes",
                                                "formal_per_candidate_s", "mf_floorplan_rho")},
            "circuit": circuit(), "learning": learning(), "physical": physical(), "agent": agent()}
    encoded = PREFIX + json.dumps(data, separators=(",", ":"), allow_nan=False) + ";\n"
    if args.check:
        if OUTPUT.read_text(encoding="utf-8") != encoded:
            raise SystemExit(f"{OUTPUT.relative_to(ROOT)} is out of date (use the recorded tool version)")
    else:
        OUTPUT.parent.mkdir(parents=True, exist_ok=True)
        OUTPUT.write_text(encoded, encoding="utf-8")
    print(f"{OUTPUT.relative_to(ROOT)} ({len(encoded):,} bytes)")


if __name__ == "__main__":
    main()
