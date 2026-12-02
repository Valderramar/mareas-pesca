"""Convierte data/modelo_corral.json en js/modelo.js (para que la app funcione sin servidor)."""
import json
from pathlib import Path

root = Path(__file__).resolve().parent.parent
m = json.loads((root / "data" / "modelo_corral.json").read_text(encoding="utf-8"))
js = "// Generado por tools/build_modelo.py desde data/modelo_corral.json. No editar a mano.\n"
js += "window.MODELO_CORRAL = " + json.dumps(m, ensure_ascii=False, indent=1) + ";\n"
(root / "js" / "modelo.js").write_text(js, encoding="utf-8")
print("js/modelo.js actualizado")
