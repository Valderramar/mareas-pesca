"""Verifica que js/tide.js reproduce tools/tide.py (alturas y extremos)."""
import json
import subprocess
import sys
from datetime import datetime, timezone
from pathlib import Path

root = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(root / "tools"))
import tide  # noqa: E402

m = json.loads((root / "data" / "modelo_corral.json").read_text(encoding="utf-8"))
model = {"Z0": m["Z0"], "const": {k: tuple(v) for k, v in m["constituyentes"].items()}}

times = [datetime(2026, 12, 1, h, 7, tzinfo=timezone.utc) for h in range(0, 24, 3)]
times += [datetime(2027, 6, 15, 12, 0, tzinfo=timezone.utc), datetime(2028, 3, 1, 5, 30, tzinfo=timezone.utc)]
ms = [int(t.timestamp() * 1000) for t in times]
d0 = datetime(2026, 12, 1, tzinfo=timezone.utc)

js = f"""
const T = require('{root.as_posix()}/js/tide.js');
const m = {json.dumps(m)};
const p = new T.Predictor(m);
const ms = {json.dumps(ms)};
const t0 = {int(d0.timestamp() * 1000)};
console.log(JSON.stringify({{h: ms.map(x => p.height(x)), ex: p.extremes(t0, t0 + 2*86400000)}}));
"""
out = json.loads(subprocess.check_output(["node", "-e", js]))

maxdh = max(abs(a - tide.height(model, tide.jd(t))) for a, t in zip(out["h"], times))
pex = tide.extrema(model, tide.jd(d0), tide.jd(d0) + 2)
assert len(pex) == len(out["ex"]), (len(pex), len(out["ex"]))
maxdt = max(abs(e["t"] / 86400000 + 2440587.5 - p[0]) * 1440 for e, p in zip(out["ex"], pex))
print(f"diferencia maxima de altura JS-Python: {maxdh:.2e} m; de hora de extremos: {maxdt:.2f} min; extremos: {len(pex)}")
assert maxdh < 1e-6 and maxdt < 0.5
print("OK")
