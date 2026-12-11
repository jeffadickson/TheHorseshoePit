// rtl/tb_gen2_tag.v
// Icarus Verilog testbench for extended gen2_tag.v (Select, Read, Write w/ HV power check, Lock, Kill)

`timescale 1ns/1ps

module tb_gen2_tag;
    reg         clk = 0, rst_n = 0;
    reg  [15:0] lfsr_seed = 16'hBEEF;
    reg  [95:0] epc_init = 96'h3034_257B_F400_1234_5678_9ABC;
    reg  [15:0] pc_in  = 16'h3000;
    reg  [31:0] tid_serial = 32'hE280_1190;
    reg  [31:0] user_init  = 32'h0000_A5A5;
    reg  [31:0] kill_pwd   = 32'hCAFE_BABE;
    reg         pwr_write_ok = 1;
    reg         tram_s1_init = 0, tram_s2_init = 0, tram_s3_init = 0, tram_s1_expired = 0;
    reg         cmd_valid = 0;
    reg  [3:0]  cmd_type = 0;
    reg  [1:0]  cmd_session = 0;
    reg         cmd_target = 0;
    reg  [3:0]  cmd_q = 0;
    reg  [1:0]  cmd_updn = 0;
    reg  [15:0] cmd_rn16 = 0;
    reg  [31:0] cmd_data = 0;

    wire [2:0]  state, resp_type;
    wire [3:0]  sess_flags, cur_q;
    wire        sl_flag, resp_valid;
    wire [1:0]  lock_bits, cur_session;
    wire [14:0] slot_cnt;
    wire [15:0] rn16_reg, handle_reg, resp_data, epc_crc16;
    wire [95:0] epc_mem;
    wire [31:0] user_mem;

    gen2_tag dut (
        .clk(clk), .rst_n(rst_n), .lfsr_seed(lfsr_seed),
        .epc_init(epc_init), .pc_in(pc_in), .tid_serial(tid_serial),
        .user_init(user_init), .kill_pwd(kill_pwd), .pwr_write_ok(pwr_write_ok),
        .tram_s1_init(tram_s1_init), .tram_s2_init(tram_s2_init),
        .tram_s3_init(tram_s3_init), .tram_s1_expired(tram_s1_expired),
        .cmd_valid(cmd_valid), .cmd_type(cmd_type), .cmd_session(cmd_session),
        .cmd_target(cmd_target), .cmd_q(cmd_q), .cmd_updn(cmd_updn),
        .cmd_rn16(cmd_rn16), .cmd_data(cmd_data),
        .state(state), .sess_flags(sess_flags), .sl_flag(sl_flag), .lock_bits(lock_bits),
        .slot_cnt(slot_cnt), .cur_q(cur_q), .cur_session(cur_session),
        .rn16_reg(rn16_reg), .handle_reg(handle_reg), .epc_mem(epc_mem), .user_mem(user_mem),
        .resp_valid(resp_valid), .resp_type(resp_type), .resp_data(resp_data), .epc_crc16(epc_crc16)
    );

    always #5 clk = ~clk;

    task send_cmd(input [3:0] t, input [1:0] s, input tgt, input [3:0] q,
                  input [1:0] updn, input [15:0] rn, input [31:0] dat);
    begin
        @(negedge clk);
        cmd_valid = 1; cmd_type = t; cmd_session = s; cmd_target = tgt;
        cmd_q = q; cmd_updn = updn; cmd_rn16 = rn; cmd_data = dat;
        @(posedge clk); #1;
        cmd_valid = 0;
    end
    endtask

    reg [15:0] rn, h, old_crc;
    integer fails = 0;

    initial begin
        rst_n = 0; #20; rst_n = 1;
        old_crc = epc_crc16;

        // 1. Select EPC prefix 0x3034 (mask 0xFFFF) -> SL=1
        send_cmd(4'd10, 0, 0, 0, 0, 16'hFFFF, 32'h0000_3034);
        if (!sl_flag) begin $display("FAIL SELECT MATCH"); fails = fails + 1; end

        // 2. Query(S2, A, Q=0, SL-filter=1) -> Reply -> ACK -> Req_RN -> Open
        send_cmd(4'd1, 2'd2, 1'b0, 4'd0, 2'd1, 0, 0);
        rn = resp_data;
        send_cmd(4'd4, 2'd2, 1'b0, 4'd0, 0, rn, 0);
        send_cmd(4'd6, 2'd2, 1'b0, 4'd0, 0, rn, 0);
        h = resp_data;
        if (state !== 3'd4) begin $display("FAIL OPEN"); fails = fails + 1; end

        // 3. Read User bank (bank=3) -> 0xA5A5
        send_cmd(4'd11, 2'd2, 0, 0, 2'd3, h, 0);
        if (resp_type !== 3'd4 || resp_data !== 16'hA5A5) begin $display("FAIL READ USER"); fails = fails + 1; end

        // 4. Write EPC low word with pwr_write_ok=0 -> ERR_PWR (0x000B)!
        pwr_write_ok = 0;
        send_cmd(4'd12, 2'd2, 0, 0, 2'd1, h, 32'h0000_1111);
        if (resp_type !== 3'd7 || resp_data !== 16'h000B) begin $display("FAIL LOW PWR ERR"); fails = fails + 1; end

        // 5. Write EPC low word with pwr_write_ok=1 -> succeeds & updates CRC16!
        pwr_write_ok = 1;
        send_cmd(4'd12, 2'd2, 0, 0, 2'd1, h, 32'h0000_7777);
        if (resp_type !== 3'd5 || epc_mem[15:0] !== 16'h7777 || epc_crc16 === old_crc) begin
            $display("FAIL WRITE EPC"); fails = fails + 1;
        end

        // 6. Lock EPC bank -> subsequent Write returns ERR_LOCK (0x0004)!
        send_cmd(4'd13, 2'd2, 0, 0, 2'd1, h, 0);
        send_cmd(4'd12, 2'd2, 0, 0, 2'd1, h, 32'h0000_8888);
        if (resp_type !== 3'd6 || resp_data !== 16'h0004 || epc_mem[15:0] !== 16'h7777) begin
            $display("FAIL LOCK PROTECT"); fails = fails + 1;
        end

        // 7. QueryRep(S2) in Open -> flips S2 A->B and goes Ready
        send_cmd(4'd2, 2'd2, 0, 0, 0, 0, 0);
        if (state !== 3'd0 || sess_flags[2] !== 1'b1) begin $display("FAIL QREP FLIP"); fails = fails + 1; end

        if (fails == 0) $display("PASS: ALL EXTENDED GEN2 VERILOG RTL TESTS PASSED! (new CRC16=0x%04h)", epc_crc16);
        else            $display("FAIL: %0d errors", fails);
        $finish;
    end
endmodule
