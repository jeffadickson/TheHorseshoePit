// web/app.js — Interactive RAIN RFID Deep Dive controller
// Wires together:
//  1) Die photo region inspector & inline SVG transistor schematics
//  2) Real-time 60fps analog/RF physics canvases (Link, Gamma-plane, TRAM temp, FN cliff)
//  3) Live ngspice-45.2 (WASM) via eecircuit-engine for all 5 editable .cir netlists
//  4) Real Verilator-parity gen2_tag.wasm single-tag logic analyzer + multi-tag inventory lab

import { Simulation } from 'https://cdn.jsdelivr.net/npm/eecircuit-engine@1.9.0/dist/eecircuit-engine.mjs';
import {
  DIE_CONFIGS,
  renderRectifierSchematic,
  renderFgRectifierSchematic,
  renderKotaniVs597Schematic,
  renderBackscatterSchematic,
  renderPieSlicerSchematic,
  renderTramAndNvmSchematics,
} from './schematics.js';

// =============================================================================
// 0. SHARED OSCILLOSCOPE PLOTTER
// =============================================================================
const COLORS = ['#38bdf8', '#34d399', '#f59e0b', '#fb7185', '#a78bfa', '#e2e8f0'];

function formatEng(v, unit = '') {
  const a = Math.abs(v);
  if (a === 0) return '0' + unit;
  if (a >= 1) return v.toFixed(2) + unit;
  if (a >= 1e-3) return (v * 1e3).toFixed(2) + 'm' + unit;
  if (a >= 1e-6) return (v * 1e6).toFixed(1) + 'µ' + unit;
  if (a >= 1e-9) return (v * 1e9).toFixed(1) + 'n' + unit;
  return (v * 1e12).toFixed(1) + 'p' + unit;
}

