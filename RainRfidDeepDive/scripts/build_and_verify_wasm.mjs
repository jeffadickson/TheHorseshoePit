// scripts/build_and_verify_wasm.mjs
// Builds wasm/gen2_tag.wasm, runs Icarus Verilog + Verilator 5.020 on rtl/gen2_tag.v,
// and asserts 100% cycle-for-cycle bit-exact parity between Verilator RTL and WASM.

import fs from 'fs';
import { execSync } from 'child_process';
import wabtFactory from 'wabt';

const wabt = await wabtFactory();
const watSrc = fs.readFileSync('wasm/gen2_tag.wat', 'utf8');
const mod = wabt.parseWat('gen2_tag.wat', watSrc);
mod.validate();
const { buffer } = mod.toBinary({ log: false, write_debug_names: false });
fs.writeFileSync('wasm/gen2_tag.wasm', Buffer.from(buffer));
console.log(`Built wasm/gen2_tag.wasm (${buffer.length} bytes)`);

const wslRtlDir = process.cwd().replace(/^([A-Za-z]):/, (_, d) => `/mnt/${d.toLowerCase()}`).replace(/\\/g, '/') + '/rtl';

// 1) Icarus Verilog testbench
const ivOut = execSync(
  `wsl bash -c "cd '${wslRtlDir}' && iverilog -o tb_gen2.vvp gen2_tag.v tb_gen2_tag.v && vvp tb_gen2.vvp"`,
  { encoding: 'utf8' }
).trim();
console.log('Icarus Verilog:\n  ' + ivOut.replace(/\r?\n/g, '\n  '));

// 2) Verilator RTL binary
const verOut = execSync(
  `wsl bash -c "cd '${wslRtlDir}' && verilator --cc --exe --build -j 2 -Wno-WIDTHEXPAND -Wno-WIDTHTRUNC gen2_tag.v sim_main.cpp -o Vgen2_sim >/dev/null 2>&1 && ./obj_dir/Vgen2_sim"`,
  { encoding: 'utf8' }
).trim().split(/\r?\n/).map(line => JSON.parse(line));

// 3) Execute identical stimulus on compiled WASM
const { instance } = await WebAssembly.instantiate(buffer);
const { tag_reset, tag_step, tag_get } = instance.exports;
tag_reset(0, 0xBEEF, 0x3000, 0x3034257B, 0xF4001234, 0x56789ABC, 0xE2801190, 0x0000A5A5, 0xCAFEBABE, 0, 0, 0);

const wasmOut = [];
const runStep = (step, type, sess, tgt, q, updn, rn, dat, pwrOk = 1) => {
  tag_step(0, type !== 0 ? 1 : 0, type, sess, tgt, q, updn, rn, dat, 0, pwrOk);
  wasmOut.push({
    step,
    state: tag_get(0, 0),
    flags: tag_get(0, 4),
    sl:    tag_get(0, 52),
    lock:  tag_get(0, 56),
    slot:  tag_get(0, 8),
    q:     tag_get(0, 12),
    rv:    tag_get(0, 32),
    rt:    tag_get(0, 36),
    rd:    tag_get(0, 40) >>> 0,
    crc16: tag_get(0, 44) >>> 0,
    epclo: (tag_get(0, 72) >>> 0) & 0xFFFF,
  });
};

runStep(0, 10, 0, 0, 0, 0, 0xFFFF, 0x3034);
runStep(1, 1,  2, 0, 0, 1, 0, 0);
let rn = tag_get(0, 40) >>> 0;
runStep(2, 4,  2, 0, 0, 0, rn, 0);
runStep(3, 6,  2, 0, 0, 0, rn, 0);
let h = tag_get(0, 40) >>> 0;
runStep(4, 11, 2, 0, 0, 3, h, 0);
runStep(5, 12, 2, 0, 0, 1, h, 0x1111, 0);
runStep(6, 12, 2, 0, 0, 1, h, 0x7777, 1);
runStep(7, 13, 2, 0, 0, 1, h, 0, 1);
runStep(8, 12, 2, 0, 0, 1, h, 0x8888, 1);
runStep(9, 2,  2, 0, 0, 0, 0, 0);
runStep(10,1,  2, 0, 0, 0, 0, 0);
runStep(11,1,  2, 1, 0, 0, 0, 0);
rn = tag_get(0, 40) >>> 0;
runStep(12,4,  2, 1, 0, 0, rn, 0);
runStep(13,6,  2, 1, 0, 0, rn, 0);
h = tag_get(0, 40) >>> 0;
runStep(14,8,  2, 1, 0, 0, h, 0xCAFEBABE, 1);
runStep(15,1,  2, 1, 0, 0, 0, 0);

if (verOut.length !== wasmOut.length) throw new Error('Length mismatch');
let mismatches = 0;
for (let i = 0; i < verOut.length; i++) {
  if (JSON.stringify(verOut[i]) !== JSON.stringify(wasmOut[i])) {
    console.error(`MISMATCH at ${i}:\n  V: ${JSON.stringify(verOut[i])}\n  W: ${JSON.stringify(wasmOut[i])}`);
    mismatches++;
  }
}
if (mismatches) process.exit(1);
console.log(`PASS: 100% BIT-EXACT PARITY across ${verOut.length} extended Gen2 cycles (Select/Read/Write/HV-Power/Lock/Kill) between Verilator RTL and WASM!`);
