"""Rebuild blinded artifacts from the base revision and replay the recorded scoring."""
import hashlib
import json
from pathlib import Path
import statistics
import subprocess
import tempfile

ROOT = Path(__file__).resolve().parents[1]
AUDIT = ROOT / "audit"
spec = json.loads((AUDIT / "protocol.json").read_text())
trials = json.loads((AUDIT / "trials.json").read_text())
diffs = json.loads((AUDIT / "diffs.json").read_text())
source = subprocess.check_output(
    ["git", "show", spec["base"] + ":shared/chart/record.ts"], cwd=ROOT
)
scores = {name: [] for name in spec["conditions"]}
for trial in trials:
    with tempfile.TemporaryDirectory() as temp:
        path = Path(temp) / "record.ts"
        path.write_bytes(source)
        diff = diffs[trial["diff"]].encode()
        assert hashlib.sha256(diff).hexdigest()[:10] == trial["diff"]
        subprocess.run(["patch", "--silent", "--batch", str(path)], input=diff, check=True, cwd=temp)
        subprocess.run([
            ROOT / "node_modules/.bin/tsc", "--ignoreConfig", "--strict",
            "--noUncheckedIndexedAccess", "--exactOptionalPropertyTypes", "--skipLibCheck",
            "--target", "es2022", "--module", "commonjs", "--removeComments", path
        ], cwd=ROOT, check=True)
        js = path.with_suffix(".js")
        assert hashlib.sha256(js.read_bytes()).hexdigest() == trial["jsSHA256"]
        probes = json.loads(subprocess.check_output(["node", AUDIT / "probe.cjs", js], cwd=ROOT))
        assert "".join(map(str, probes)) == trial["probeBits"]
        total = sum(probes) + trial["judgeBits"].count("1")
        assert total == trial["total"]
        scores[trial["condition"]].append(total)

winner = "C"
for name in ("C", "B", "A"):
    assert len(scores[name]) == 3
    median = statistics.median(scores[name])
    print(name, scores[name], "median", median)
    if median >= statistics.median(scores[winner]) + 2:
        winner = name
print("Keep", winner)