function plotMultiTrace(canvas, tVals, series, xUnit = 's', yUnit = 'V') {
  const ctx = canvas.getContext('2d');
  const W = canvas.width, H = canvas.height;
  const pad = { l: 54, r: 34, t: 18, b: 32 };
  const pw = W - pad.l - pad.r, ph = H - pad.t - pad.b;

  ctx.fillStyle = '#080c14';
  ctx.fillRect(0, 0, W, H);

  if (!tVals || tVals.length < 2 || !series.length) {
    ctx.fillStyle = '#64748b';
    ctx.font = '13px JetBrains Mono, monospace';
    ctx.textAlign = 'center';
    ctx.fillText('Click "Run Real ngspice-45.2" to simulate this circuit in WebAssembly', W / 2, H / 2);
    return;
  }

  let ymin = Infinity, ymax = -Infinity;
  for (const s of series) {
    for (let i = 0; i < s.values.length; i++) {
      const v = s.values[i];
      if (v < ymin) ymin = v;
      if (v > ymax) ymax = v;
    }
  }
  if (ymax - ymin < 1e-6) { ymax += 0.5; ymin -= 0.5; }
  const margin = (ymax - ymin) * 0.08;
  ymin -= margin; ymax += margin;

  const tMin = tVals[0], tMax = tVals[tVals.length - 1];
  const tx = (t) => pad.l + ((t - tMin) / (tMax - tMin || 1)) * pw;
  const ty = (y) => pad.t + ph - ((y - ymin) / (ymax - ymin)) * ph;

  // Grid
  ctx.strokeStyle = '#1a2438';
  ctx.lineWidth = 1;
  ctx.font = '10.5px JetBrains Mono, monospace';
  ctx.fillStyle = '#64748b';
  for (let i = 0; i <= 4; i++) {
    const gy = pad.t + (ph * i) / 4;
    ctx.beginPath(); ctx.moveTo(pad.l, gy); ctx.lineTo(W - pad.r, gy); ctx.stroke();
    const val = ymax - ((ymax - ymin) * i) / 4;
    ctx.textAlign = 'right';
    ctx.fillText(val.toFixed(2) + yUnit, pad.l - 6, gy + 3);
  }
  for (let i = 0; i <= 5; i++) {
    const gx = pad.l + (pw * i) / 5;
    ctx.beginPath(); ctx.moveTo(gx, pad.t); ctx.lineTo(gx, H - pad.b); ctx.stroke();
    const tv = tMin + ((tMax - tMin) * i) / 5;
    ctx.textAlign = 'center';
    ctx.fillText(formatEng(tv, xUnit), gx, H - 10);
  }
  if (ymin < 0 && ymax > 0) {
    ctx.strokeStyle = '#334155';
    ctx.setLineDash([4, 3]);
    ctx.beginPath(); ctx.moveTo(pad.l, ty(0)); ctx.lineTo(W - pad.r, ty(0)); ctx.stroke();
    ctx.setLineDash([]);
  }

  // Traces (decimate cleanly if > 1500 pts for crisp drawing)
  const stride = Math.max(1, Math.floor(tVals.length / 1600));
  series.forEach((s, idx) => {
    ctx.strokeStyle = s.color || COLORS[idx % COLORS.length];
    ctx.lineWidth = s.width || 1.7;
    ctx.beginPath();
    for (let i = 0; i < tVals.length; i += stride) {
      const x = tx(tVals[i]), y = ty(s.values[i]);
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.stroke();
  });
}

// =============================================================================
// 1. DIE PHOTO EXPLORER & INLINE SCHEMATICS
// =============================================================================
let currentDie = 'monza_r6';
function renderDie(dieKey) {
  currentDie = dieKey;
  const cfg = DIE_CONFIGS[dieKey];
  document.getElementById('die-img').src = cfg.img;
  document.getElementById('die-credit').innerHTML =
    `${cfg.title} · ${cfg.credit} — <a href="${cfg.sourceUrl}" target="_blank">Read original teardown ↗</a>`;
  document.getElementById('btn-die-r6').classList.toggle('active', dieKey === 'monza_r6');
  document.getElementById('btn-die-m4').classList.toggle('active', dieKey === 'monza_4');

  const svg = document.getElementById('die-overlay');
  svg.innerHTML = cfg.regions.map((r, i) => `
    <g class="die-region ${i === 0 ? 'active' : ''}" data-idx="${i}">
      <rect x="${r.x}" y="${r.y}" width="${r.w}" height="${r.h}" rx="1.2"
            fill="${r.color}" fill-opacity="0.14" stroke="${r.color}" stroke-width="0.9"/>
      <rect x="${r.x + 1}" y="${r.y + 1}" width="${Math.min(r.w - 2, r.label.length * 1.65 + 4)}" height="4.8" rx="0.8"
            fill="rgba(8,12,20,0.82)"/>
      <text x="${r.x + 2.2}" y="${r.y + 4.3}" fill="${r.color}" font-size="2.7"
            font-family="JetBrains Mono, monospace" font-weight="600">${r.label}</text>
    </g>
  `).join('');

  const showRegion = (idx) => {
    const r = cfg.regions[idx];
    svg.querySelectorAll('.die-region').forEach((el, k) => el.classList.toggle('active', k === idx));
    document.getElementById('die-region-title').textContent = r.label;
    document.getElementById('die-region-title').style.color = r.color;
    document.getElementById('die-region-desc').textContent = r.desc;
    document.getElementById('die-region-specs').innerHTML = r.specs
      .map(([k, v]) => `<div class="spec-chip"><div class="k">${k}</div><div class="v">${v}</div></div>`)
      .join('');
  };

  svg.querySelectorAll('.die-region').forEach((el) => {
    const idx = Number(el.dataset.idx);
    el.addEventListener('mouseenter', () => showRegion(idx));
    el.addEventListener('click', () => showRegion(idx));
  });
  showRegion(0);
}

document.getElementById('btn-die-r6').addEventListener('click', () => renderDie('monza_r6'));
document.getElementById('btn-die-m4').addEventListener('click', () => renderDie('monza_4'));
renderDie('monza_r6');

// Inject SVG schematics
document.getElementById('sch-rectifier').innerHTML = renderRectifierSchematic();
document.getElementById('sch-fg-rect').innerHTML = renderFgRectifierSchematic();
document.getElementById('sch-kotani-597').innerHTML = renderKotaniVs597Schematic();
document.getElementById('sch-backscatter').innerHTML = renderBackscatterSchematic();
document.getElementById('sch-pie').innerHTML = renderPieSlicerSchematic();
const tnSch = renderTramAndNvmSchematics();
document.getElementById('sch-tram').innerHTML = tnSch.tram;
document.getElementById('sch-nvm').innerHTML = tnSch.nvm;

// =============================================================================
// 2. CHAPTER 01 — REAL-TIME RF LINK & AUTOTUNE EXPLORER
// =============================================================================
let autoTuneOn = true;
function computeLinkAt(distM, eirpDbm, detunePf, iloadUa, autoTune) {
  const f = 915e6, lam = 3e8 / f;
  const fsplDb = 20 * Math.log10((4 * Math.PI * distM) / lam);
  // Effective detuning after AutoTune (AutoTune cancels up to ±0.25 pF)
  const effDetune = autoTune ? Math.sign(detunePf) * Math.max(0, Math.abs(detunePf) - 0.25) : detunePf;
  // Series impedance matching at 915 MHz: Z_ant = 18 + j175, Z_chip = 18 - j(1/(w*(1pF + dC)))
  const w = 2 * Math.PI * f;
  const cEff = Math.max(0.35e-12, 1.0e-12 + effDetune * 1e-12);
  const xChip = -1 / (w * cEff);
  const xAnt = 174; // matches 1.0 pF
  const rChip = 18, rAnt = 18;
  // Power transmission coeff tau = 4 R_ant R_chip / |Z_ant + Z_chip|^2
  const denom = Math.pow(rAnt + rChip, 2) + Math.pow(xAnt + xChip, 2);
  const tau = (4 * rAnt * rChip) / denom;
  const tauDb = 10 * Math.log10(Math.max(1e-4, tau));

  const gTagDb = 2.15, polLossDb = -3.0;
  const pChipDbm = eirpDbm + gTagDb + polLossDb + tauDb - fsplDb;
  const pChipW = Math.pow(10, (pChipDbm - 30) / 10);
  const rPar = 2000;
  const vPk = Math.sqrt(2 * pChipW * rPar);
  // 5-stage cross-coupled rectifier behavioral model with ~1.55V shunt clamp
  const vOpen = Math.max(0, 5 * (2 * vPk - 0.14));
  const rOut = 95e3;
  let vdd = Math.max(0, vOpen - (iloadUa * 1e-6) * rOut);
  if (vdd > 1.55) vdd = 1.55 + 0.08 * Math.tanh((vdd - 1.55) * 4);
  return { pChipDbm, pChipW, vPk, vdd, tau };
}

function updateLinkExplorer() {
  const dist = Number(document.getElementById('sl-dist').value);
  const eirp = Number(document.getElementById('sl-eirp').value);
  const detune = Number(document.getElementById('sl-detune').value);
  const iload = Number(document.getElementById('sl-iload').value);

  const eirpW = Math.pow(10, (eirp - 30) / 10);
  document.getElementById('val-dist').textContent = `${dist.toFixed(1)} m`;
  document.getElementById('val-eirp').textContent = `${eirp.toFixed(1)} dBm (${eirpW.toFixed(1)} W)`;
  document.getElementById('val-detune').textContent = `${detune >= 0 ? '+' : ''}${detune.toFixed(2)} pF`;
  document.getElementById('val-iload').textContent = `${iload.toFixed(1)} µA`;

  const r = computeLinkAt(dist, eirp, detune, iload, autoTuneOn);
  document.getElementById('m-pchip').textContent = `${r.pChipDbm.toFixed(1)} dBm (${(r.pChipW * 1e6).toFixed(1)} µW)`;
  document.getElementById('m-vpk').textContent = `${(r.vPk * 1e3).toFixed(0)} mV`;
  const vddEl = document.getElementById('m-vdd');
  vddEl.textContent = `${r.vdd.toFixed(2)} V`;
  vddEl.className = 'm-val ' + (r.vdd >= 0.85 ? 'ok' : r.vdd >= 0.55 ? 'warn' : 'bad');
  document.getElementById('m-match').textContent = `${(r.tau * 100).toFixed(0)}% coupled`;

  const stEl = document.getElementById('m-chipst');
  if (r.pChipDbm >= -17 && r.vdd >= 0.95) { stEl.textContent = 'READ + WRITE'; stEl.className = 'm-val ok'; }
  else if (r.pChipDbm >= -22.5 && r.vdd >= 0.80) { stEl.textContent = 'READ ONLY'; stEl.className = 'm-val warn'; }
  else { stEl.textContent = 'POWER OFF'; stEl.className = 'm-val bad'; }

  // Plot VDD vs Distance (0.5 .. 15 m) comparing AutoTune ON vs OFF
  const cv = document.getElementById('cv-link');
  const ctx = cv.getContext('2d');
  const W = cv.width, H = cv.height;
  const pad = { l: 54, r: 20, t: 20, b: 32 };
  const pw = W - pad.l - pad.r, ph = H - pad.t - pad.b;
  ctx.fillStyle = '#080c14'; ctx.fillRect(0, 0, W, H);

  const tx = (d) => pad.l + ((d - 0.5) / 14.5) * pw;
  const ty = (v) => pad.t + ph - (Math.min(1.8, Math.max(0, v)) / 1.8) * ph;

  // Grid
  ctx.strokeStyle = '#1a2438'; ctx.lineWidth = 1;
  ctx.font = '11px JetBrains Mono, monospace'; ctx.fillStyle = '#64748b';
  for (let v = 0; v <= 1.8; v += 0.45) {
    ctx.beginPath(); ctx.moveTo(pad.l, ty(v)); ctx.lineTo(W - pad.r, ty(v)); ctx.stroke();
    ctx.textAlign = 'right'; ctx.fillText(v.toFixed(2) + 'V', pad.l - 6, ty(v) + 4);
  }
  for (let d = 1; d <= 15; d += 2) {
    ctx.beginPath(); ctx.moveTo(tx(d), pad.t); ctx.lineTo(tx(d), H - pad.b); ctx.stroke();
    ctx.textAlign = 'center'; ctx.fillText(d + 'm', tx(d), H - 10);
  }
  // POR threshold line (0.85 V)
  ctx.strokeStyle = '#f59e0b'; ctx.setLineDash([5, 4]);
  ctx.beginPath(); ctx.moveTo(pad.l, ty(0.85)); ctx.lineTo(W - pad.r, ty(0.85)); ctx.stroke();
  ctx.setLineDash([]);
  ctx.fillStyle = '#f59e0b'; ctx.textAlign = 'left';
  ctx.fillText('POR Wake Threshold (0.85 V)', pad.l + 8, ty(0.85) - 5);

  // Curve without AutoTune (dashed dim)
  ctx.strokeStyle = 'rgba(251, 113, 133, 0.55)'; ctx.lineWidth = 1.6; ctx.setLineDash([4, 3]);
  ctx.beginPath();
  for (let d = 0.5; d <= 15; d += 0.15) {
    const pt = computeLinkAt(d, eirp, detune, iload, false);
    if (d === 0.5) ctx.moveTo(tx(d), ty(pt.vdd)); else ctx.lineTo(tx(d), ty(pt.vdd));
  }
  ctx.stroke(); ctx.setLineDash([]);

  // Active curve
  ctx.strokeStyle = '#38bdf8'; ctx.lineWidth = 2.4;
  ctx.beginPath();
  for (let d = 0.5; d <= 15; d += 0.15) {
    const pt = computeLinkAt(d, eirp, detune, iload, autoTuneOn);
    if (d === 0.5) ctx.moveTo(tx(d), ty(pt.vdd)); else ctx.lineTo(tx(d), ty(pt.vdd));
  }
  ctx.stroke();

  // Current distance marker
  ctx.strokeStyle = '#34d399'; ctx.lineWidth = 1.2;
  ctx.beginPath(); ctx.moveTo(tx(dist), pad.t); ctx.lineTo(tx(dist), H - pad.b); ctx.stroke();
  ctx.fillStyle = '#34d399';
  ctx.beginPath(); ctx.arc(tx(dist), ty(r.vdd), 5, 0, Math.PI * 2); ctx.fill();

  ctx.textAlign = 'right';
  ctx.fillStyle = '#38bdf8'; ctx.fillText('─── VDD (AutoTune ' + (autoTuneOn ? 'ON' : 'OFF') + ')', W - 26, pad.t + 14);
  ctx.fillStyle = '#fb7185'; ctx.fillText('- - VDD (No AutoTune)', W - 26, pad.t + 30);
}

document.getElementById('btn-autotune').addEventListener('click', (e) => {
  autoTuneOn = !autoTuneOn;
  e.target.textContent = 'AutoTune: ' + (autoTuneOn ? 'ON' : 'OFF');
  e.target.classList.toggle('active', autoTuneOn);
  updateLinkExplorer();
});
['sl-dist', 'sl-eirp', 'sl-detune', 'sl-iload'].forEach(id =>
  document.getElementById(id).addEventListener('input', updateLinkExplorer)
);
updateLinkExplorer();

// =============================================================================
// 3. CHAPTER 02 — COMPLEX GAMMA-PLANE (ASK vs PSK)
// =============================================================================
function cDiv(a, b) {
  const d = b.re * b.re + b.im * b.im;
  return { re: (a.re * b.re + a.im * b.im) / d, im: (a.im * b.re - a.re * b.im) / d };
}
function calcGamma(zLoad, zAnt) {
  // Power-wave reflection coeff: (Z_L - Z_A*) / (Z_L + Z_A)
  const num = { re: zLoad.re - zAnt.re, im: zLoad.im + zAnt.im };
  const den = { re: zLoad.re + zAnt.re, im: zLoad.im + zAnt.im };
  return cDiv(num, den);
}
function parImpedance(rPar, cPar, w) {
  // Y = 1/R + j*w*C -> Z = 1/Y
  const g = 1 / rPar, b = w * cPar;
  const d = g * g + b * b;
  return { re: g / d, im: -b / d };
}

function updateGammaPlane() {
  const rAsk = Number(document.getElementById('sl-rask').value);
  const cPsk = Number(document.getElementById('sl-cpsk').value) * 1e-12;
  document.getElementById('val-rask').textContent = `${rAsk} Ω`;
  document.getElementById('val-cpsk').textContent = `${(cPsk * 1e12).toFixed(2)} pF`;

  const w = 2 * Math.PI * 915e6;
  const z0 = parImpedance(2000, 1.0e-12, w);
  const zAnt = { re: z0.re, im: -z0.im }; // Conjugate matched to state 0
  const g0 = calcGamma(z0, zAnt); // (0, 0)

  const rAskEff = 1 / (1 / 2000 + 1 / rAsk);
  const zAsk = parImpedance(rAskEff, 1.0e-12, w);
  const gAsk = calcGamma(zAsk, zAnt);

  const zPsk = parImpedance(2000, 1.0e-12 + cPsk, w);
  const gPsk = calcGamma(zPsk, zAnt);

  const askRcs = (gAsk.re - g0.re) ** 2 + (gAsk.im - g0.im) ** 2;
  const askPwr = Math.max(0, 1 - (gAsk.re ** 2 + gAsk.im ** 2));
  const pskRcs = (gPsk.re - g0.re) ** 2 + (gPsk.im - g0.im) ** 2;
  const pskPwr = Math.max(0, 1 - (gPsk.re ** 2 + gPsk.im ** 2));

  document.getElementById('m-ask-rcs').textContent = askRcs.toFixed(2);
  document.getElementById('m-ask-pwr').textContent = `${(askPwr * 100).toFixed(0)}%`;
  document.getElementById('m-psk-rcs').textContent = pskRcs.toFixed(2);
  document.getElementById('m-psk-pwr').textContent = `${(pskPwr * 100).toFixed(0)}%`;

  const cv = document.getElementById('cv-gamma');
  const ctx = cv.getContext('2d');
  const W = cv.width, H = cv.height;
  const cx = W / 2, cy = H / 2, R = Math.min(W, H) * 0.40;
  ctx.fillStyle = '#080c14'; ctx.fillRect(0, 0, W, H);

  // Unit circle (|Gamma| = 1 -> 0% harvested power)
  ctx.strokeStyle = '#334155'; ctx.lineWidth = 1.5;
  ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.stroke();
  // 50% harvested power circle (|Gamma| = 0.707)
  ctx.strokeStyle = 'rgba(52, 211, 153, 0.35)'; ctx.setLineDash([4, 4]);
  ctx.beginPath(); ctx.arc(cx, cy, R * 0.707, 0, Math.PI * 2); ctx.stroke();
  ctx.setLineDash([]);
  // Axes
  ctx.strokeStyle = '#1e293b'; ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(cx - R - 14, cy); ctx.lineTo(cx + R + 14, cy); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(cx, cy - R - 14); ctx.lineTo(cx, cy + R + 14); ctx.stroke();

  ctx.font = '10.5px JetBrains Mono, monospace'; ctx.fillStyle = '#64748b';
  ctx.textAlign = 'center';
  ctx.fillText('|Γ|=1 (0% power)', cx, cy - R - 6);
  ctx.fillStyle = '#34d399';
  ctx.fillText('50% power circle', cx, cy - R * 0.707 - 5);
  ctx.fillStyle = '#64748b';
  ctx.textAlign = 'left'; ctx.fillText('+1 (Open)', cx + R + 5, cy + 4);
  ctx.textAlign = 'right'; ctx.fillText('-1 (Short)', cx - R - 5, cy + 4);

  const px = (g) => cx + g.re * R;
  const py = (g) => cy - g.im * R;

  // Draw PSK locus curve
  ctx.strokeStyle = 'rgba(52, 211, 153, 0.3)'; ctx.lineWidth = 1.5;
  ctx.beginPath();
  for (let c = 0; c <= 2.0; c += 0.05) {
    const g = calcGamma(parImpedance(2000, (1.0 + c) * 1e-12, w), zAnt);
    if (c === 0) ctx.moveTo(px(g), py(g)); else ctx.lineTo(px(g), py(g));
  }
  ctx.stroke();

  // Vectors
  ctx.strokeStyle = '#fb7185'; ctx.lineWidth = 2.4;
  ctx.beginPath(); ctx.moveTo(px(g0), py(g0)); ctx.lineTo(px(gAsk), py(gAsk)); ctx.stroke();
  ctx.strokeStyle = '#34d399'; ctx.lineWidth = 2.4;
  ctx.beginPath(); ctx.moveTo(px(g0), py(g0)); ctx.lineTo(px(gPsk), py(gPsk)); ctx.stroke();

  // Points
  ctx.fillStyle = '#38bdf8'; ctx.beginPath(); ctx.arc(px(g0), py(g0), 5, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#fb7185'; ctx.beginPath(); ctx.arc(px(gAsk), py(gAsk), 6, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#34d399'; ctx.beginPath(); ctx.arc(px(gPsk), py(gPsk), 6, 0, Math.PI * 2); ctx.fill();

  ctx.font = '11px JetBrains Mono, monospace';
  ctx.fillStyle = '#38bdf8'; ctx.textAlign = 'left'; ctx.fillText('Γ₀ (Matched)', px(g0) + 8, py(g0) + 14);
  ctx.fillStyle = '#fb7185'; ctx.fillText('Γ₁ ASK', px(gAsk) + 8, py(gAsk) - 6);
  ctx.fillStyle = '#34d399'; ctx.fillText('Γ₁ PSK', px(gPsk) + 8, py(gPsk) + 4);
}
['sl-rask', 'sl-cpsk'].forEach(id => document.getElementById(id).addEventListener('input', updateGammaPlane));
updateGammaPlane();

// =============================================================================
// 4. CHAPTER 04 — INTERACTIVE TRAM TEMPERATURE & FN TUNNELING CLIFF
// =============================================================================
function updateTramTemp() {
  const tempC = Number(document.getElementById('sl-temp').value);
  const dropS = Number(document.getElementById('sl-drop').value);
  document.getElementById('val-temp').textContent = `${tempC} °C`;
  document.getElementById('val-drop').textContent = `${dropS.toFixed(1)} s`;

  // Leakage doubles every ~9 degC around 25 C
  const leakScale = Math.pow(2, (tempC - 25) / 9);
  const tauS2 = 6.5 / leakScale;
  const tauS1 = 1.6 / leakScale;
  const tDropStart = 0.5, tDropEnd = 0.5 + dropS;

  const tArr = [], s2Arr = [], s1Arr = [], s0Arr = [];
  const tMax = Math.max(5.0, tDropEnd + 1.2);
  for (let i = 0; i <= 250; i++) {
    const t = (tMax * i) / 250;
    tArr.push(t);
    const rfOn = t < tDropStart || t > tDropEnd;
    // S0 drops instantly on RF loss
    s0Arr.push(rfOn ? (t < tDropStart ? 1.1 : 0.0) : 0.0);
    // S1 decays continuously from t=0 (not refreshed while powered)
    s1Arr.push(1.1 * Math.exp(-t / tauS1));
    // S2 refreshed while RF on, decays only during dropout
    if (t < tDropStart) s2Arr.push(1.1);
    else if (t <= tDropEnd) s2Arr.push(1.1 * Math.exp(-(t - tDropStart) / tauS2));
    else {
      const vAtWake = 1.1 * Math.exp(-dropS / tauS2);
      s2Arr.push(vAtWake >= 0.45 ? 1.1 : 0.0);
    }
  }
  const cv = document.getElementById('cv-tram-temp');
  plotMultiTrace(cv, tArr, [
    { name: 'S2/S3', values: s2Arr, color: '#34d399', width: 2.2 },
    { name: 'S1',    values: s1Arr, color: '#f59e0b', width: 2.0 },
    { name: 'S0',    values: s0Arr, color: '#fb7185', width: 1.5 },
  ], 's', 'V');

  // Annotate threshold & dropout window
  const ctx = cv.getContext('2d');
  const padL = 54, pw = cv.width - 70, padT = 18, ph = cv.height - 50;
  const x1 = padL + (tDropStart / tMax) * pw;
  const x2 = padL + (tDropEnd / tMax) * pw;
  ctx.fillStyle = 'rgba(251, 113, 133, 0.12)';
  ctx.fillRect(x1, padT, x2 - x1, ph);
  ctx.fillStyle = '#fda4af'; ctx.font = '10px JetBrains Mono, monospace'; ctx.textAlign = 'center';
  ctx.fillText('RF NULL', (x1 + x2) / 2, padT + 12);
}

function updateFnCliff() {
  const vcg = Number(document.getElementById('sl-vcg').value);
  const alpha = Number(document.getElementById('sl-alpha').value) / 100;
  document.getElementById('val-vcg').textContent = `${vcg.toFixed(1)} V`;
  document.getElementById('val-alpha').textContent = `${Math.round(alpha * 100)}%`;

  const toxNm = 6.5;
  const eTun = (vcg * alpha) / (toxNm * 0.1); // MV/cm (1 V / 6.5 nm = 1.538 MV/cm)
  const eCoup = (vcg * (1 - alpha)) / (toxNm * 0.1);
  const B = 245;
  const log10J = (E) => Math.log10(Math.max(1e-30, 8e-5 * E * E * Math.exp(-B / Math.max(0.5, E))));

  const cv = document.getElementById('cv-fn-cliff');
  const ctx = cv.getContext('2d');
  const W = cv.width, H = cv.height;
  const pad = { l: 56, r: 34, t: 18, b: 32 };
  const pw = W - pad.l - pad.r, ph = H - pad.t - pad.b;
  ctx.fillStyle = '#080c14'; ctx.fillRect(0, 0, W, H);

  const tx = (e) => pad.l + ((e - 2) / 14) * pw;
  const ty = (lj) => pad.t + ph - ((Math.max(-28, Math.min(-6, lj)) + 28) / 22) * ph;

  ctx.strokeStyle = '#1a2438'; ctx.lineWidth = 1;
  ctx.font = '10px JetBrains Mono, monospace'; ctx.fillStyle = '#64748b';
  for (let lj = -26; lj <= -6; lj += 5) {
    ctx.beginPath(); ctx.moveTo(pad.l, ty(lj)); ctx.lineTo(W - pad.r, ty(lj)); ctx.stroke();
    ctx.textAlign = 'right'; ctx.fillText(`10^${lj}A`, pad.l - 5, ty(lj) + 3);
  }
  for (let e = 2; e <= 16; e += 2) {
    ctx.beginPath(); ctx.moveTo(tx(e), pad.t); ctx.lineTo(tx(e), H - pad.b); ctx.stroke();
    ctx.textAlign = 'center'; ctx.fillText(`${e} MV/cm`, tx(e), H - 10);
  }

  ctx.strokeStyle = '#a78bfa'; ctx.lineWidth = 2.2;
  ctx.beginPath();
  for (let e = 2.5; e <= 16; e += 0.15) {
    const x = tx(e), y = ty(log10J(e));
    if (e === 2.5) ctx.moveTo(x, y); else ctx.lineTo(x, y);
  }
  ctx.stroke();

  // Operating points: tunnel cap vs coupling cap
  const ljTun = log10J(eTun), ljCoup = log10J(Math.max(2.5, eCoup));
  ctx.fillStyle = '#34d399'; ctx.beginPath(); ctx.arc(tx(eTun), ty(ljTun), 5.5, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#38bdf8'; ctx.beginPath(); ctx.arc(tx(Math.max(2.5, eCoup)), ty(ljCoup), 5, 0, Math.PI * 2); ctx.fill();
  ctx.textAlign = 'right'; ctx.fillStyle = '#34d399';
  ctx.fillText(`Tunnel Ox: ${eTun.toFixed(1)} MV/cm`, W - 20, pad.t + 14);
  ctx.fillStyle = '#38bdf8';
  ctx.fillText(`Coupling Ox: ${eCoup.toFixed(1)} MV/cm`, W - 20, pad.t + 28);

  const iTun = 8e-5 * eTun * eTun * Math.exp(-B / Math.max(0.5, eTun));
  const tWriteMs = (60e-15 * 1.0) / Math.max(1e-20, iTun) * 1e3;
  document.getElementById('fn-readout').innerHTML =
    `At <code>V_CG=${vcg.toFixed(1)}V</code> (α=${Math.round(alpha * 100)}%): Tunnel field = <code>${eTun.toFixed(1)} MV/cm</code> ` +
    `(<code>${formatEng(iTun, 'A')}</code> → ~${tWriteMs > 1e4 ? '>10s (no write)' : tWriteMs.toFixed(1) + ' ms'} per 1V shift), ` +
    `while coupling oxide sits safely at <code>${eCoup.toFixed(1)} MV/cm</code>.`;
}

['sl-temp', 'sl-drop'].forEach(id => document.getElementById(id).addEventListener('input', updateTramTemp));
['sl-vcg', 'sl-alpha'].forEach(id => document.getElementById(id).addEventListener('input', updateFnCliff));
updateTramTemp();
updateFnCliff();

// =============================================================================
// 5. REAL NGSPICE-45.2 (WASM) WORKBENCH FOR ALL 5 .CIR CIRCUITS
// =============================================================================
const SPICE_SPECS = {
  '01': {
    file: './spice/01_rectifier_915mhz.cir',
    traces: [
      { var: 'v(rf_p)', label: 'v(rf_p) RF In', color: 'rgba(245,158,11,0.32)', width: 0.9 },
      { var: 'v(v1)',   label: 'v(v1) Stg 1',   color: '#64748b' },
      { var: 'v(v2)',   label: 'v(v2) Stg 2',   color: '#a78bfa' },
      { var: 'v(v3)',   label: 'v(v3) Stg 3',   color: '#38bdf8' },
      { var: 'v(vdd)',  label: 'v(vdd) DC Out', color: '#34d399', width: 2.3 },
    ],
  },
  '02': {
    file: './spice/02_backscatter_ask_psk.cir',
    traces: [
      { var: 'v(mod_ctrl)', label: 'TX_BIT (mod_ctrl)', color: '#64748b' },
      { var: 'v(rf_ask_p)', label: 'RF ASK Envelope',   color: 'rgba(251,113,133,0.45)', width: 1.0 },
      { var: 'v(vdd_ask)',  label: 'VDD ASK (sags!)',   color: '#fb7185', width: 2.4 },
      { var: 'v(vdd_psk)',  label: 'VDD PSK (healthy)', color: '#34d399', width: 2.4 },
    ],
  },
  '03': {
    file: './spice/03_envelope_pie_slicer.cir',
    traces: [
      { var: 'v(rf_env)',     label: 'RF Envelope (PIE)', color: '#f59e0b' },
      { var: 'v(vdd_holdup)', label: 'VDD 1nF Hold-Up',   color: '#34d399', width: 2.2 },
      { var: 'v(env_slow)',   label: 'Slow Avg Thresh',   color: '#a78bfa' },
      { var: 'v(data_out)',   label: 'Sliced DATA_OUT',   color: '#38bdf8', width: 2.0 },
    ],
  },
  '04': {
    file: './spice/04_tram_persistence.cir',
    traces: [
      { var: 'v(rf_ok)',   label: 'RF Power ON/OFF',  color: '#475569' },
      { var: 'v(cap_s2)',  label: 'S2 Cap (2 pF)',    color: '#38bdf8', width: 2.0 },
      { var: 'v(flag_s2)', label: 'S2 Flag (recovers B!)', color: '#34d399', width: 2.3 },
      { var: 'v(cap_s1)',  label: 'S1 Cap (0.5 pF)',  color: '#f59e0b', width: 1.8 },
      { var: 'v(flag_s1)', label: 'S1 Flag (resets A)', color: '#fb7185', width: 1.8 },
    ],
  },
  '05': {
    file: './spice/05_single_poly_nvm_fn.cir',
    traces: [
      { var: 'v(vcg)',         label: 'V_CG (Prog +9.9V)',  color: 'rgba(56,189,248,0.5)' },
      { var: 'v(vtun)',        label: 'V_TUN (Erase +9.9V)',color: 'rgba(251,113,133,0.5)' },
      { var: 'v(vfg)',         label: 'Floating Gate V_FG', color: '#f59e0b', width: 2.3 },
      { var: 'v(v_sense_out)', label: 'BSIM4 pFET Readout', color: '#34d399', width: 2.4 },
    ],
  },
  '06': {
    file: './spice/06_fg_vt_trimmed_rectifier.cir',
    traces: [
      { var: 'v(rfp)',         label: 'RF In (340 mVpk)',      color: 'rgba(148,163,184,0.35)', width: 1.0 },
      { var: 'v(vdd_untrim)',  label: 'Untrimmed (Vtrim=0V)',  color: '#f59e0b', width: 2.0 },
      { var: 'v(vdd_fg_opt)',  label: 'FG Optimal (+0.34V)',   color: '#34d399', width: 2.5 },
      { var: 'v(vdd_fg_over)', label: 'Over-Trimmed (+0.68V)', color: '#fb7185', width: 2.0 },
    ],
  },
  '07': {
    file: './spice/07_kotani_vs_impinj597.cir',
    traces: [
      { var: 'v(vdd_diode)',  label: 'Diode-Connected Baseline',       color: '#f59e0b', width: 2.0 },
      { var: 'v(vdd_kotani)', label: 'Kotani 4-T Bridge (JSSC 2009)',  color: '#38bdf8', width: 2.4 },
      { var: 'v(vdd_597)',    label: "Impinj '597 2-T Series Sync",    color: '#34d399', width: 2.5 },
    ],
  },
  '08': {
    file: './spice/08_por_hysteresis.cir',
    traces: [
      { var: 'v(vdd)',    label: 'VDD (Ramp + Notches + Null)', color: '#38bdf8', width: 2.0 },
      { var: 'v(v_trip)', label: 'v_trip (Hysteresis Tap)',     color: '#f59e0b', width: 1.5 },
      { var: 'v(rst_n)',  label: 'rst_n (0.97V↑ / 0.72V↓)',     color: '#34d399', width: 2.5 },
    ],
  },
};

const origNetlists = {};
let spiceQueue = Promise.resolve();

async function initSpiceBench() {
  const stEl = document.getElementById('st-spice');
  try {
    // Preload all 5 .cir files into textareas
    await Promise.all(Object.entries(SPICE_SPECS).map(async ([k, spec]) => {
      const txt = await (await fetch(spec.file)).text();
      origNetlists[k] = txt;
      document.getElementById('nl-' + k).value = txt;
      document.getElementById('leg-' + k).innerHTML = spec.traces
        .map(tr => `<span class="legend-item"><span class="swatch" style="background:${tr.color}"></span>${tr.label}</span>`)
        .join('');
      plotMultiTrace(document.getElementById('cv-sp-' + k), null, []);
    }));

    stEl.textContent = 'READY';
    stEl.className = 'pill ok';

    // Auto-run all 8 BSIM4 ngspice circuits on load
    runSpiceCircuit('01');
    runSpiceCircuit('06');
    runSpiceCircuit('07');
    runSpiceCircuit('02');
    runSpiceCircuit('03');
    runSpiceCircuit('08');
    runSpiceCircuit('04');
    runSpiceCircuit('05');
  } catch (err) {
    stEl.textContent = 'ERROR';
    stEl.className = 'pill err';
    console.error('ngspice init error:', err);
  }
}

function runSpiceCircuit(key) {
  const btn = document.querySelector(`[data-run-spice="${key}"]`);
  const meta = document.getElementById('meta-' + key);
  const spec = SPICE_SPECS[key];
  const netlist = document.getElementById('nl-' + key).value;

  spiceQueue = spiceQueue.then(async () => {
    if (btn) btn.disabled = true;
    meta.textContent = 'Running ngspice-45.2 (WASM)...';
    const t0 = performance.now();
    try {
      const sim = new Simulation();
      await sim.start();
      sim.setNetList(netlist);
      const res = await sim.runSim();
      const dt = Math.round(performance.now() - t0);
      const errs = sim.getError();

      const timeObj = res.data.find(d => d.name === 'time');
      const series = spec.traces.map(tr => {
        const found = res.data.find(d => d.name.toLowerCase() === tr.var.toLowerCase());
        return found ? { ...tr, values: found.values } : null;
      }).filter(Boolean);

      plotMultiTrace(document.getElementById('cv-sp-' + key), timeObj?.values, series);
      meta.textContent = errs.length
        ? `ngspice warning/err (${dt} ms): ${errs[0]}`
        : `ngspice-45.2 WASM solved ${res.numPoints} points in ${dt} ms`;
    } catch (e) {
      meta.textContent = 'SPICE error: ' + e.message;
    } finally {
      if (btn) btn.disabled = false;
    }
  });
}

document.querySelectorAll('[data-run-spice]').forEach(btn => {
  btn.addEventListener('click', () => runSpiceCircuit(btn.dataset.runSpice));
});
document.querySelectorAll('[data-reset-spice]').forEach(btn => {
  btn.addEventListener('click', () => {
    const k = btn.dataset.resetSpice;
    document.getElementById('nl-' + k).value = origNetlists[k];
    runSpiceCircuit(k);
  });
});
initSpiceBench();

// =============================================================================
// 6. CHAPTER 05 — REAL GEN2_TAG.WASM (VERILATOR-PARITY) LABS A & B
// =============================================================================
const STATE_NAMES = ['READY', 'ARBITRATE', 'REPLY', 'ACKNOWLEDGED', 'OPEN', 'SECURED', 'KILLED'];
let wasmExports = null;

// Single-tag Logic Analyzer state
let laHistory = [];
let laTramV = 0.0;
let laLastRn16 = 0;

function laLog(msg, cls = '') {
  const el = document.getElementById('la-log');
  el.innerHTML += `<div class="${cls}">${msg}</div>`;
  el.scrollTop = el.scrollHeight;
}

function laRecord(cmdLabel, txLabel, rfOn = 1) {
  const st = wasmExports.tag_get(0, 0);
  const flags = wasmExports.tag_get(0, 4);
  const s2 = (flags >> 2) & 1;
  const sl = wasmExports.tag_get(0, 52);
  const locks = wasmExports.tag_get(0, 56);
  const epcLo = (wasmExports.tag_get(0, 72) >>> 0) & 0xFFFF;
  const rv = wasmExports.tag_get(0, 32);
  const rt = wasmExports.tag_get(0, 36);
  const rd = wasmExports.tag_get(0, 40) >>> 0;
  const crc = wasmExports.tag_get(0, 44) >>> 0;

  if (rfOn && s2) laTramV = 1.1;
  else if (rfOn && !s2) laTramV = 0.0;

  if (rv && (rt === 1 || rt === 3)) laLastRn16 = rd;

  document.getElementById('la-state').textContent = STATE_NAMES[st] || '?';
  document.getElementById('la-state').className = 'm-val ' + (st === 3 || st === 4 ? 'ok' : st === 6 ? 'bad' : st === 2 ? 'warn' : '');
  document.getElementById('la-flag').textContent = `${s2 ? 'B (1)' : 'A (0)'} / SL=${sl}`;
  document.getElementById('la-flag').className = 'm-val ' + (s2 ? 'ok' : '');
  document.getElementById('la-tram').textContent = `${laTramV.toFixed(2)} V`;
  document.getElementById('la-epc').textContent = `0x${epcLo.toString(16).toUpperCase().padStart(4,'0')} (${locks & 1 ? 'LOCKED' : 'Open'})`;
  document.getElementById('la-epc').className = 'm-val ' + (locks & 1 ? 'warn' : '');
  document.getElementById('la-crc').textContent = '0x' + crc.toString(16).toUpperCase().padStart(4, '0');

  laHistory.push({ cmd: cmdLabel, tx: txLabel, rfOn, st, s2, tramV: laTramV });
  if (laHistory.length > 14) laHistory.shift();
  drawLogicAnalyzer();
}

function drawLogicAnalyzer() {
  const cv = document.getElementById('cv-la');
  const ctx = cv.getContext('2d');
  const W = cv.width, H = cv.height;
  ctx.fillStyle = '#080c14'; ctx.fillRect(0, 0, W, H);

  const lanes = [
    { name: 'RF Power',    y: 16,  h: 24, color: '#f59e0b' },
    { name: 'Reader Cmd',  y: 52,  h: 26, color: '#38bdf8' },
    { name: 'Tag Reply',   y: 90,  h: 26, color: '#a78bfa' },
    { name: 'FSM State',   y: 128, h: 26, color: '#e2e8f0' },
    { name: 'Flag S2 A/B', y: 166, h: 26, color: '#34d399' },
    { name: 'TRAM Cap V',  y: 204, h: 30, color: '#34d399' },
  ];
  const left = 104, bw = (W - left - 16) / Math.max(8, laHistory.length);

  ctx.font = '11px JetBrains Mono, monospace';
  lanes.forEach(l => {
    ctx.fillStyle = '#94a3b8'; ctx.textAlign = 'right';
    ctx.fillText(l.name, left - 10, l.y + l.h / 2 + 4);
    ctx.strokeStyle = '#182235';
    ctx.beginPath(); ctx.moveTo(left, l.y + l.h + 5); ctx.lineTo(W - 12, l.y + l.h + 5); ctx.stroke();
  });

  laHistory.forEach((h, i) => {
    const x = left + i * bw;
    // RF power lane
    ctx.fillStyle = h.rfOn ? 'rgba(245,158,11,0.28)' : 'rgba(251,113,133,0.18)';
    ctx.fillRect(x + 2, lanes[0].y, bw - 4, lanes[0].h);
    ctx.fillStyle = h.rfOn ? '#fde68a' : '#fda4af'; ctx.textAlign = 'center';
    ctx.fillText(h.rfOn ? 'CW ON' : 'NULL', x + bw / 2, lanes[0].y + 16);

    // Reader Cmd
    ctx.fillStyle = 'rgba(56,189,248,0.15)';
    ctx.fillRect(x + 2, lanes[1].y, bw - 4, lanes[1].h);
    ctx.fillStyle = '#bae6fd';
    ctx.fillText(h.cmd, x + bw / 2, lanes[1].y + 17);

    // Tag Reply
    ctx.fillStyle = h.tx !== '—' ? 'rgba(167,139,250,0.25)' : 'rgba(15,23,42,0.5)';
    ctx.fillRect(x + 2, lanes[2].y, bw - 4, lanes[2].h);
    ctx.fillStyle = h.tx !== '—' ? '#ddd6fe' : '#475569';
    ctx.fillText(h.tx, x + bw / 2, lanes[2].y + 17);

    // FSM State
    const stCol = h.st === 3 ? '#34d399' : h.st === 2 ? '#f59e0b' : h.st === 6 ? '#fb7185' : '#cbd5e1';
    ctx.fillStyle = 'rgba(30,41,59,0.7)';
    ctx.fillRect(x + 2, lanes[3].y, bw - 4, lanes[3].h);
    ctx.fillStyle = stCol;
    ctx.fillText(STATE_NAMES[h.st].slice(0, 6), x + bw / 2, lanes[3].y + 17);

    // Flag S2
    ctx.fillStyle = h.s2 ? 'rgba(52,211,153,0.28)' : 'rgba(51,65,85,0.4)';
    ctx.fillRect(x + 2, lanes[4].y, bw - 4, lanes[4].h);
    ctx.fillStyle = h.s2 ? '#6ee7b7' : '#94a3b8';
    ctx.fillText(h.s2 ? 'B (1)' : 'A (0)', x + bw / 2, lanes[4].y + 17);

    // TRAM Cap voltage bar
    const bh = (h.tramV / 1.1) * (lanes[5].h - 4);
    ctx.fillStyle = h.tramV >= 0.45 ? '#34d399' : '#64748b';
    ctx.fillRect(x + 6, lanes[5].y + lanes[5].h - bh - 2, bw - 12, Math.max(2, bh));
  });
}

const RESP_LABELS = ['—', 'RN16', 'EPC+CRC', 'HANDLE', 'DATA', 'WR_OK', 'ERR:LOCK', 'ERR:PWR'];

function laReset(tramS2 = 0) {
  wasmExports.tag_reset(0, 0xBEEF, 0x3000, 0x3034257B, 0xF4001234, 0x56789ABC, 0xE2801190, 0x0000A5A5, 0xCAFEBABE, 0, tramS2, 0);
  laTramV = tramS2 ? 0.85 : 0.0;
  laLastRn16 = 0;
  laHistory = [];
  document.getElementById('la-log').innerHTML = '';
  laRecord('POR', '—', 1);
  laLog('Tag powered on (POR). EPC=3034257BF400123456789ABC, User=0xA5A5, TID=0xE2801190, Session S2=A.', 'r');
}

function laSend(label, cmdType, sess, tgt, q, updn, rn, data, pwrOk = 1) {
  wasmExports.tag_step(0, 1, cmdType, sess, tgt, q, updn, rn, data, 0, pwrOk);
  const rv = wasmExports.tag_get(0, 32);
  const rt = wasmExports.tag_get(0, 36);
  const rdOut = wasmExports.tag_get(0, 40) >>> 0;
  const tx = !rv ? '—' : (RESP_LABELS[rt] || '?');
  laRecord(label, tx, 1);
  const st = STATE_NAMES[wasmExports.tag_get(0, 0)];
  const s2 = (wasmExports.tag_get(0, 4) >> 2) & 1;
  const isErr = rt === 6 || rt === 7;
  laLog(`Reader → ${label}  |  Tag → ${tx} (0x${rdOut.toString(16).toUpperCase().padStart(4,'0')})  |  State=${st}, S2=${s2 ? 'B' : 'A'}`,
    isErr ? 'col' : (rt === 5 || (s2 && label.startsWith('QueryRep'))) ? 'ok' : rv ? 't' : 'r');
}

// =============================================================================
// Lab B — Multi-Tag Slotted ALOHA Inventory Arena (up to 100 WASM Tag Instances!)
// =============================================================================
let mtTags = [];
let mtTimer = null;
let mtQ = 4, mtQFloat = 4.0, mtSess = 2;
let mtSlotsOk = 0, mtSlotsEmpty = 0, mtSlotsColl = 0, mtElapsedMs = 0;
let mtPendingAck = null; // { id, rn16 } if reader just heard clean RN16
let mtInAcked = false;   // true if 1 tag is sitting in Acknowledged waiting for QueryRep
let mtRoundActive = false;

const SESS_LABELS = ['S0 (volatile)', 'S1 (0.5–5s)', 'S2 (TRAM ≥2s)', 'S3 (TRAM ≥2s)'];

function mtLog(msg, cls = '') {
  const el = document.getElementById('mt-log');
  el.innerHTML += `<div class="${cls}">${msg}</div>`;
  if (el.children.length > 120) el.removeChild(el.firstChild);
  el.scrollTop = el.scrollHeight;
}

function mtReset() {
  if (mtTimer) { clearInterval(mtTimer); mtTimer = null; document.getElementById('mt-btn-run').textContent = '▶ Run Inventory'; }
  const n = Number(document.getElementById('sl-ntags').value);
  mtQ = Number(document.getElementById('sl-q').value);
  mtQFloat = mtQ;
  mtSess = Number(document.getElementById('sl-sess').value);
  mtSlotsOk = mtSlotsEmpty = mtSlotsColl = 0;
  mtElapsedMs = 0;
  mtPendingAck = null;
  mtInAcked = false;
  mtRoundActive = false;
  mtTags = [];

  for (let i = 0; i < n; i++) {
    const id = i + 1; // slot 0 is reserved for Lab A single-tag!
    const seed = ((i + 1) * 0x1337 ^ 0xA55A) & 0xFFFF;
    wasmExports.tag_reset(id, seed, 0x3000, 0x30340000 + i, 0x11223344, 0x55660000 + i, 0xE2800000 + i, 0xA5A5, 0xCAFEBABE, 0, 0, 0);
    mtTags.push({ id, idx: i, tramV: [0, 0, 0, 0], readCount: 0, colliding: false, rfOk: true });
  }
  document.getElementById('mt-log').innerHTML = '';
  mtLog(`Initialized ${n} WASM Gen2 tags (Q=${mtQ}, Session=${SESS_LABELS[mtSess]}).`, 'r');
  mtRender();
}

function mtStepSlot() {
  if (!wasmExports || !mtTags.length) return;
  const tempC = Number(document.getElementById('sl-mttemp').value);
  const leakScale = Math.pow(2, (tempC - 25) / 9);
  const tauS1 = 1.6 / leakScale;

  // Clear collision highlight
  mtTags.forEach(t => { t.colliding = false; });

  // S1 decays even while powered!
  const dtS = 0.0018; // ~1.8 ms per slot avg
  mtElapsedMs += dtS * 1000;
  mtTags.forEach(t => {
    const flags = wasmExports.tag_get(t.id, 4);
    if ((flags >> 1) & 1) {
      t.tramV[1] = (t.tramV[1] || 1.1) * Math.exp(-dtS / tauS1);
    }
    if ((flags >> 2) & 1) t.tramV[2] = 1.1;
    if ((flags >> 3) & 1) t.tramV[3] = 1.1;
  });

  // Case 1: Reader received a clean RN16 on last step -> send ACK(RN16)!
  if (mtPendingAck) {
    const { id, rn16 } = mtPendingAck;
    mtPendingAck = null;
    mtTags.forEach(t => {
      const s1Exp = t.tramV[1] < 0.45 ? 1 : 0;
      wasmExports.tag_step(t.id, 1, 4, mtSess, 0, mtQ, 0, rn16, 0, s1Exp, 1);
    });
    const tag = mtTags.find(t => t.id === id);
    if (tag) tag.readCount++;
    mtInAcked = true;
    mtSlotsOk++;
    mtLog(`  ACK(0x${rn16.toString(16).toUpperCase().padStart(4,'0')}) → Tag #${id} sends EPC+CRC16 (Acknowledged, waiting for QueryRep)`, 'ok');
    mtRender();
    return;
  }

  // Case 2: Start round with Query, or advance with QueryRep / QueryAdjust
  let cmdType = 2, updn = 0, cmdLabel = `QueryRep(S${mtSess})`;
  if (!mtRoundActive) {
    cmdType = 1; mtRoundActive = true;
    cmdLabel = `Query(S${mtSess}, A, Q=${mtQ})`;
  } else {
    const targetQ = Math.max(0, Math.min(8, Math.round(mtQFloat)));
    if (targetQ > mtQ) { cmdType = 3; updn = 1; mtQ++; cmdLabel = `QueryAdjust(S${mtSess}, Q+1→${mtQ})`; }
    else if (targetQ < mtQ) { cmdType = 3; updn = 2; mtQ--; cmdLabel = `QueryAdjust(S${mtSess}, Q-1→${mtQ})`; }
  }

  const responders = [];
  mtTags.forEach(t => {
    const s1Exp = (mtSess === 1 && t.tramV[1] < 0.45) ? 1 : 0;
    const prevFlag = (wasmExports.tag_get(t.id, 4) >> mtSess) & 1;
    wasmExports.tag_step(t.id, 1, cmdType, mtSess, 0, mtQ, updn, 0, 0, s1Exp, 1);
    const newFlag = (wasmExports.tag_get(t.id, 4) >> mtSess) & 1;
    if (!prevFlag && newFlag) t.tramV[mtSess] = 1.1; // Charge TRAM cap on A->B!
    if (wasmExports.tag_get(t.id, 32) === 1 && wasmExports.tag_get(t.id, 36) === 1) {
      responders.push({ tag: t, rn16: wasmExports.tag_get(t.id, 40) >>> 0 });
    }
  });
  mtInAcked = false;

  // Dynamic Q-algorithm (Gen2 Annex D: C = 0.3)
  const C = 0.32;
  if (responders.length === 0) {
    mtSlotsEmpty++;
    mtQFloat = Math.max(0, mtQFloat - C);
    // If many consecutive empties and all tags read, stop auto-run!
    const unread = mtTags.filter(t => ((wasmExports.tag_get(t.id, 4) >> mtSess) & 1) === 0).length;
    if (unread === 0 && mtTimer) {
      clearInterval(mtTimer); mtTimer = null;
      document.getElementById('mt-btn-run').textContent = '▶ Run Inventory';
      mtLog(`ALL ${mtTags.length} TAGS INVENTORIED! (${(mtTags.length / (mtElapsedMs / 1000)).toFixed(0)} tags/s)`, 'ok');
    } else {
      mtLog(`${cmdLabel} → (empty slot, Q_f=${mtQFloat.toFixed(1)})`, 'r');
    }
  } else if (responders.length === 1) {
    mtPendingAck = { id: responders[0].tag.id, rn16: responders[0].rn16 };
    mtLog(`${cmdLabel} → Tag #${responders[0].tag.id} replied RN16=0x${responders[0].rn16.toString(16).toUpperCase().padStart(4,'0')}`, 't');
  } else {
    mtSlotsColl++;
    mtQFloat = Math.min(8, mtQFloat + C);
    responders.forEach(r => { r.tag.colliding = true; });
    mtLog(`${cmdLabel} → COLLISION (${responders.length} tags replied! Q_f→${mtQFloat.toFixed(1)})`, 'col');
  }
  mtRender();
}

function mtInjectRfNull() {
  const tempC = Number(document.getElementById('sl-mttemp').value);
  const leakScale = Math.pow(2, (tempC - 25) / 9);
  const tauS2 = 6.5 / leakScale;
  const tauS1 = 1.6 / leakScale;
  const dropS = 1.5;

  let stayedB = 0, resetA = 0;
  mtTags.forEach(t => {
    const flags = wasmExports.tag_get(t.id, 4);
    const v1 = ((flags >> 1) & 1) ? (t.tramV[1] || 1.1) * Math.exp(-dropS / tauS1) : 0;
    const v2 = ((flags >> 2) & 1) ? (t.tramV[2] || 1.1) * Math.exp(-dropS / tauS2) : 0;
    const v3 = ((flags >> 3) & 1) ? (t.tramV[3] || 1.1) * Math.exp(-dropS / tauS2) : 0;
    t.tramV = [0, v1, v2, v3];
    const s1Init = v1 >= 0.45 ? 1 : 0;
    const s2Init = v2 >= 0.45 ? 1 : 0;
    const s3Init = v3 >= 0.45 ? 1 : 0;
    const seed = ((t.idx + 1) * 0x1337 ^ 0xA55A ^ Math.floor(mtElapsedMs)) & 0xFFFF;
    wasmExports.tag_reset(t.id, seed, 0x3000, 0x30340000 + t.idx, 0x11223344, 0x55660000 + t.idx, 0xE2800000 + t.idx, 0xA5A5, 0xCAFEBABE, s1Init, s2Init, s3Init);
    const curFlag = (wasmExports.tag_get(t.id, 4) >> mtSess) & 1;
    if (curFlag) stayedB++; else resetA++;
  });
  mtPendingAck = null;
  mtRoundActive = false;
  mtLog(`⚡ 1.5s RF NULL @ ${tempC}°C! After POR: ${stayedB} tags remembered Flag=B via TRAM, ${resetA} reset to Flag=A.`, stayedB > 0 ? 'ok' : 'col');
  mtRender();
}

function mtRender() {
  const n = mtTags.length;
  const readN = mtTags.filter(t => ((wasmExports.tag_get(t.id, 4) >> mtSess) & 1) === 1).length;
  document.getElementById('mt-read').textContent = `${readN} / ${n}`;
  document.getElementById('mt-q').textContent = `${mtQ} (${1 << mtQ} slots)`;
  document.getElementById('mt-slots').textContent = `${mtSlotsOk} / ${mtSlotsEmpty} / ${mtSlotsColl}`;
  const tot = mtSlotsOk + mtSlotsEmpty + mtSlotsColl;
  document.getElementById('mt-eff').textContent = tot ? `${((mtSlotsOk / tot) * 100).toFixed(0)}%` : '--';
  document.getElementById('mt-tps').textContent = mtElapsedMs > 0 ? `${(readN / (mtElapsedMs / 1000)).toFixed(0)} tags/s` : '--';

  const grid = document.getElementById('mt-grid');
  grid.innerHTML = mtTags.map(t => {
    const st = wasmExports.tag_get(t.id, 0);
    const flag = (wasmExports.tag_get(t.id, 4) >> mtSess) & 1;
    const slot = wasmExports.tag_get(t.id, 8);
    let cls = 'st-ready-a', sub = flag ? 'B' : 'A';
    if (t.colliding) { cls = 'st-coll'; sub = 'COLL!'; }
    else if (flag) { cls = 'st-read-b'; sub = 'READ(B)'; }
    else if (st === 3) { cls = 'st-ack'; sub = 'ACK/EPC'; }
    else if (st === 2) { cls = 'st-reply'; sub = 'RN16'; }
    else if (st === 1) { cls = 'st-arb'; sub = slot === 0x7FFF ? 'WAIT' : `s=${slot}`; }
    return `<div class="tag-tile ${cls}"><div>#${t.id}</div><div>${sub}</div></div>`;
  }).join('');
}

// Initialize gen2_tag.wasm + load Verilog source text
async function initWasmLab() {
  const stEl = document.getElementById('st-wasm');
  try {
    const resp = await fetch('./wasm/gen2_tag.wasm');
    const bytes = await resp.arrayBuffer();
    const { instance } = await WebAssembly.instantiate(bytes);
    wasmExports = instance.exports;
    stEl.textContent = 'READY (2.5 KB)';
    stEl.className = 'pill ok';

    laReset(0);
    mtReset();

    let epcWriteSeq = 0x7777;
    // Wire Lab A buttons
    document.getElementById('st-btn-reset').addEventListener('click', () => laReset(0));
    document.getElementById('st-btn-sel').addEventListener('click', () => laSend('Sel(3034)', 10, 0, 0, 0, 0, 0xFFFF, 0x3034, 1));
    document.getElementById('st-btn-query').addEventListener('click', () => laSend('Query(A)', 1, 2, 0, 0, 0, 0, 0, 1));
    document.getElementById('st-btn-ack').addEventListener('click', () => laSend('ACK(RN16)', 4, 2, 0, 0, 0, laLastRn16, 0, 1));
    document.getElementById('st-btn-badcrc').addEventListener('click', () => laSend('Re-ACK!', 4, 2, 0, 0, 0, laLastRn16, 0, 1));
    document.getElementById('st-btn-qrep').addEventListener('click', () => laSend('QueryRep', 2, 2, 0, 0, 0, 0, 0, 1));
    document.getElementById('st-btn-query-b').addEventListener('click', () => laSend('Query(B)', 1, 2, 1, 0, 0, 0, 0, 1));
    document.getElementById('st-btn-reqrn').addEventListener('click', () => laSend('Req_RN', 6, 2, 0, 0, 0, laLastRn16, 0, 1));
    document.getElementById('st-btn-read').addEventListener('click', () => laSend('Read(Usr)', 11, 2, 0, 0, 3, laLastRn16, 0, 1));
    document.getElementById('st-btn-wr-low').addEventListener('click', () => laSend('Wr(LowRF)', 12, 2, 0, 0, 1, laLastRn16, 0x1111, 0));
    document.getElementById('st-btn-wr-ok').addEventListener('click', () => {
      laSend(`Wr(${epcWriteSeq.toString(16).toUpperCase()})`, 12, 2, 0, 0, 1, laLastRn16, epcWriteSeq, 1);
      epcWriteSeq = (epcWriteSeq + 0x0111) & 0xFFFF;
    });
    document.getElementById('st-btn-lock').addEventListener('click', () => laSend('Lock(EPC)', 13, 2, 0, 0, 1, laLastRn16, 0, 1));
    document.getElementById('st-btn-null').addEventListener('click', () => {
      const s2Before = (wasmExports.tag_get(0, 4) >> 2) & 1;
      const curEpcLo = wasmExports.tag_get(0, 72) >>> 0;
      laTramV = s2Before ? 1.1 * Math.exp(-1.5 / 6.5) : 0;
      const s2Wake = laTramV >= 0.45 ? 1 : 0;
      laHistory.push({ cmd: 'RF NULL', tx: '—', rfOn: 0, st: 0, s2: s2Before, tramV: laTramV });
      wasmExports.tag_reset(0, 0xBEEF, 0x3000, 0x3034257B, 0xF4001234, curEpcLo, 0xE2801190, 0x0000A5A5, 0xCAFEBABE, 0, s2Wake, 0);
      laRecord('POR Wake', '—', 1);
      laLog(`⚡ 1.5s RF Null! TRAM S2 cap decayed to ${laTramV.toFixed(2)}V → POR restored Flag=${s2Wake ? 'B (still silent to Query A!)' : 'A'}`, s2Wake ? 'ok' : 'r');
    });
    document.getElementById('st-btn-kill').addEventListener('click', () => {
      laSend('Kill(PWD)', 8, 2, 1, 0, 0, laLastRn16, 0xCAFEBABE, 1);
    });

    // Wire Lab B controls
    document.getElementById('sl-ntags').addEventListener('input', (e) => {
      document.getElementById('val-ntags').textContent = e.target.value;
      mtReset();
    });
    document.getElementById('sl-q').addEventListener('input', (e) => {
      const q = Number(e.target.value);
      document.getElementById('val-q').textContent = `Q=${q} (${1 << q})`;
      mtReset();
    });
    document.getElementById('sl-sess').addEventListener('input', (e) => {
      document.getElementById('val-sess').textContent = SESS_LABELS[Number(e.target.value)];
      mtReset();
    });
    document.getElementById('sl-mttemp').addEventListener('input', (e) => {
      document.getElementById('val-mttemp').textContent = `${e.target.value} °C`;
    });
    document.getElementById('mt-btn-step').addEventListener('click', mtStepSlot);
    document.getElementById('mt-btn-reset').addEventListener('click', mtReset);
    document.getElementById('mt-btn-null').addEventListener('click', mtInjectRfNull);
    document.getElementById('mt-btn-run').addEventListener('click', (e) => {
      if (mtTimer) {
        clearInterval(mtTimer); mtTimer = null;
        e.target.textContent = '▶ Run Inventory';
      } else {
        e.target.textContent = '⏸ Pause';
        mtTimer = setInterval(mtStepSlot, 120);
      }
    });

    // Load Tiny Tapeout Verilog RTL files into tabbed code drawer
    const loadRtl = async (fname) => {
      const txt = await (await fetch('./rtl/' + fname)).text();
      document.getElementById('rtl-src').textContent = txt;
      document.querySelectorAll('[data-rtl]').forEach(b => b.classList.toggle('active', b.dataset.rtl === fname));
    };
    document.querySelectorAll('[data-rtl]').forEach(btn => {
      btn.addEventListener('click', () => loadRtl(btn.dataset.rtl));
    });
    await loadRtl('tt_um_rain_rfid.v');

    // Initialize Chapter 05b: 200-Tag Reader Interrogator Simulator
    initReader200();
  } catch (err) {
    stEl.textContent = 'ERROR';
    stEl.className = 'pill err';
    console.error('WASM lab init error:', err);
  }
}

// =============================================================================
// 7. CHAPTER 05b — 200-TAG READER INTERROGATOR SIMULATOR (WASM ids 101..300)
// =============================================================================
const BLF_OPTS = [
  { khz: 40,  emptyMs: 0.90, collMs: 1.50, readMs: 5.40 },
  { khz: 160, emptyMs: 0.34, collMs: 0.62, readMs: 2.15 },
  { khz: 250, emptyMs: 0.25, collMs: 0.48, readMs: 1.55 },
  { khz: 640, emptyMs: 0.14, collMs: 0.26, readMs: 0.78 },
];

let r200Tags = [];
let r200Timer = null;
let r200DynQ = true;
let r200Capture = true;
let r200Q = 4, r200QF = 4.0, r200Sess = 2, r200BlfIdx = 2;
let r200Round = false, r200SlotsLeft = 0;
let r200Ok = 0, r200Empty = 0, r200Coll = 0, r200Captured = 0;
let r200TimeMs = 0;
let r200Curve = [];   // { t, read, q }
let r200RxTrace = []; // { type: 'empty'|'ok'|'cap'|'coll', amp, n, label }

function r200Log(msg, cls = '') {
  const el = document.getElementById('r200-log');
  if (!el) return;
  el.innerHTML += `<div class="${cls}">${msg}</div>`;
  if (el.children.length > 140) el.removeChild(el.firstChild);
  el.scrollTop = el.scrollHeight;
}

function r200Reset() {
  if (r200Timer) { clearInterval(r200Timer); r200Timer = null; document.getElementById('r200-btn-run').textContent = '▶ Interrogate 200 Tags'; }
  r200Q = Number(document.getElementById('sl-r200-q').value);
  r200QF = r200Q;
  r200BlfIdx = Number(document.getElementById('sl-r200-blf').value);
  r200Sess = Number(document.getElementById('sl-r200-sess').value);
  r200Round = false;
  r200SlotsLeft = 0;
  r200Ok = r200Empty = r200Coll = r200Captured = 0;
  r200TimeMs = 0;
  r200Curve = [{ t: 0, read: 0, q: r200Q }];
  r200RxTrace = [];
  r200Tags = [];

  // Place 200 real WASM tags (id = 101..300) across a 20x10 pallet (1.5m .. 9.0m)
  for (let i = 0; i < 200; i++) {
    const id = 101 + i;
    const col = i % 20, row = Math.floor(i / 20);
    const distM = 1.5 + (col / 19) * 7.5 + (((i * 37) % 11) - 5) * 0.04;
    // Two-way backscatter RSSI scales ~ -40*log10(d) + small multipath fade
    const fadeDb = (((i * 53) % 13) - 6) * 0.6;
    const rssiDbm = -26 - 40 * Math.log10(distM) + fadeDb;
    const seed = ((id * 0x27D4) ^ 0x5A3C ^ (i * 19)) & 0xFFFF;
    wasmExports.tag_reset(id, seed, 0x3000, 0x30340000 + i, 0x20260000 + row, 0x80000000 + i, 0xE2800000 + i, 0x1234, 0xCAFEBABE, 0, 0, 0);
    r200Tags.push({ id, i, col, row, distM, rssiDbm, tramV: [0, 0, 0, 0], colliding: false, lastHit: false });
  }
  document.getElementById('r200-log').innerHTML = '';
  r200Log(`Ready: 200 live gen2_tag.wasm chips placed 1.5–9.0 m from reader (${r200DynQ ? 'Dynamic-Q' : 'Fixed-Q'}, BLF=${BLF_OPTS[r200BlfIdx].khz} kHz, Capture=${r200Capture ? 'ON' : 'OFF'}).`, 'r');
  r200Render();
}

function r200CountRead() {
  let c = 0;
  for (let i = 0; i < 200; i++) {
    if (((wasmExports.tag_get(r200Tags[i].id, 4) >> r200Sess) & 1) === 1) c++;
  }
  return c;
}

// Execute 1 complete Gen2 slot (Query/QueryRep/QueryAdjust -> RN16 -> optional ACK -> EPC)
function r200StepSlot(quiet = false) {
  const blf = BLF_OPTS[r200BlfIdx];
  for (let i = 0; i < 200; i++) { r200Tags[i].colliding = false; r200Tags[i].lastHit = false; }

  // Choose Query / QueryAdjust / QueryRep
  let cmdType = 2, updn = 0, cmdName = 'QRep';
  if (!r200Round || r200SlotsLeft <= 0) {
    cmdType = 1;
    r200Round = true;
    if (r200DynQ) r200Q = Math.max(0, Math.min(9, Math.round(r200QF)));
    r200SlotsLeft = 1 << r200Q;
    cmdName = `Query(Q=${r200Q})`;
  } else if (r200DynQ) {
    const tgtQ = Math.max(0, Math.min(9, Math.round(r200QF)));
    if (tgtQ > r200Q) { cmdType = 3; updn = 1; r200Q++; r200SlotsLeft = 1 << r200Q; cmdName = `QAdj(+1→${r200Q})`; }
    else if (tgtQ < r200Q) { cmdType = 3; updn = 2; r200Q--; r200SlotsLeft = 1 << r200Q; cmdName = `QAdj(-1→${r200Q})`; }
  }
  r200SlotsLeft--;

  const responders = [];
  for (let i = 0; i < 200; i++) {
    const t = r200Tags[i];
    const prevFlag = (wasmExports.tag_get(t.id, 4) >> r200Sess) & 1;
    wasmExports.tag_step(t.id, 1, cmdType, r200Sess, 0, r200Q, updn, 0, 0, 0, 1);
    const newFlag = (wasmExports.tag_get(t.id, 4) >> r200Sess) & 1;
    if (!prevFlag && newFlag) t.tramV[r200Sess] = 1.1;
    if (wasmExports.tag_get(t.id, 32) === 1 && wasmExports.tag_get(t.id, 36) === 1) {
      responders.push({ tag: t, rn16: wasmExports.tag_get(t.id, 40) >>> 0 });
    }
  }

  const C = 0.28;
  let winner = null, isCaptured = false;
  if (responders.length === 1) {
    winner = responders[0];
  } else if (responders.length >= 2 && r200Capture) {
    // RF Capture Effect: if strongest responder beats power-sum of interferers by >= 6 dB, receiver decodes it!
    responders.sort((a, b) => b.tag.rssiDbm - a.tag.rssiDbm);
    const pTop = Math.pow(10, responders[0].tag.rssiDbm / 10);
    let pInt = 0;
    for (let k = 1; k < responders.length; k++) pInt += Math.pow(10, responders[k].tag.rssiDbm / 10);
    if (10 * Math.log10(pTop / pInt) >= 6.0) {
      winner = responders[0];
      isCaptured = true;
      r200Captured++;
    }
  }

  if (winner) {
    // Reader echoes ACK(RN16) -> winner enters Acknowledged & backscatters EPC+CRC16!
    // (Other colliding tags hear wrong RN16 & drop back to Arbitrate cleanly per Gen2 spec 6.3.2.10!)
    for (let i = 0; i < 200; i++) {
      wasmExports.tag_step(r200Tags[i].id, 1, 4, r200Sess, 0, r200Q, 0, winner.rn16, 0, 0, 1);
    }
    // Wait: winner flips A->B on the NEXT QueryRep/Query, so track read immediately for display or on next cmd
    winner.tag.lastHit = true;
    r200Ok++;
    r200TimeMs += blf.readMs;
    const amp = Math.max(0.25, Math.min(1.0, (winner.tag.rssiDbm + 78) / 48));
    r200RxTrace.push({ type: isCaptured ? 'cap' : 'ok', amp, n: responders.length, label: isCaptured ? `CAP#${winner.tag.i+1}` : `OK#${winner.tag.i+1}` });
    if (!quiet && (r200Ok <= 8 || r200Ok % 25 === 0 || isCaptured)) {
      r200Log(`${cmdName} → ${isCaptured ? 'CAPTURE(' + responders.length + '→1)' : 'SINGULATED'} Tag #${winner.tag.i+1} (${winner.tag.distM.toFixed(1)}m, ${winner.tag.rssiDbm.toFixed(0)}dBm) → ACK → EPC+CRC`, 'ok');
    }
  } else if (responders.length === 0) {
    r200Empty++;
    r200TimeMs += blf.emptyMs;
    if (r200DynQ) r200QF = Math.max(0, r200QF - C);
    r200RxTrace.push({ type: 'empty', amp: 0.05, n: 0, label: 'empty' });
  } else {
    r200Coll++;
    r200TimeMs += blf.collMs;
    if (r200DynQ) r200QF = Math.min(9, r200QF + C * 1.15);
    responders.forEach(r => { r.tag.colliding = true; });
    r200RxTrace.push({ type: 'coll', amp: Math.min(1.0, 0.55 + responders.length * 0.12), n: responders.length, label: `COL×${responders.length}` });
    if (!quiet && r200Coll <= 6) {
      r200Log(`${cmdName} → COLLISION (${responders.length} tags overlapped! ${r200DynQ ? 'Q_f→' + r200QF.toFixed(1) : 'Fixed Q=' + r200Q})`, 'col');
    }
  }

  if (r200RxTrace.length > 26) r200RxTrace.shift();
  const readNow = r200CountRead();
  r200Curve.push({ t: r200TimeMs, read: readNow, q: r200Q });
  return readNow;
}

function r200Render() {
  const readN = r200CountRead();
  const totSlots = r200Ok + r200Empty + r200Coll;
  document.getElementById('r200-read').textContent = `${readN} / 200`;
  document.getElementById('r200-time').textContent = r200TimeMs >= 1000 ? `${(r200TimeMs / 1000).toFixed(2)} s` : `${r200TimeMs.toFixed(0)} ms`;
  document.getElementById('r200-q').textContent = `Q=${r200Q} (${1 << r200Q})`;
  document.getElementById('r200-tps').textContent = r200TimeMs > 0 ? `${Math.round(readN / (r200TimeMs / 1000))} tags/s` : '--';
  document.getElementById('r200-slots').textContent = `${r200Ok} / ${r200Empty} / ${r200Coll}`;
  document.getElementById('r200-eff').textContent = totSlots ? `${((r200Ok / totSlots) * 100).toFixed(1)}%` : '--';

  // 1) 200-tag Pallet Spatial Map (20x10)
  const cvM = document.getElementById('cv-r200-map');
  const ctxM = cvM.getContext('2d');
  const WM = cvM.width, HM = cvM.height;
  ctxM.fillStyle = '#080c14'; ctxM.fillRect(0, 0, WM, HM);
  const padL = 38, padT = 18, padR = 12, padB = 26;
  const cw = (WM - padL - padR) / 20, ch = (HM - padT - padB) / 10;

  // Reader antenna icon on left
  ctxM.fillStyle = '#38bdf8';
  ctxM.fillRect(6, HM / 2 - 28, 12, 56);
  ctxM.font = '9px JetBrains Mono, monospace';
  ctxM.save(); ctxM.translate(28, HM / 2); ctxM.rotate(-Math.PI / 2);
  ctxM.textAlign = 'center'; ctxM.fillText('READER', 0, 0); ctxM.restore();

  for (let i = 0; i < 200; i++) {
    const t = r200Tags[i];
    const st = wasmExports.tag_get(t.id, 0);
    const flag = (wasmExports.tag_get(t.id, 4) >> r200Sess) & 1;
    let fill = '#1e293b', stroke = '#334155';
    if (t.colliding) { fill = '#fb7185'; stroke = '#fecdd3'; }
    else if (t.lastHit || st === 3) { fill = '#a78bfa'; stroke = '#ede9fe'; }
    else if (flag) { fill = '#10b981'; stroke = '#34d399'; }
    else if (st === 2) { fill = '#f59e0b'; stroke = '#fde68a'; }
    else if (st === 1) { fill = '#0c4a6e'; stroke = '#38bdf8'; }
    const x = padL + t.col * cw + 2, y = padT + t.row * ch + 2;
    ctxM.fillStyle = fill; ctxM.strokeStyle = stroke; ctxM.lineWidth = 1;
    ctxM.fillRect(x, y, cw - 4, ch - 4);
    ctxM.strokeRect(x, y, cw - 4, ch - 4);
  }
  ctxM.fillStyle = '#64748b'; ctxM.font = '10px JetBrains Mono, monospace';
  ctxM.textAlign = 'left'; ctxM.fillText('1.5m (strong)', padL, HM - 8);
  ctxM.textAlign = 'right'; ctxM.fillText('9.0m (weak)', WM - padR, HM - 8);

  // 2) Cumulative Tags Read & Dynamic-Q Trajectory vs Time
  const cvC = document.getElementById('cv-r200-curve');
  const ctxC = cvC.getContext('2d');
  const WC = cvC.width, HC = cvC.height;
  ctxC.fillStyle = '#080c14'; ctxC.fillRect(0, 0, WC, HC);
  const cp = { l: 46, r: 42, t: 18, b: 28 };
  const pw = WC - cp.l - cp.r, ph = HC - cp.t - cp.b;
  const maxT = Math.max(200, r200TimeMs);
  const tx = (t) => cp.l + (t / maxT) * pw;
  const tyR = (r) => cp.t + ph - (r / 200) * ph;
  const tyQ = (q) => cp.t + ph - (q / 9) * ph;

  ctxC.strokeStyle = '#1a2438'; ctxC.lineWidth = 1;
  ctxC.font = '10px JetBrains Mono, monospace';
  for (let r = 0; r <= 200; r += 50) {
    ctxC.beginPath(); ctxC.moveTo(cp.l, tyR(r)); ctxC.lineTo(WC - cp.r, tyR(r)); ctxC.stroke();
    ctxC.fillStyle = '#34d399'; ctxC.textAlign = 'right'; ctxC.fillText(String(r), cp.l - 6, tyR(r) + 3);
  }
  for (let q = 0; q <= 9; q += 3) {
    ctxC.fillStyle = '#f59e0b'; ctxC.textAlign = 'left'; ctxC.fillText(`Q=${q}`, WC - cp.r + 5, tyQ(q) + 3);
  }
  ctxC.fillStyle = '#64748b'; ctxC.textAlign = 'center';
  for (let i = 0; i <= 4; i++) {
    const tv = (maxT * i) / 4;
    ctxC.fillText(tv >= 1000 ? `${(tv/1000).toFixed(1)}s` : `${Math.round(tv)}ms`, tx(tv), HC - 8);
  }
  // Q curve (amber step)
  ctxC.strokeStyle = '#f59e0b'; ctxC.lineWidth = 1.8;
  ctxC.beginPath();
  r200Curve.forEach((p, idx) => { if (idx === 0) ctxC.moveTo(tx(p.t), tyQ(p.q)); else ctxC.lineTo(tx(p.t), tyQ(p.q)); });
  ctxC.stroke();
  // Read curve (emerald)
  ctxC.strokeStyle = '#34d399'; ctxC.lineWidth = 2.4;
  ctxC.beginPath();
  r200Curve.forEach((p, idx) => { if (idx === 0) ctxC.moveTo(tx(p.t), tyR(p.read)); else ctxC.lineTo(tx(p.t), tyR(p.read)); });
  ctxC.stroke();

  // 3) Live Reader Receiver Baseband Waveform
  const cvR = document.getElementById('cv-r200-rx');
  const ctxR = cvR.getContext('2d');
  const WR = cvR.width, HR = cvR.height;
  ctxR.fillStyle = '#080c14'; ctxR.fillRect(0, 0, WR, HR);
  const slotW = (WR - 20) / 26;
  ctxR.font = '9.5px JetBrains Mono, monospace';
  r200RxTrace.forEach((s, idx) => {
    const x = 10 + idx * slotW;
    // Top TX command notch
    ctxR.fillStyle = 'rgba(56,189,248,0.28)';
    ctxR.fillRect(x + 2, 12, slotW * 0.25, 18);
    // RX Backscatter envelope burst
    const col = s.type === 'ok' ? '#34d399' : s.type === 'cap' ? '#a78bfa' : s.type === 'coll' ? '#fb7185' : '#334155';
    const bh = Math.max(4, s.amp * 68);
    const baseY = HR - 26;
    ctxR.strokeStyle = col; ctxR.lineWidth = 1.5;
    ctxR.beginPath();
    const rxX0 = x + slotW * 0.30, rxW = slotW * 0.64;
    for (let px = 0; px < rxW; px += 2) {
      const f = s.type === 'coll' ? (Math.sin(px * 1.9) * 0.6 + Math.cos(px * 3.1) * 0.4) :
                s.type === 'empty' ? (Math.sin(px * 2.7) * 0.25) : Math.sin(px * 1.4);
      const y = baseY - (bh * 0.5) - f * (bh * 0.48);
      if (px === 0) ctxR.moveTo(rxX0 + px, y); else ctxR.lineTo(rxX0 + px, y);
    }
    ctxR.stroke();
    ctxR.fillStyle = col; ctxR.textAlign = 'center';
    ctxR.fillText(s.label, x + slotW / 2, HR - 8);
  });
}

function initReader200() {
  r200Reset();

  document.getElementById('r200-dyn-btn').addEventListener('click', () => {
    r200DynQ = true;
    document.getElementById('r200-dyn-btn').classList.add('active');
    document.getElementById('r200-fix-btn').classList.remove('active');
    document.getElementById('val-r200-mode').textContent = 'Dynamic-Q (Annex D)';
  });
  document.getElementById('r200-fix-btn').addEventListener('click', () => {
    r200DynQ = false;
    document.getElementById('r200-fix-btn').classList.add('active');
    document.getElementById('r200-dyn-btn').classList.remove('active');
    document.getElementById('val-r200-mode').textContent = `Fixed Q=${r200Q}`;
  });
  document.getElementById('r200-cap-btn').addEventListener('click', (e) => {
    r200Capture = !r200Capture;
    e.target.textContent = 'Capture: ' + (r200Capture ? 'ON' : 'OFF');
    e.target.classList.toggle('active', r200Capture);
  });
  document.getElementById('sl-r200-q').addEventListener('input', (e) => {
    const q = Number(e.target.value);
    document.getElementById('val-r200-q').textContent = `Q=${q} (${1 << q})`;
    r200Reset();
  });
  document.getElementById('sl-r200-blf').addEventListener('input', (e) => {
    const idx = Number(e.target.value);
    document.getElementById('val-r200-blf').textContent = `${BLF_OPTS[idx].khz} kHz`;
    r200Reset();
  });
  document.getElementById('sl-r200-sess').addEventListener('input', (e) => {
    document.getElementById('val-r200-sess').textContent = SESS_LABELS[Number(e.target.value)];
    r200Reset();
  });
  document.getElementById('r200-btn-reset').addEventListener('click', r200Reset);

  document.getElementById('r200-btn-run').addEventListener('click', (e) => {
    if (r200Timer) {
      clearInterval(r200Timer); r200Timer = null;
      e.target.textContent = '▶ Interrogate 200 Tags';
      return;
    }
    e.target.textContent = '⏸ Pause';
    r200Timer = setInterval(() => {
      for (let k = 0; k < 4; k++) {
        const readN = r200StepSlot(false);
        if (readN >= 200) {
          clearInterval(r200Timer); r200Timer = null;
          document.getElementById('r200-btn-run').textContent = '▶ Interrogate 200 Tags';
          r200Log(`COMPLETE: 200/200 tags inventoried in ${r200TimeMs.toFixed(0)} ms (${Math.round(200 / (r200TimeMs/1000))} tags/s, ${r200Captured} RF captures)!`, 'ok');
          break;
        }
      }
      r200Render();
    }, 35);
  });

  document.getElementById('r200-btn-fast').addEventListener('click', () => {
    if (r200Timer) { clearInterval(r200Timer); r200Timer = null; document.getElementById('r200-btn-run').textContent = '▶ Interrogate 200 Tags'; }
    let iter = 0;
    while (r200CountRead() < 200 && iter < 4000) {
      r200StepSlot(true);
      iter++;
    }
    const readN = r200CountRead();
    r200Log(`INSTANT SWEEP: ${readN}/200 tags read in ${r200TimeMs.toFixed(0)} ms (${Math.round(readN / Math.max(0.001, r200TimeMs/1000))} tags/s, OK=${r200Ok}, Empty=${r200Empty}, Coll=${r200Coll}, Captures=${r200Captured}).`, readN === 200 ? 'ok' : 'col');
    r200Render();
  });

  document.getElementById('r200-btn-null').addEventListener('click', () => {
    // Forklift shadows right half of pallet (cols 10..19 -> 100 tags) for 1.5 s!
    let stayedB = 0, resetA = 0;
    for (let i = 0; i < 200; i++) {
      const t = r200Tags[i];
      if (t.col < 10) continue;
      const flags = wasmExports.tag_get(t.id, 4);
      const v1 = ((flags >> 1) & 1) ? 1.1 * Math.exp(-1.5 / 1.6) : 0;
      const v2 = ((flags >> 2) & 1) ? 1.1 * Math.exp(-1.5 / 6.5) : 0;
      const v3 = ((flags >> 3) & 1) ? 1.1 * Math.exp(-1.5 / 6.5) : 0;
      const s1 = v1 >= 0.45 ? 1 : 0, s2 = v2 >= 0.45 ? 1 : 0, s3 = v3 >= 0.45 ? 1 : 0;
      wasmExports.tag_reset(t.id, ((t.id * 0x27D4) ^ 0x5A3C ^ Math.floor(r200TimeMs)) & 0xFFFF,
        0x3000, 0x30340000 + i, 0x20260000 + t.row, 0x80000000 + i, 0xE2800000 + i, 0x1234, 0xCAFEBABE, s1, s2, s3);
      if ((wasmExports.tag_get(t.id, 4) >> r200Sess) & 1) stayedB++; else resetA++;
    }
    r200Round = false;
    r200Log(`🚧 FORKLIFT 1.5s RF NULL (100 right-half tags): ${stayedB} held Flag=B via TRAM, ${resetA} reset to Flag=A (Session S${r200Sess}).`, stayedB > 0 ? 'ok' : 'col');
    r200Render();
  });
}
initWasmLab();

// Highlight active nav item on scroll
const navLinks = [...document.querySelectorAll('#nav a')];
const sections = navLinks.map(a => document.querySelector(a.getAttribute('href')));
window.addEventListener('scroll', () => {
  const y = window.scrollY + 120;
  let active = 0;
  sections.forEach((sec, i) => { if (sec && sec.offsetTop <= y) active = i; });
  navLinks.forEach((a, i) => a.classList.toggle('active', i === active));
}, { passive: true });
