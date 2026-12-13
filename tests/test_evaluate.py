import importlib
import json
import subprocess


def test_compile_error_returns_and_caches_failed_evaluation(tmp_path, monkeypatch):
    evaluator = importlib.import_module("chiprl.evaluate")
    candidate = tmp_path / "bad.v"
    candidate.write_text("not Verilog")
    calls = []

    def compile_rtl(command):
        calls.append(command)
        return subprocess.CompletedProcess(command, 1, "%Error: syntax error")

    monkeypatch.setattr(evaluator, "ROOT", tmp_path)
    monkeypatch.setattr(evaluator, "environment_manifest", dict)
    monkeypatch.setattr(evaluator, "make_fingerprint", lambda *_: ("bad", {}))
    monkeypatch.setattr(evaluator, "run", compile_rtl)

    result = evaluator.evaluate(candidate, benchmark="addpipe32")
    saved = tmp_path / "results/evaluations/addpipe32/bad.json"
    assert json.loads(saved.read_text()) == result
    assert not result["functional"] and not result["formal_ok"] and not result["place_route_ok"]
    assert result["proxy_reward_v0"] == -1000
    assert evaluator.evaluate(candidate, benchmark="addpipe32")["cache_hit"]
    assert len(calls) == 1
