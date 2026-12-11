# RAIN RFID Silicon Deep Dive

Interactive full-chip exploration of a 915 MHz passive UHF (ISO/IEC 18000-63 / RAIN) RFID tag IC—combining microscope die teardowns, transistor-level SVG schematics, **7 live BSIM4 `ngspice-45.2` (WASM) simulations**, a **Verilator-verified Tiny Tapeout Verilog RTL implementation** (`tt_um_rain_rfid`) compiled with bit-exact parity to WebAssembly (`gen2_tag.wasm`), and a **200-tag dynamic-Q reader interrogator simulator**.

**Live Interactive Site:** [https://jeffadickson.github.io/TheHorseshoePit/RainRfidDeepDive/](https://jeffadickson.github.io/TheHorseshoePit/RainRfidDeepDive/)

## What's Inside

- **Interactive Die Teardown (`assets/`):** Stitched microscope die photos of the Impinj Monza R6 (`IMPINJ KELSO`) and Monza 4 with clickable silicon-block overlays, DogBone antenna closeup, and scale comparisons (courtesy of Ken Shirriff / `righto.com`).
- **7 Real BSIM4 (`level=54`) `ngspice-45.2` Netlists (`spice/`):**
  1. `01_rectifier_915mhz.cir` — 4-stage differential cross-coupled `CMOS90` (`N90`/`P90`) 915 MHz rectifier + shunt clamp
  2. `02_backscatter_ask_psk.cir` — Resistive (ASK) vs. capacitive (PSK) backscatter modulator droop comparison (`CMOS90`)
  3. `03_envelope_pie_slicer.cir` — PIE downlink notches, 1 nF hold-up capacitor droop, and adaptive fast/slow RC slicer
  4. `04_tram_persistence.cir` — 4-session TRAM leaky-capacitor persistence cells (`PTM180N`) across a 1.8 s RF dropout
  5. `05_single_poly_nvm_fn.cir` — Single-poly logic-CMOS bidirectional Fowler-Nordheim tunneling NVM cell (`PTM180P`)
  6. `06_fg_vt_trimmed_rectifier.cir` — Impinj `US 7,561,866` floating-gate $V_t$-trimmed BSIM4 rectifier (`0.38 V → 1.20 V → 0.19 V`)
  7. `07_kotani_vs_impinj597.cir` — Side-by-side 0.18 µm BSIM4 shootout: diode baseline (`0.88 V`) vs. Kotani 4-T bridge (`1.43 V`, *IEEE JSSC* 2009) vs. Impinj `US 8,115,597` 2-T series synchronous element (`1.67 V`)
- **Complete Synthesizable Tiny Tapeout Verilog RTL (`rtl/`):**
  - `tt_um_rain_rfid.v` — Tiny Tapeout top-level wrapper (`ui_in[0]` = 1-wire PIE in, `uo_out[0]` = 1-wire FM0 backscatter out)
  - `pie_rx.v` — 1-wire crystal-less PIE downlink receiver (`Delimiter`, `RTcal` pivot, `TRcal` BLF lock, Gen2 `CRC-5`)
  - `gen2_tag.v` — Full 7-state Gen2v2 FSM (`Query`, `QueryRep`, `QueryAdjust`, `ACK`, `NAK`, `Req_RN`, `Select`, `Read`, `Write` w/ HV charge-pump power check, `Lock`, `Kill`, `CRC-16-CCITT`, 4 sessions + TRAM hooks)
  - `backscatter_tx.v` — 1-wire `TRcal`-locked FM0 backscatter modulator with mandatory FM0 violation preamble
  - Synthesizes cleanly in **Yosys** (`5,818` CMOS4 cells / `411` FFs) and passes full 1-wire PIE-in / FM0-out loopback (`tb_tt_um_rain_rfid.v`).
- **Bit-Exact WebAssembly Core (`wasm/gen2_tag.wasm`, 2,487 bytes):** Cross-verified cycle-for-cycle against Verilator 5.020 (`rtl/sim_main.cpp`), powering both the single-tag logic analyzer and the **200-Tag Dynamic-Q + RF Capture Reader Interrogator Simulator**.

## Quickstart

```bash
npm install
npm start             # Serves locally at http://127.0.0.1:8915
npm test              # Runs 15/15 closed-loop SPICE <-> WASM <-> Verilator/Icarus E2E tests
npm run test:browser  # Runs real headless Chrome E2E verification (all 7 ngspice WASM + 200-tag lab)
npm run build:wasm    # Recompiles wasm/gen2_tag.wat -> .wasm and verifies Verilator parity
```
