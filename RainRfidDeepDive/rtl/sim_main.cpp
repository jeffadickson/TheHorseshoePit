// rtl/sim_main.cpp
// Verilator C++ harness for extended gen2_tag.v (inventory + Select + Read + Write + Lock + Kill)

#include "Vgen2_tag.h"
#include "verilated.h"
#include <cstdio>
#include <cstdint>

static void tick(Vgen2_tag* dut) {
    dut->clk = 0; dut->eval();
    dut->clk = 1; dut->eval();
}

int main(int argc, char** argv) {
    Verilated::commandArgs(argc, argv);
    Vgen2_tag* dut = new Vgen2_tag;

    dut->epc_init[0] = 0x56789ABC;
    dut->epc_init[1] = 0xF4001234;
    dut->epc_init[2] = 0x3034257B;
    dut->pc_in       = 0x3000;
    dut->tid_serial  = 0xE2801190;
    dut->user_init   = 0x0000A5A5;
    dut->kill_pwd    = 0xCAFEBABE;
    dut->lfsr_seed   = 0xBEEF;
    dut->pwr_write_ok = 1;
    dut->tram_s1_init = 0; dut->tram_s2_init = 0; dut->tram_s3_init = 0; dut->tram_s1_expired = 0;
    dut->cmd_valid = 0; dut->cmd_type = 0; dut->cmd_session = 0; dut->cmd_target = 0;
    dut->cmd_q = 0; dut->cmd_updn = 0; dut->cmd_rn16 = 0; dut->cmd_data = 0;

    dut->rst_n = 1; dut->clk = 0; dut->eval();
    dut->rst_n = 0; dut->eval();
    dut->rst_n = 1; dut->eval();

    auto run_step = [&](int step, int type, int sess, int tgt, int q, int updn, uint16_t rn, uint32_t dat, int pwr_ok = 1) {
        dut->pwr_write_ok = pwr_ok;
        dut->cmd_valid    = (type != 0);
        dut->cmd_type     = type;
        dut->cmd_session  = sess;
        dut->cmd_target   = tgt;
        dut->cmd_q        = q;
        dut->cmd_updn     = updn;
        dut->cmd_rn16     = rn;
        dut->cmd_data     = dat;
        tick(dut);
        std::printf("{\"step\":%d,\"state\":%d,\"flags\":%d,\"sl\":%d,\"lock\":%d,\"slot\":%d,\"q\":%d,\"rv\":%d,\"rt\":%d,\"rd\":%u,\"crc16\":%u,\"epclo\":%u}\n",
            step, dut->state, dut->sess_flags, dut->sl_flag, dut->lock_bits, dut->slot_cnt, dut->cur_q,
            dut->resp_valid, dut->resp_type, dut->resp_data, dut->epc_crc16, dut->epc_mem[0] & 0xFFFF);
    };

    run_step(0, 10, 0, 0, 0, 0, 0xFFFF, 0x3034);    // Select(mask=FFFF, pat=3034) -> SL=1
    run_step(1, 1,  2, 0, 0, 1, 0, 0);              // Query(S2, A, Q=0, SL=1) -> Reply RN16
    uint16_t rn = dut->resp_data;
    run_step(2, 4,  2, 0, 0, 0, rn, 0);             // ACK -> Acknowledged
    run_step(3, 6,  2, 0, 0, 0, rn, 0);             // Req_RN -> Open, handle
    uint16_t h = dut->resp_data;
    run_step(4, 11, 2, 0, 0, 3, h, 0);              // Read User bank -> 0xA5A5
    run_step(5, 12, 2, 0, 0, 1, h, 0x1111, 0);      // Write EPC w/ low RF power -> ERR_PWR (0x000B)
    run_step(6, 12, 2, 0, 0, 1, h, 0x7777, 1);      // Write EPC w/ HV pump OK -> succeeds, CRC changes!
    run_step(7, 13, 2, 0, 0, 1, h, 0, 1);           // Lock EPC bank
    run_step(8, 12, 2, 0, 0, 1, h, 0x8888, 1);      // Write locked EPC -> ERR_LOCK (0x0004)
    run_step(9, 2,  2, 0, 0, 0, 0, 0);              // QueryRep(S2) -> implicit A->B flip, Ready
    run_step(10,1,  2, 0, 0, 0, 0, 0);              // Query(S2, A) -> ignored (flag=B)
    run_step(11,1,  2, 1, 0, 0, 0, 0);              // Query(S2, B) -> Reply
    rn = dut->resp_data;
    run_step(12,4,  2, 1, 0, 0, rn, 0);             // ACK -> Acknowledged
    run_step(13,6,  2, 1, 0, 0, rn, 0);             // Req_RN -> Open
    h = dut->resp_data;
    run_step(14,8,  2, 1, 0, 0, h, 0xCAFEBABE, 1);  // Kill -> KILLED
    run_step(15,1,  2, 1, 0, 0, 0, 0);              // Query -> stays KILLED

    delete dut;
    return 0;
}
