// rtl/tt_um_rain_rfid.v
// Complete Tiny Tapeout (Sky130 / IHP SG13G2) Top-Level RAIN RFID Tag Chip
// Standard Tiny Tapeout 8-in / 8-out / 8-bidir pinout:
//   ui_in[0]   : demod_in      (1-bit PIE envelope slicer input)
//   ui_in[1]   : pwr_write_ok  (HV charge-pump write-power OK)
//   ui_in[4:2] : tram_s1..3    (POR sense inputs from external/analog TRAM caps)
//   ui_in[5]   : tram_s1_exp   (S1 persistence expired flag)
//   uo_out[0]  : mod_out       (1-bit FM0 backscatter drive -> RF switch FET gate)
//   uo_out[1]  : tx_active     (backscatter active indicator)
//   uo_out[4:2]: state[2:0]    (Gen2 FSM state debug)
//   uo_out[5]  : flag_s2       (Session S2 flag A=0/B=1 -> drives TRAM cap WE)
//   uo_out[6]  : sl_flag       (Selected flag)
//   uo_out[7]  : cmd_valid     (PIE RX decoded command strobe)

`timescale 1ns/1ps

module tt_um_rain_rfid (
    input  wire [7:0] ui_in,
    output wire [7:0] uo_out,
    input  wire [7:0] uio_in,
    output wire [7:0] uio_out,
    output wire [7:0] uio_oe,
    input  wire       ena,
    input  wire       clk,
    input  wire       rst_n
);

    wire        cmd_valid;
    wire [3:0]  cmd_type;
    wire [1:0]  cmd_session;
    wire        cmd_target;
    wire [3:0]  cmd_q;
    wire [1:0]  cmd_updn;
    wire [15:0] cmd_rn16;
    wire [31:0] cmd_data;
    wire [11:0] trcal_ticks;
    wire        dr_sel;

    wire [2:0]  state;
    wire [3:0]  sess_flags;
    wire        sl_flag;
    wire [1:0]  lock_bits;
    wire [14:0] slot_cnt;
    wire [3:0]  cur_q;
    wire [1:0]  cur_session;
    wire [15:0] rn16_reg, handle_reg, resp_data, epc_crc16;
    wire [95:0] epc_mem;
    wire [31:0] user_mem;
    wire        resp_valid;
    wire [2:0]  resp_type;
    wire        tx_active, mod_out;

    // 1. 1-Wire PIE Downlink Receiver (auto-calibrates RTcal & TRcal)
    pie_rx u_pie_rx (
        .clk(clk), .rst_n(rst_n),
        .demod_in(ui_in[0]),
        .cmd_valid(cmd_valid), .cmd_type(cmd_type), .cmd_session(cmd_session),
        .cmd_target(cmd_target), .cmd_q(cmd_q), .cmd_updn(cmd_updn),
        .cmd_rn16(cmd_rn16), .cmd_data(cmd_data),
        .trcal_ticks(trcal_ticks), .dr_sel(dr_sel)
    );

    // 2. ISO/IEC 18000-63 Gen2 Tag FSM Core
    gen2_tag u_gen2_tag (
        .clk(clk), .rst_n(rst_n),
        .lfsr_seed(16'hBEEF ^ {8'h00, uio_in}),
        .epc_init(96'h3034_257B_F400_1234_5678_9ABC),
        .pc_in(16'h3000),
        .tid_serial(32'hE280_1190),
        .user_init(32'h0000_A5A5),
        .kill_pwd(32'hCAFE_BABE),
        .pwr_write_ok(ui_in[1]),
        .tram_s1_init(ui_in[2]),
        .tram_s2_init(ui_in[3]),
        .tram_s3_init(ui_in[4]),
        .tram_s1_expired(ui_in[5]),
        .cmd_valid(cmd_valid), .cmd_type(cmd_type), .cmd_session(cmd_session),
        .cmd_target(cmd_target), .cmd_q(cmd_q), .cmd_updn(cmd_updn),
        .cmd_rn16(cmd_rn16), .cmd_data(cmd_data),
        .state(state), .sess_flags(sess_flags), .sl_flag(sl_flag), .lock_bits(lock_bits),
        .slot_cnt(slot_cnt), .cur_q(cur_q), .cur_session(cur_session),
        .rn16_reg(rn16_reg), .handle_reg(handle_reg), .epc_mem(epc_mem), .user_mem(user_mem),
        .resp_valid(resp_valid), .resp_type(resp_type), .resp_data(resp_data), .epc_crc16(epc_crc16)
    );

    // 3. 1-Wire FM0 Backscatter Transmitter
    backscatter_tx u_bs_tx (
        .clk(clk), .rst_n(rst_n),
        .trcal_ticks(trcal_ticks), .dr_sel(dr_sel),
        .resp_valid(resp_valid), .resp_type(resp_type), .resp_data(resp_data),
        .pc_word(16'h3000), .epc_mem(epc_mem), .epc_crc16(epc_crc16),
        .tx_active(tx_active), .mod_out(mod_out)
    );

    assign uo_out  = {cmd_valid, sl_flag, sess_flags[2], state, tx_active, mod_out};
    assign uio_out = {sess_flags, lock_bits, 2'b00};
    assign uio_oe  = 8'h00; // uio_in used for board-level DIP seed switches

    wire _unused = &{ena, ui_in[7:6], slot_cnt, cur_q, cur_session, rn16_reg, handle_reg, user_mem, 1'b0};

endmodule
