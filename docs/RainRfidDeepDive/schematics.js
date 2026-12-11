// web/schematics.js — Publication-grade inline SVG transistor schematics & die regions

export const DIE_CONFIGS = {
  monza_r6: {
    title: 'Impinj Monza R6 ("IMPINJ KELSO") — 464 µm × 400 µm',
    img: './assets/monza_r6_die.jpg',
    credit: 'Microscope die photo (22 stitched frames) by Ken Shirriff (righto.com)',
    sourceUrl: 'https://www.righto.com/2016/10/inside-rfid-race-timing-chip-die-photos.html',
    regions: [
      {
        id: 'pads', label: 'RF+ / RF- Antenna Pads',
        x: 6, y: 5, w: 88, h: 26, color: '#f59e0b',
        specs: [['Connections', '2 pads (RF+, RF-)'], ['Bonding', 'Flip-chip conductive paste'], ['ESD', 'Integrated pad clamps'], ['Input Z', '~15 - j180 Ω @ 915 MHz']],
        desc: 'The two huge gold bump pads at the top corners are the chip\'s ONLY electrical connections to the outside world. Power harvesting, downlink ASK commands, and uplink backscatter all ride on this differential RF port.'
      },
      {
        id: 'rf_fe', label: 'RF Rectifier, AutoTune & Modulator',
        x: 31, y: 8, w: 38, h: 27, color: '#38bdf8',
        specs: [['Sensitivity', '-20 to -24 dBm (4-10 µW)'], ['RF Input', '~200-300 mVpk AC'], ['Rectifier', 'Multi-stage cross-coupled CMOS'], ['AutoTune', 'Binary-weighted cap bank']],
        desc: 'Squeezed directly between the RF pads to minimize parasitic inductance: the AutoTune capacitor bank, multi-stage low-Vt Kotani/Mandal CMOS rectifier, shunt voltage limiter, hold-up storage caps, envelope detector, and PSK/ASK backscatter FET.'
      },
      {
        id: 'fsm', label: 'Gen2 Digital FSM & PRNG',
        x: 8, y: 36, w: 84, h: 31, color: '#34d399',
        specs: [['Core', 'Hardwired FSM (~few k gates)'], ['Power', '~1-3 µW @ ~0.9 V'], ['Clock', 'Crystal-less + TRcal divider'], ['Blocks', 'PIE dec, CRC-16, 16b LFSR']],
        desc: 'Not a CPU—a dense sea of low-leakage standard CMOS cells implementing the ISO/IEC 18000-63 state machine, Slotted ALOHA countdown counter, 16-bit PRNG (RN16), and TRAM session-flag controller.'
      },
      {
        id: 'nvm', label: 'Single-Poly NVM & HV Charge Pump',
        x: 8, y: 69, w: 84, h: 25, color: '#a78bfa',
        specs: [['Capacity', '96-128b EPC + TID + Reserved'], ['Process', 'Standard logic CMOS (1-poly)'], ['Write V', '~8-12 V via HV charge pump'], ['Retention', '10-50 yrs / 10k-100k cycles']],
        desc: 'The orderly rectangular banks above and below the "IMPINJ KELSO" inscription hold the single-poly floating-gate nonvolatile memory (differential cells in 3.3V I/O oxide) plus the high-voltage charge pump used only during writes.'
      }
    ]
  },
  monza_4: {
    title: 'Impinj Monza 4 (Dual-Antenna) — 590 µm × 590 µm',
    img: './assets/monza_4_die.jpg',
    credit: 'Microscope die photo (34 stitched frames) by Ken Shirriff (righto.com)',
    sourceUrl: 'http://www.righto.com/2016/06/inside-tiny-rfid-chip-that-runs-san.html',
    regions: [
      {
        id: 'rf_left', label: 'Analog RF Front-End & Dual Rectifiers',
        x: 5, y: 6, w: 32, h: 88, color: '#38bdf8',
        specs: [['Antennas', '4 corner pads (True3D dual)'], ['Rectifier', 'Dual RF-to-DC charge pumps'], ['Hold-up', 'Distributed MOS caps'], ['Demod', 'PIE envelope + slicer']],
        desc: 'The entire left third of the Monza 4 die is analog/RF circuitry: large regular capacitor blocks and low-Vt rectifier stages feeding from two orthogonal dipole antennas for orientation-independent reading.'
      },
      {
        id: 'nvm_mid', label: '32-Stripe Nonvolatile Memory (928 bits)',
        x: 39, y: 12, w: 28, h: 76, color: '#a78bfa',
        specs: [['Array', '32 orderly stripes (32×29)'], ['EPC + User', 'Up to 496b EPC / 512b User'], ['Cell Type', 'Logic-CMOS floating gate'], ['Decoder', 'Row/Col mux above stripes']],
        desc: 'You can literally count the 32 vertical memory stripes across the middle of the die—holding the EPC, TID, passwords, and up to 512 bits of user memory in single-poly logic CMOS.'
      },
      {
        id: 'fsm_right', label: 'Gen2 Digital FSM & TRAM Array',
        x: 69, y: 8, w: 26, h: 84, color: '#34d399',
        specs: [['Logic', 'Synthesized Gen2v2 FSM'], ['TRAM', '4 leaky-cap session cells'], ['Wafer Test', 'Scribe-line test buses'], ['Power', '< 10 µW total active']],
        desc: 'The right third is synthesized random logic executing the Gen2 protocol, CRC engines, and the 4-cell TRAM session-persistence block (S0 volatile, S1 short-decay, S2/S3 long-persistence).'
      }
    ]
  }
};

