// rtl/tb_tt_um_rain_rfid.v
// Full 1-Wire Air-Interface Loopback Testbench for Tiny Tapeout tt_um_rain_rfid!
// A simulated Gen2 Reader talks ONLY over ui_in[0] (demod_in PIE pulses) and listens
// ONLY on uo_out[0] (mod_out FM0 backscatter), decoding RN16 + full 128-bit PC+EPC+CRC16
// off the single-bit FM0 wire and verifying implicit QueryRep A->B flag flip!

`timescale 1ns/1ps

module tb_tt_um_rain_rfid;
    reg        clk = 0, rst_n = 0;
    reg  [7:0] ui_in  = 8'b0000_0011; // demod_in=1 (CW high), pwr_write_ok=1
    reg  [7:0] uio_in = 8'h00;
    wire [7:0] uo_out, uio_out, uio_oe;

    tt_um_rain_rfid dut (
        .ui_in(ui_in), .uo_out(uo_out), .uio_in(uio_in),
        .uio_out(uio_out), .uio_oe(uio_oe), .ena(1'b1), .clk(clk), .rst_n(rst_n)
    );

    // 2 MHz tag clock (500 ns period -> 2 ticks = 1 us)
    always #250 clk = ~clk;

    // PIE timing in clock ticks (at 2 MHz: Tari = 12.5 us = 25 ticks, PW = 4 us = 8 ticks)
    localparam integer DELIM_T = 25;   // 12.5 us
    localparam integer PW_T    = 8;    // 4.0 us notch
    localparam integer TARI_T  = 24;   // 12.0 us data-0
    localparam integer DATA1_T = 48;   // 24.0 us data-1
    localparam integer RTCAL_T = 72;   // 36.0 us (pivot = 36 ticks)
    localparam integer TRCAL_T = 160;  // 80.0 us -> BLF = 8 / 80 us = 100 kHz (half-bit = 10 ticks)

    task wait_ticks(input integer n);
        integer k;
        begin for (k = 0; k < n; k = k + 1) @(posedge clk); end
    endtask

    task pie_symbol(input integer total_ticks);
        begin
            ui_in[0] = 1'b1; wait_ticks(total_ticks - PW_T);
            ui_in[0] = 1'b0; wait_ticks(PW_T);
            ui_in[0] = 1'b1;
        end
    endtask

    task send_preamble(input integer with_trcal);
        begin
            ui_in[0] = 1'b0; wait_ticks(DELIM_T);
            ui_in[0] = 1'b1; wait_ticks(TARI_T - PW_T);
            ui_in[0] = 1'b0; wait_ticks(PW_T);
            pie_symbol(RTCAL_T);
            if (with_trcal) pie_symbol(TRCAL_T);
        end
    endtask

    task send_pie_bits(input [39:0] data, input integer nbits);
        integer i;
        begin
            for (i = nbits - 1; i >= 0; i = i - 1) begin
                pie_symbol(data[i] ? DATA1_T : TARI_T);
            end
            ui_in[0] = 1'b1;
        end
    endtask

    // Compute Gen2 CRC-5 over 17-bit Query payload
    function [4:0] crc5_fn(input [16:0] bits);
        integer i;
        reg [4:0] c;
        reg fb;
        begin
            c = 5'b01001;
            for (i = 16; i >= 0; i = i - 1) begin
                fb = bits[i] ^ c[4];
                c  = {c[3:0], 1'b0};
                if (fb) c = c ^ 5'b01001;
            end
            crc5_fn = c;
        end
    endfunction

    // Reader FM0 decoder: samples uo_out[0] after tx_active rises, skips 6-symbol preamble,
    // decodes N payload bits (mid-bit transition => '0', no mid-bit transition => '1')!
    task rx_fm0_bits(input integer nbits, output [127:0] out_bits);
        integer b;
        reg s_first, s_second;
        begin
            out_bits = 128'd0;
            wait(uo_out[1] == 1'b1);           // Wait for tag backscatter tx_active
            wait_ticks(6 * 20);                // Skip 6-symbol FM0 preamble (20 ticks/symbol)
            for (b = nbits - 1; b >= 0; b = b - 1) begin
                wait_ticks(5);                 // Sample 1st half of FM0 symbol
                s_first = uo_out[0];
                wait_ticks(10);                // Sample 2nd half of FM0 symbol
                s_second = uo_out[0];
                out_bits[b] = (s_first == s_second) ? 1'b1 : 1'b0;
                wait_ticks(5);                 // Advance to next symbol boundary
            end
            wait(uo_out[1] == 1'b0);           // Wait for tag reply to finish
            wait_ticks(10);
        end
    endtask

    reg [16:0] q_body;
    reg [21:0] q_frame;
    reg [127:0] rx_buf;
    reg [15:0]  got_rn16;
    reg [127:0] got_epc_frame;
    integer fails = 0;

    initial begin
        rst_n = 0; wait_ticks(10); rst_n = 1; wait_ticks(20);

        // 1. Reader sends real PIE-modulated Query(DR=0, M=0, TRext=0, Sel=00, Sess=S2(10), Tgt=A(0), Q=0) + CRC5
        q_body  = {4'b1000, 1'b0, 2'b00, 1'b0, 2'b00, 2'b10, 1'b0, 4'd0};
        q_frame = {q_body, crc5_fn(q_body)};
        send_preamble(1);
        send_pie_bits({18'd0, q_frame}, 22);

        // 2. Reader decodes 16-bit RN16 off single-wire FM0 backscatter (uo_out[0])!
        rx_fm0_bits(16, rx_buf);
        got_rn16 = rx_buf[15:0];
        $display("  [AIR RX] Decoded FM0 RN16 over 1-bit mod_out wire: 0x%04h (FSM state=%0d)", got_rn16, uo_out[4:2]);
        if (got_rn16 == 16'd0 || uo_out[4:2] !== 3'd2) begin $display("FAIL RN16 RX"); fails = fails + 1; end

        // 3. Reader sends real PIE-modulated ACK(got_rn16) over 1-bit demod_in wire!
        send_preamble(0);
        send_pie_bits({22'd0, 2'b01, got_rn16}, 18);

        // 4. Reader decodes ALL 128 FM0 bits {PC[15:0], EPC[95:0], CRC16[15:0]} off mod_out!
        rx_fm0_bits(128, got_epc_frame);
        $display("  [AIR RX] Decoded 128-bit FM0 reply: PC=0x%04h EPC=0x%024h CRC16=0x%04h (S2 flag=%0b)",
                 got_epc_frame[127:112], got_epc_frame[111:16], got_epc_frame[15:0], uo_out[5]);
        if (got_epc_frame[127:112] !== 16'h3000 ||
            got_epc_frame[111:16]  !== 96'h3034_257B_F400_1234_5678_9ABC ||
            got_epc_frame[15:0]    !== 16'h4AF0 ||
            uo_out[5]              !== 1'b0) begin
            $display("FAIL 128-BIT FM0 EPC DECODE"); fails = fails + 1;
        end

        // 5. Reader sends real 4-bit PIE QueryRep(S2) -> implicit confirmation flips S2 flag A->B (uo_out[5]=1)!
        send_preamble(0);
        send_pie_bits({36'd0, 2'b00, 2'b10}, 4);
        wait_ticks(15);
        $display("  [AIR TX] Sent 4-bit PIE QueryRep(S2) -> uo_out[5] (Flag S2)=%0b, state=%0d (READY)", uo_out[5], uo_out[4:2]);
        if (uo_out[5] !== 1'b1 || uo_out[4:2] !== 3'd0) begin $display("FAIL IMPLICIT A->B"); fails = fails + 1; end

        if (fails == 0) $display("PASS: FULL 1-WIRE PIE-IN / FM0-OUT TINY TAPEOUT LOOPBACK VERIFIED!");
        else            $display("FAIL: %0d errors", fails);
        $finish;
    end
endmodule
