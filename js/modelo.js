// Generado por tools/build_modelo.py desde data/modelo_corral.json. No editar a mano.
window.MODELO_CORRAL = {
 "nombre": "Valdivia (Bahia de Corral)",
 "fuente_ajuste": "mareografo SHOA de Corral (IOC 'corr', radar), medias horarias 2023-12 a 2026-11; Z0 = nivel medio sobre el nivel de reduccion de la tabla de Corral (tablademareas)",
 "Z0": 0.895,
 "constituyentes": {
  "SA": [
   0.0723,
   195.65
  ],
  "SSA": [
   0.0107,
   91.46
  ],
  "MM": [
   0.0025,
   256.93
  ],
  "MF": [
   0.0017,
   147.23
  ],
  "Q1": [
   0.0234,
   170.17
  ],
  "O1": [
   0.1123,
   189.0
  ],
  "P1": [
   0.0489,
   228.08
  ],
  "K1": [
   0.1599,
   233.88
  ],
  "2N2": [
   0.0144,
   36.91
  ],
  "MU2": [
   0.0229,
   40.07
  ],
  "N2": [
   0.1032,
   64.55
  ],
  "NU2": [
   0.0185,
   63.94
  ],
  "M2": [
   0.4322,
   90.08
  ],
  "L2": [
   0.0122,
   100.54
  ],
  "T2": [
   0.0094,
   84.59
  ],
  "S2": [
   0.1648,
   104.42
  ],
  "K2": [
   0.0496,
   97.5
  ],
  "M3": [
   0.0006,
   222.96
  ],
  "MN4": [
   0.0008,
   249.5
  ],
  "M4": [
   0.0008,
   182.26
  ],
  "MS4": [
   0.0012,
   231.3
  ],
  "M6": [
   0.0009,
   107.26
  ],
  "2MS6": [
   0.0012,
   176.91
  ]
 },
 "mareografo": {
  "codigo": "corr",
  "sensor": "rad",
  "cero_m": 4.177,
  "nota": "nivel de la tabla = lectura del radar - cero_m"
 },
 "ajuste": {
  "horas": 24901,
  "rms_m": 0.119,
  "extremos": {
   "extremos": 3822,
   "sesgo_hora_min": -0.1,
   "mediana_error_hora_min": 9.5,
   "p90_error_hora_min": 27.5,
   "pct_dentro_10_min": 52.3,
   "mediana_error_rango_cm": 3.2
  }
 },
 "meteo": {
  "cm_por_hPa": -1.6,
  "presion_ref_hPa": 1017.7,
  "tau_h": 72,
  "r2": 0.52,
  "nota": "nivel esperado - tabla = k*(P - P_ref) + (residuo medido ahora - k*(P_ahora - P_ref))*exp(-dt/tau)"
 },
 "validacion": {
  "extremos": 580,
  "sesgo_hora_min": -0.2,
  "mediana_error_hora_min": 10.4,
  "p90_error_hora_min": 30.8,
  "pct_dentro_10_min": 48.4,
  "mediana_error_rango_cm": 3.3,
  "meses": "2023-06 a 2023-11",
  "modelo_anterior": {
   "extremos": 580,
   "sesgo_hora_min": -4.4,
   "mediana_error_hora_min": 11.6,
   "p90_error_hora_min": 30.4,
   "pct_dentro_10_min": 43.1,
   "mediana_error_rango_cm": 5.3
  }
 }
};