export function renderRectifierSchematic() {
  return `<svg viewBox="0 0 820 265" xmlns="http://www.w3.org/2000/svg" font-family="JetBrains Mono, monospace">
    <defs>
      <marker id="arrC" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto">
        <path d="M0 1 L9 5 L0 9 Z" fill="#38bdf8"/>
      </marker>
    </defs>
    <!-- Dipole / Matching box -->
    <rect x="12" y="28" width="150" height="210" rx="8" fill="#0f172a" stroke="#334155" stroke-dasharray="4 3"/>
    <text x="87" y="48" text-anchor="middle" fill="#f59e0b" font-size="11" font-weight="600">DIPOLE + MATCH</text>
    <circle cx="52" cy="130" r="22" fill="none" stroke="#f59e0b" stroke-width="2"/>
    <path d="M40 130 Q46 118 52 130 T64 130" fill="none" stroke="#f59e0b" stroke-width="1.8"/>
    <text x="52" y="168" text-anchor="middle" fill="#94a3b8" font-size="10">915 MHz</text>
    <text x="52" y="182" text-anchor="middle" fill="#94a3b8" font-size="10">~250 mVpk</text>
    <!-- RF+ / RF- lines -->
    <line x1="52" y1="108" x2="52" y2="75" stroke="#f59e0b" stroke-width="2"/>
    <line x1="52" y1="75" x2="215" y2="75" stroke="#f59e0b" stroke-width="2"/>
    <line x1="52" y1="152" x2="52" y2="195" stroke="#38bdf8" stroke-width="2"/>
    <line x1="52" y1="195" x2="215" y2="195" stroke="#38bdf8" stroke-width="2"/>
    <!-- Series R_ant + L_match -->
    <rect x="92" y="68" width="44" height="14" rx="2" fill="#1e293b" stroke="#f59e0b"/>
    <text x="114" y="62" text-anchor="middle" fill="#cbd5e1" font-size="9">Z_ant</text>
    <rect x="92" y="188" width="44" height="14" rx="2" fill="#1e293b" stroke="#38bdf8"/>
    <!-- Pads -->
    <circle cx="176" cy="75" r="5" fill="#f59e0b"/><text x="176" y="64" text-anchor="middle" fill="#fde68a" font-size="10">RF+</text>
    <circle cx="176" cy="195" r="5" fill="#38bdf8"/><text x="176" y="216" text-anchor="middle" fill="#bae6fd" font-size="10">RF-</text>
    <!-- AutoTune cap bank -->
    <line x1="200" y1="75" x2="200" y2="122" stroke="#94a3b8" stroke-width="1.5"/>
    <line x1="188" y1="122" x2="212" y2="122" stroke="#34d399" stroke-width="2"/>
    <line x1="188" y1="130" x2="212" y2="130" stroke="#34d399" stroke-width="2"/>
    <line x1="186" y1="138" x2="214" y2="114" stroke="#34d399" stroke-width="1.5"/>
    <line x1="200" y1="130" x2="200" y2="195" stroke="#94a3b8" stroke-width="1.5"/>
    <text x="200" y="154" text-anchor="middle" fill="#34d399" font-size="9">AutoTune</text>

    <!-- Cross-coupled CMOS stage box -->
    <rect x="235" y="22" width="275" height="222" rx="8" fill="#111827" stroke="#38bdf8" stroke-width="1.5"/>
    <text x="372" y="42" text-anchor="middle" fill="#38bdf8" font-size="11" font-weight="600">DIFFERENTIAL CROSS-COUPLED STAGE (×4..6)</text>
    <!-- Coupling Caps -->
    <line x1="215" y1="75" x2="262" y2="75" stroke="#f59e0b" stroke-width="2"/>
    <line x1="262" y1="63" x2="262" y2="87" stroke="#f59e0b" stroke-width="2.5"/>
    <line x1="270" y1="63" x2="270" y2="87" stroke="#f59e0b" stroke-width="2.5"/>
    <text x="266" y="56" text-anchor="middle" fill="#cbd5e1" font-size="9">Cc</text>
    <line x1="270" y1="75" x2="340" y2="75" stroke="#f59e0b" stroke-width="1.8"/>

    <line x1="215" y1="195" x2="262" y2="195" stroke="#38bdf8" stroke-width="2"/>
    <line x1="262" y1="183" x2="262" y2="207" stroke="#38bdf8" stroke-width="2.5"/>
    <line x1="270" y1="183" x2="270" y2="207" stroke="#38bdf8" stroke-width="2.5"/>
    <text x="266" y="221" text-anchor="middle" fill="#cbd5e1" font-size="9">Cc</text>
    <line x1="270" y1="195" x2="340" y2="195" stroke="#38bdf8" stroke-width="1.8"/>

    <!-- Internal nodes n_p and n_n -->
    <circle cx="340" cy="75" r="3.5" fill="#f59e0b"/><text x="330" y="66" fill="#fde68a" font-size="9">n_p</text>
    <circle cx="340" cy="195" r="3.5" fill="#38bdf8"/><text x="330" y="212" fill="#bae6fd" font-size="9">n_n</text>

    <!-- Cross-coupled NMOS (left pair) -->
    <rect x="292" y="102" width="44" height="24" rx="4" fill="#1e293b" stroke="#34d399"/>
    <text x="314" y="117" text-anchor="middle" fill="#a7f3d0" font-size="9">Mn1 LVT</text>
    <rect x="292" y="144" width="44" height="24" rx="4" fill="#1e293b" stroke="#34d399"/>
    <text x="314" y="159" text-anchor="middle" fill="#a7f3d0" font-size="9">Mn2 LVT</text>
    <!-- Cross-coupling X wires -->
    <line x1="340" y1="75" x2="340" y2="114" stroke="#f59e0b" stroke-width="1.4"/>
    <line x1="340" y1="195" x2="340" y2="156" stroke="#38bdf8" stroke-width="1.4"/>
    <line x1="340" y1="75" x2="386" y2="156" stroke="#f59e0b" stroke-width="1.2" stroke-dasharray="3 2"/>
    <line x1="340" y1="195" x2="386" y2="114" stroke="#38bdf8" stroke-width="1.2" stroke-dasharray="3 2"/>
    <!-- DC_in rail -->
    <line x1="255" y1="135" x2="292" y2="114" stroke="#94a3b8" stroke-width="1.4"/>
    <line x1="255" y1="135" x2="292" y2="156" stroke="#94a3b8" stroke-width="1.4"/>
    <text x="252" y="139" text-anchor="end" fill="#94a3b8" font-size="9">DC_in</text>

    <!-- Cross-coupled PMOS (right pair) -->
    <rect x="392" y="102" width="46" height="24" rx="4" fill="#1e293b" stroke="#a78bfa"/>
    <text x="415" y="117" text-anchor="middle" fill="#ddd6fe" font-size="9">Mp1 LVT</text>
    <rect x="392" y="144" width="46" height="24" rx="4" fill="#1e293b" stroke="#a78bfa"/>
    <text x="415" y="159" text-anchor="middle" fill="#ddd6fe" font-size="9">Mp2 LVT</text>
    <line x1="340" y1="75" x2="415" y2="75" stroke="#f59e0b" stroke-width="1.4"/>
    <line x1="415" y1="75" x2="415" y2="102" stroke="#f59e0b" stroke-width="1.4"/>
    <line x1="340" y1="195" x2="415" y2="195" stroke="#38bdf8" stroke-width="1.4"/>
    <line x1="415" y1="195" x2="415" y2="168" stroke="#38bdf8" stroke-width="1.4"/>
    <!-- Output join -->
    <line x1="438" y1="114" x2="466" y2="135" stroke="#34d399" stroke-width="1.8"/>
    <line x1="438" y1="156" x2="466" y2="135" stroke="#34d399" stroke-width="1.8"/>
    <line x1="466" y1="135" x2="555" y2="135" stroke="#34d399" stroke-width="2.2" marker-end="url(#arrC)"/>
    <text x="488" y="124" text-anchor="middle" fill="#34d399" font-size="10">×4 stages</text>

    <!-- Limiter + Cstore + Load -->
    <rect x="560" y="28" width="246" height="210" rx="8" fill="#0f172a" stroke="#334155"/>
    <text x="683" y="48" text-anchor="middle" fill="#34d399" font-size="11" font-weight="600">CLAMP, HOLD-UP &amp; LOAD</text>
    <line x1="560" y1="90" x2="775" y2="90" stroke="#34d399" stroke-width="2.2"/>
    <text x="778" y="94" fill="#34d399" font-size="11" font-weight="600">VDD</text>
    <text x="778" y="108" fill="#94a3b8" font-size="9">~1.0–1.5V</text>
    <!-- Limiter -->
    <line x1="600" y1="90" x2="600" y2="120" stroke="#fb7185" stroke-width="1.6"/>
    <rect x="576" y="120" width="48" height="46" rx="4" fill="#1e293b" stroke="#fb7185"/>
    <text x="600" y="140" text-anchor="middle" fill="#fecdd3" font-size="9">PMOS×3</text>
    <text x="600" y="154" text-anchor="middle" fill="#fecdd3" font-size="9">Clamp</text>
    <line x1="600" y1="166" x2="600" y2="205" stroke="#fb7185" stroke-width="1.6"/>
    <!-- Cstore -->
    <line x1="670" y1="90" x2="670" y2="138" stroke="#38bdf8" stroke-width="1.6"/>
    <line x1="654" y1="138" x2="686" y2="138" stroke="#38bdf8" stroke-width="2.5"/>
    <line x1="654" y1="148" x2="686" y2="148" stroke="#38bdf8" stroke-width="2.5"/>
    <line x1="670" y1="148" x2="670" y2="205" stroke="#38bdf8" stroke-width="1.6"/>
    <text x="670" y="176" text-anchor="middle" fill="#bae6fd" font-size="9">C_store</text>
    <!-- Rload -->
    <line x1="735" y1="90" x2="735" y2="122" stroke="#cbd5e1" stroke-width="1.6"/>
    <rect x="724" y="122" width="22" height="44" rx="2" fill="#1e293b" stroke="#cbd5e1"/>
    <line x1="735" y1="166" x2="735" y2="205" stroke="#cbd5e1" stroke-width="1.6"/>
    <text x="735" y="182" text-anchor="middle" fill="#cbd5e1" font-size="9">~4 µA</text>
    <!-- GND rail -->
    <line x1="580" y1="205" x2="755" y2="205" stroke="#64748b" stroke-width="2"/>
    <text x="668" y="222" text-anchor="middle" fill="#64748b" font-size="10">GND</text>
  </svg>`;
}

export function renderBackscatterSchematic() {
  return `<svg viewBox="0 0 820 215" xmlns="http://www.w3.org/2000/svg" font-family="JetBrains Mono, monospace">
    <!-- ASK Panel -->
    <rect x="14" y="16" width="384" height="184" rx="8" fill="#111827" stroke="#fb7185" stroke-width="1.3"/>
    <text x="206" y="38" text-anchor="middle" fill="#fb7185" font-size="11.5" font-weight="600">BRANCH A: RESISTIVE (ASK) SHUNT MODULATOR</text>
    <line x1="42" y1="74" x2="365" y2="74" stroke="#f59e0b" stroke-width="2"/>
    <line x1="42" y1="158" x2="365" y2="158" stroke="#38bdf8" stroke-width="2"/>
    <text x="34" y="78" text-anchor="end" fill="#fde68a" font-size="10">RF+</text>
    <text x="34" y="162" text-anchor="end" fill="#bae6fd" font-size="10">RF-</text>
    <rect x="135" y="96" width="84" height="40" rx="5" fill="#1e293b" stroke="#fb7185" stroke-width="1.8"/>
    <text x="177" y="114" text-anchor="middle" fill="#fecdd3" font-size="10">M_ask FET</text>
    <text x="177" y="128" text-anchor="middle" fill="#94a3b8" font-size="9">shorts RF+/RF-</text>
    <line x1="177" y1="74" x2="177" y2="96" stroke="#fb7185" stroke-width="1.8"/>
    <line x1="177" y1="136" x2="177" y2="158" stroke="#fb7185" stroke-width="1.8"/>
    <line x1="88" y1="116" x2="135" y2="116" stroke="#34d399" stroke-width="1.6"/>
    <text x="84" y="120" text-anchor="end" fill="#34d399" font-size="9">TX_BIT</text>
    <rect x="276" y="88" width="82" height="56" rx="5" fill="#0f172a" stroke="#64748b"/>
    <text x="317" y="112" text-anchor="middle" fill="#cbd5e1" font-size="10">Rectifier</text>
    <text x="317" y="128" text-anchor="middle" fill="#fb7185" font-size="9">VDD sags!</text>
    <text x="206" y="186" text-anchor="middle" fill="#94a3b8" font-size="10">Γ₁ → -1 (max amplitude Δ, but starves rectifier)</text>

    <!-- PSK Panel -->
    <rect x="422" y="16" width="384" height="184" rx="8" fill="#111827" stroke="#34d399" stroke-width="1.3"/>
    <text x="614" y="38" text-anchor="middle" fill="#34d399" font-size="11.5" font-weight="600">BRANCH B: CAPACITIVE (PSK) MODULATOR</text>
    <line x1="450" y1="74" x2="773" y2="74" stroke="#f59e0b" stroke-width="2"/>
    <line x1="450" y1="158" x2="773" y2="158" stroke="#38bdf8" stroke-width="2"/>
    <text x="442" y="78" text-anchor="end" fill="#fde68a" font-size="10">RF+</text>
    <text x="442" y="162" text-anchor="end" fill="#bae6fd" font-size="10">RF-</text>
    <!-- Top cap + FET + Bottom cap -->
    <line x1="585" y1="74" x2="585" y2="86" stroke="#34d399" stroke-width="1.8"/>
    <line x1="572" y1="86" x2="598" y2="86" stroke="#34d399" stroke-width="2.2"/>
    <line x1="572" y1="92" x2="598" y2="92" stroke="#34d399" stroke-width="2.2"/>
    <rect x="545" y="102" width="80" height="28" rx="4" fill="#1e293b" stroke="#34d399" stroke-width="1.6"/>
    <text x="585" y="120" text-anchor="middle" fill="#a7f3d0" font-size="10">M_psk FET</text>
    <line x1="585" y1="92" x2="585" y2="102" stroke="#34d399" stroke-width="1.8"/>
    <line x1="585" y1="130" x2="585" y2="140" stroke="#34d399" stroke-width="1.8"/>
    <line x1="572" y1="140" x2="598" y2="140" stroke="#34d399" stroke-width="2.2"/>
    <line x1="572" y1="146" x2="598" y2="146" stroke="#34d399" stroke-width="2.2"/>
    <line x1="585" y1="146" x2="585" y2="158" stroke="#34d399" stroke-width="1.8"/>
    <text x="615" y="92" fill="#a7f3d0" font-size="9">ΔC</text>
    <line x1="496" y1="116" x2="545" y2="116" stroke="#34d399" stroke-width="1.6"/>
    <text x="492" y="120" text-anchor="end" fill="#34d399" font-size="9">TX_BIT</text>
    <rect x="684" y="88" width="82" height="56" rx="5" fill="#0f172a" stroke="#34d399"/>
    <text x="725" y="112" text-anchor="middle" fill="#cbd5e1" font-size="10">Rectifier</text>
    <text x="725" y="128" text-anchor="middle" fill="#34d399" font-size="9">VDD stays up!</text>
    <text x="614" y="186" text-anchor="middle" fill="#94a3b8" font-size="10">Phase-shifts Γ along arc -> keeps RF feeding rectifier</text>
  </svg>`;
}

export function renderPieSlicerSchematic() {
  return `<svg viewBox="0 0 820 205" xmlns="http://www.w3.org/2000/svg" font-family="JetBrains Mono, monospace">
    <rect x="12" y="16" width="796" height="172" rx="8" fill="#111827" stroke="#334155"/>
    <text x="410" y="38" text-anchor="middle" fill="#38bdf8" font-size="11.5" font-weight="600">PIE ENVELOPE DETECTOR, 1 nF HOLD-UP CAP &amp; ADAPTIVE DATA SLICER</text>
    <!-- Input -->
    <text x="28" y="98" fill="#f59e0b" font-size="11">RF_ENV</text>
    <line x1="78" y1="94" x2="170" y2="94" stroke="#f59e0b" stroke-width="2"/>
    <!-- Top path: Hold-up -->
    <line x1="120" y1="94" x2="120" y2="62" stroke="#34d399" stroke-width="1.8"/>
    <line x1="120" y1="62" x2="210" y2="62" stroke="#34d399" stroke-width="1.8"/>
    <polygon points="210,53 210,71 228,62" fill="#34d399"/>
    <line x1="228" y1="53" x2="228" y2="71" stroke="#34d399" stroke-width="2"/>
    <line x1="228" y1="62" x2="360" y2="62" stroke="#34d399" stroke-width="2"/>
    <text x="366" y="66" fill="#34d399" font-size="10.5">VDD_HOLDUP (droops only ~30 mV)</text>
    <line x1="290" y1="62" x2="290" y2="76" stroke="#34d399" stroke-width="1.6"/>
    <line x1="278" y1="76" x2="302" y2="76" stroke="#34d399" stroke-width="2"/>
    <line x1="278" y1="82" x2="302" y2="82" stroke="#34d399" stroke-width="2"/>
    <text x="272" y="83" text-anchor="end" fill="#94a3b8" font-size="9">1 nF</text>
    <!-- Middle path: Fast RC -->
    <rect x="170" y="85" width="76" height="18" rx="3" fill="#1e293b" stroke="#38bdf8"/>
    <text x="208" y="97" text-anchor="middle" fill="#bae6fd" font-size="9">R_fast 450k</text>
    <line x1="246" y1="94" x2="545" y2="94" stroke="#38bdf8" stroke-width="1.8"/>
    <text x="415" y="88" text-anchor="middle" fill="#38bdf8" font-size="9">env_fast (τ = 0.45 µs — tracks notches)</text>
    <!-- Bottom path: Slow RC -->
    <line x1="145" y1="94" x2="145" y2="146" stroke="#a78bfa" stroke-width="1.8"/>
    <line x1="145" y1="146" x2="170" y2="146" stroke="#a78bfa" stroke-width="1.8"/>
    <rect x="170" y="137" width="76" height="18" rx="3" fill="#1e293b" stroke="#a78bfa"/>
    <text x="208" y="149" text-anchor="middle" fill="#ddd6fe" font-size="9">R_slow 2.8M</text>
    <line x1="246" y1="146" x2="545" y2="146" stroke="#a78bfa" stroke-width="1.8"/>
    <text x="415" y="162" text-anchor="middle" fill="#a78bfa" font-size="9">0.82 × env_slow (τ = 28 µs — adaptive threshold)</text>
    <!-- Comparator -->
    <polygon points="545,78 545,164 622,121" fill="#1e293b" stroke="#34d399" stroke-width="2"/>
    <text x="560" y="102" fill="#38bdf8" font-size="13">+</text>
    <text x="560" y="150" fill="#a78bfa" font-size="13">−</text>
    <line x1="622" y1="121" x2="682" y2="121" stroke="#34d399" stroke-width="2.2"/>
    <rect x="682" y="101" width="110" height="40" rx="6" fill="#0f172a" stroke="#34d399"/>
    <text x="737" y="118" text-anchor="middle" fill="#a7f3d0" font-size="10">DATA_OUT</text>
    <text x="737" y="132" text-anchor="middle" fill="#94a3b8" font-size="9">→ Gen2 FSM</text>
  </svg>`;
}

export function renderTramAndNvmSchematics() {
  return {
    tram: `<svg viewBox="0 0 420 215" xmlns="http://www.w3.org/2000/svg" font-family="JetBrains Mono, monospace">
      <rect x="8" y="10" width="404" height="195" rx="8" fill="#111827" stroke="#38bdf8" stroke-width="1.2"/>
      <text x="210" y="30" text-anchor="middle" fill="#38bdf8" font-size="11" font-weight="600">TRAM SESSION CELL (1-BIT LEAKY DRAM)</text>
      <!-- WE level shifter -->
      <rect x="115" y="42" width="112" height="24" rx="4" fill="#1e293b" stroke="#f59e0b"/>
      <text x="171" y="57" text-anchor="middle" fill="#fde68a" font-size="9">WE (overdriven 2V)</text>
      <line x1="171" y1="66" x2="171" y2="90" stroke="#f59e0b" stroke-width="1.8"/>
      <!-- Access FET -->
      <line x1="28" y1="106" x2="132" y2="106" stroke="#34d399" stroke-width="2"/>
      <text x="26" y="102" fill="#34d399" font-size="10">DIN</text>
      <rect x="132" y="90" width="78" height="32" rx="4" fill="#1e293b" stroke="#34d399"/>
      <text x="171" y="105" text-anchor="middle" fill="#a7f3d0" font-size="9">High-Vt IO</text>
      <text x="171" y="117" text-anchor="middle" fill="#94a3b8" font-size="8.5">NMOS Pass</text>
      <line x1="210" y1="106" x2="310" y2="106" stroke="#38bdf8" stroke-width="2"/>
      <!-- Cap & bleed -->
      <circle cx="255" cy="106" r="3.5" fill="#38bdf8"/>
      <line x1="255" y1="106" x2="255" y2="136" stroke="#38bdf8" stroke-width="1.8"/>
      <line x1="238" y1="136" x2="272" y2="136" stroke="#38bdf8" stroke-width="2.5"/>
      <line x1="238" y1="145" x2="272" y2="145" stroke="#38bdf8" stroke-width="2.5"/>
      <line x1="255" y1="145" x2="255" y2="176" stroke="#64748b" stroke-width="1.6"/>
      <text x="206" y="150" text-anchor="end" fill="#bae6fd" font-size="9">C_tram</text>
      <text x="206" y="162" text-anchor="end" fill="#94a3b8" font-size="8.5">0.5-2 pF</text>
      <text x="280" y="156" fill="#fb7185" font-size="8.5">I_leak ~0.2pA</text>
      <text x="280" y="168" fill="#94a3b8" font-size="8.5">(S1 +bleed)</text>
      <line x1="235" y1="176" x2="275" y2="176" stroke="#64748b" stroke-width="2"/>
      <!-- Sense Amp -->
      <rect x="310" y="84" width="88" height="46" rx="5" fill="#1e293b" stroke="#a78bfa"/>
      <text x="354" y="104" text-anchor="middle" fill="#ddd6fe" font-size="9.5">POR Sense</text>
      <text x="354" y="118" text-anchor="middle" fill="#94a3b8" font-size="8.5">Flag A / B</text>
    </svg>`,
    nvm: `<svg viewBox="0 0 420 215" xmlns="http://www.w3.org/2000/svg" font-family="JetBrains Mono, monospace">
      <rect x="8" y="10" width="404" height="195" rx="8" fill="#111827" stroke="#a78bfa" stroke-width="1.2"/>
      <text x="210" y="30" text-anchor="middle" fill="#a78bfa" font-size="11" font-weight="600">SINGLE-POLY LOGIC-CMOS FN TUNNELING CELL</text>
      <!-- Shared Floating Gate Poly bar -->
      <rect x="74" y="96" width="272" height="12" rx="3" fill="#f59e0b" fill-opacity="0.28" stroke="#f59e0b" stroke-width="1.8"/>
      <text x="210" y="105" text-anchor="middle" fill="#fde68a" font-size="8.5" font-weight="600">FLOATING GATE (SINGLE POLYSILICON NODE V_FG)</text>
      <!-- Big Coupling Cap (left) -->
      <rect x="78" y="54" width="110" height="24" rx="4" fill="#1e293b" stroke="#38bdf8"/>
      <text x="133" y="69" text-anchor="middle" fill="#bae6fd" font-size="9">V_CG (C_couple=50fF)</text>
      <line x1="133" y1="78" x2="133" y2="96" stroke="#38bdf8" stroke-width="2"/>
      <text x="133" y="124" text-anchor="middle" fill="#38bdf8" font-size="8.5">α ≈ 83% coupling</text>
      <!-- Tiny Tunnel Cap (right) -->
      <rect x="256" y="54" width="88" height="24" rx="4" fill="#1e293b" stroke="#fb7185"/>
      <text x="300" y="69" text-anchor="middle" fill="#fecdd3" font-size="9">V_TUN (5 fF)</text>
      <line x1="300" y1="78" x2="300" y2="96" stroke="#fb7185" stroke-width="2" stroke-dasharray="3 2"/>
      <text x="300" y="124" text-anchor="middle" fill="#fb7185" font-size="8.5">6.5nm oxide (~12 MV/cm)</text>
      <!-- pFET Readout (bottom) -->
      <line x1="210" y1="108" x2="210" y2="142" stroke="#34d399" stroke-width="2"/>
      <rect x="148" y="142" width="124" height="36" rx="5" fill="#1e293b" stroke="#34d399"/>
      <text x="210" y="158" text-anchor="middle" fill="#a7f3d0" font-size="9.5">pFET Readout</text>
      <text x="210" y="171" text-anchor="middle" fill="#94a3b8" font-size="8.5">I_ds → Sense Amp</text>
      <text x="210" y="195" text-anchor="middle" fill="#94a3b8" font-size="9">V_FG &lt; 0 ⇒ ON ('1')  |  V_FG &gt; 0.5V ⇒ OFF ('0')</text>
    </svg>`
  };
}

export function renderFgRectifierSchematic() {
  return `<svg viewBox="0 0 820 220" xmlns="http://www.w3.org/2000/svg" font-family="JetBrains Mono, monospace">
    <rect x="12" y="14" width="796" height="192" rx="8" fill="#111827" stroke="#f59e0b" stroke-width="1.3"/>
    <text x="410" y="36" text-anchor="middle" fill="#f59e0b" font-size="11.5" font-weight="600">IMPINJ US 7,561,866 (FIG. 9) — FLOATING-GATE Vt-TRIMMED BSIM4 RECTIFIER STAGE</text>

    <!-- RF Phase 1 & 2 -->
    <text x="34" y="82" fill="#38bdf8" font-size="10">PHASE 1 (915MHz)</text>
    <line x1="142" y1="78" x2="225" y2="78" stroke="#38bdf8" stroke-width="2"/>
    <line x1="225" y1="67" x2="225" y2="89" stroke="#38bdf8" stroke-width="2.4"/>
    <line x1="232" y1="67" x2="232" y2="89" stroke="#38bdf8" stroke-width="2.4"/>
    <text x="228" y="60" text-anchor="middle" fill="#bae6fd" font-size="9">C_rf</text>
    <line x1="232" y1="78" x2="310" y2="78" stroke="#38bdf8" stroke-width="2"/>

    <!-- Node n_k -> M_sw -> Node n_k+1 -->
    <text x="44" y="148" fill="#94a3b8" font-size="10">DC_IN (n_k)</text>
    <line x1="120" y1="144" x2="310" y2="144" stroke="#cbd5e1" stroke-width="2"/>
    <circle cx="310" cy="144" r="3.5" fill="#cbd5e1"/>
    <line x1="310" y1="78" x2="310" y2="144" stroke="#38bdf8" stroke-width="1.6"/>

    <!-- Switching BSIM4 NMOS -->
    <rect x="360" y="124" width="128" height="40" rx="5" fill="#1e293b" stroke="#34d399" stroke-width="1.8"/>
    <text x="424" y="141" text-anchor="middle" fill="#a7f3d0" font-size="10">M_sw (PTM180N)</text>
    <text x="424" y="155" text-anchor="middle" fill="#94a3b8" font-size="8.5">BSIM4 Vth0 = +0.40V</text>
    <line x1="310" y1="144" x2="360" y2="144" stroke="#cbd5e1" stroke-width="2"/>
    <line x1="488" y1="144" x2="620" y2="144" stroke="#34d399" stroke-width="2.2"/>
    <text x="630" y="148" fill="#34d399" font-size="10.5" font-weight="600">→ NEXT STAGE / VDD</text>

    <!-- Isolated Floating Gate Bar -->
    <rect x="330" y="72" width="190" height="22" rx="4" fill="#f59e0b" fill-opacity="0.24" stroke="#f59e0b" stroke-width="1.8"/>
    <text x="425" y="86" text-anchor="middle" fill="#fde68a" font-size="9.5" font-weight="600">FLOATING GATE (V_FG = n_k + ΔV_trim)</text>
    <line x1="424" y1="94" x2="424" y2="124" stroke="#f59e0b" stroke-width="2"/>
    <!-- Coupling cap from n_k to FG -->
    <line x1="310" y1="108" x2="365" y2="108" stroke="#38bdf8" stroke-width="1.5"/>
    <line x1="365" y1="94" x2="365" y2="108" stroke="#38bdf8" stroke-width="1.5"/>

    <!-- Tunneling Reference Transistor (Factory Trim) -->
    <rect x="572" y="60" width="212" height="52" rx="6" fill="#0f172a" stroke="#a78bfa" stroke-dasharray="4 3"/>
    <text x="678" y="78" text-anchor="middle" fill="#ddd6fe" font-size="9.5" font-weight="600">REF TUNNELING DEVICE</text>
    <text x="678" y="92" text-anchor="middle" fill="#94a3b8" font-size="8.5">Injects Q_fg at manufacture</text>
    <text x="678" y="104" text-anchor="middle" fill="#34d399" font-size="8.5">0.0 nA static bias power!</text>
    <line x1="520" y1="83" x2="572" y2="83" stroke="#a78bfa" stroke-width="1.6" stroke-dasharray="3 2"/>

    <text x="410" y="192" text-anchor="middle" fill="#94a3b8" font-size="9.5">
      ΔV_trim = 0V ⇒ V_DD = 0.38V (dead)  |  ΔV_trim ≈ +0.34V ⇒ V_DD = 1.20V (peak!)  |  ΔV_trim = +0.68V ⇒ 0.16V (reverse leakage)
    </text>
  </svg>`;
}

export function renderKotaniVs597Schematic() {
  return `<svg viewBox="0 0 820 235" xmlns="http://www.w3.org/2000/svg" font-family="JetBrains Mono, monospace">
    <!-- Left: Kotani 2009 4-T Parallel Cross-Coupled Bridge -->
    <rect x="12" y="12" width="386" height="212" rx="8" fill="#111827" stroke="#38bdf8" stroke-width="1.3"/>
    <text x="205" y="34" text-anchor="middle" fill="#38bdf8" font-size="11" font-weight="600">KOTANI et al. (IEEE JSSC NOV 2009)</text>
    <text x="205" y="48" text-anchor="middle" fill="#94a3b8" font-size="9.5">4-Transistor Parallel Cross-Coupled Bridge</text>

    <text x="26" y="92" fill="#f59e0b" font-size="9.5">RF+</text>
    <line x1="52" y1="88" x2="108" y2="88" stroke="#f59e0b" stroke-width="1.8"/>
    <text x="26" y="162" fill="#38bdf8" font-size="9.5">RF−</text>
    <line x1="52" y1="158" x2="108" y2="158" stroke="#38bdf8" stroke-width="1.8"/>

    <!-- 4-T Bridge boxes -->
    <rect x="108" y="68" width="66" height="34" rx="4" fill="#1e293b" stroke="#34d399"/>
    <text x="141" y="83" text-anchor="middle" fill="#a7f3d0" font-size="9">Mn1</text>
    <text x="141" y="95" text-anchor="middle" fill="#94a3b8" font-size="8">g = RF−</text>

    <rect x="108" y="140" width="66" height="34" rx="4" fill="#1e293b" stroke="#34d399"/>
    <text x="141" y="155" text-anchor="middle" fill="#a7f3d0" font-size="9">Mn2</text>
    <text x="141" y="167" text-anchor="middle" fill="#94a3b8" font-size="8">g = RF+</text>

    <rect x="228" y="68" width="66" height="34" rx="4" fill="#1e293b" stroke="#a78bfa"/>
    <text x="261" y="83" text-anchor="middle" fill="#ddd6fe" font-size="9">Mp1</text>
    <text x="261" y="95" text-anchor="middle" fill="#94a3b8" font-size="8">g = RF−</text>

    <rect x="228" y="140" width="66" height="34" rx="4" fill="#1e293b" stroke="#a78bfa"/>
    <text x="261" y="155" text-anchor="middle" fill="#ddd6fe" font-size="9">Mp2</text>
    <text x="261" y="167" text-anchor="middle" fill="#94a3b8" font-size="8">g = RF+</text>

    <!-- Parallel paths -->
    <line x1="174" y1="85" x2="228" y2="85" stroke="#f59e0b" stroke-width="1.8"/>
    <line x1="174" y1="157" x2="228" y2="157" stroke="#38bdf8" stroke-width="1.8"/>
    <line x1="294" y1="85" x2="338" y2="121" stroke="#34d399" stroke-width="1.8"/>
    <line x1="294" y1="157" x2="338" y2="121" stroke="#34d399" stroke-width="1.8"/>
    <text x="344" y="125" fill="#34d399" font-size="10">OUT</text>
    <text x="205" y="198" text-anchor="middle" fill="#bae6fd" font-size="9">2 parallel paths: conducts on BOTH half-cycles</text>
    <text x="205" y="212" text-anchor="middle" fill="#94a3b8" font-size="8.5">0.18 µm BSIM4 sim (4 caps): VDD = 1.43 V</text>

    <!-- Right: Impinj US 8,115,597 2-T Series Synchronous Element -->
    <rect x="422" y="12" width="386" height="212" rx="8" fill="#111827" stroke="#34d399" stroke-width="1.3"/>
    <text x="615" y="34" text-anchor="middle" fill="#34d399" font-size="11" font-weight="600">IMPINJ US 8,115,597 (FILED MAR 2008)</text>
    <text x="615" y="48" text-anchor="middle" fill="#94a3b8" font-size="9.5">2-Transistor Series Single-Path Synchronous Element</text>

    <!-- Single series path BN -> Q1(PMOS) -> AN -> Q2(NMOS) -> EN -->
    <circle cx="458" cy="120" r="4" fill="#f59e0b"/>
    <text x="458" y="106" text-anchor="middle" fill="#fde68a" font-size="9.5">BN (RF+)</text>
    <line x1="462" y1="120" x2="500" y2="120" stroke="#f59e0b" stroke-width="2.2"/>

    <rect x="500" y="98" width="84" height="44" rx="5" fill="#1e293b" stroke="#a78bfa" stroke-width="1.8"/>
    <text x="542" y="116" text-anchor="middle" fill="#ddd6fe" font-size="9.5">Q1 (PMOS)</text>
    <text x="542" y="131" text-anchor="middle" fill="#38bdf8" font-size="8.5">gate = EN (RF−)</text>

    <line x1="584" y1="120" x2="646" y2="120" stroke="#e2e8f0" stroke-width="2.2"/>
    <circle cx="615" cy="120" r="3.5" fill="#e2e8f0"/>
    <text x="615" y="106" text-anchor="middle" fill="#cbd5e1" font-size="9">AN (float)</text>

    <rect x="646" y="98" width="84" height="44" rx="5" fill="#1e293b" stroke="#34d399" stroke-width="1.8"/>
    <text x="688" y="116" text-anchor="middle" fill="#a7f3d0" font-size="9.5">Q2 (NMOS)</text>
    <text x="688" y="131" text-anchor="middle" fill="#f59e0b" font-size="8.5">gate = BN (RF+)</text>

    <line x1="730" y1="120" x2="770" y2="120" stroke="#38bdf8" stroke-width="2.2"/>
    <circle cx="770" cy="120" r="4" fill="#38bdf8"/>
    <text x="770" y="106" text-anchor="middle" fill="#bae6fd" font-size="9.5">EN (RF−)</text>

    <!-- Cross-gate arcs -->
    <path d="M458 126 Q565 178 688 142" fill="none" stroke="#f59e0b" stroke-width="1.2" stroke-dasharray="3 2"/>
    <path d="M770 126 Q665 178 542 142" fill="none" stroke="#38bdf8" stroke-width="1.2" stroke-dasharray="3 2"/>

    <text x="615" y="198" text-anchor="middle" fill="#a7f3d0" font-size="9">Single series path: BOTH slam ON or BOTH slam OFF</text>
    <text x="615" y="212" text-anchor="middle" fill="#94a3b8" font-size="8.5">0.18 µm BSIM4 sim (4 caps): VDD = 1.67 V (won IPR2020-00519!)</text>
  </svg>`;
}
