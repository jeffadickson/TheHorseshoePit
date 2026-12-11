// rtl/pie_rx.v
// Synthesizable ISO/IEC 18000-63 (Gen2) 1-Wire PIE Downlink Receiver
// Takes a single 1-bit envelope-slicer wire (demod_in), auto-calibrates RTcal & TRcal
// on every frame (crystal-less), checks Gen2 CRC-5 on Query, and emits parallel commands
// to gen2_tag.v. Designed for ~2 MHz local tag clock (0.5 us / tick).

`timescale 1ns/1ps

module pie_rx (
    input  wire        clk,
    input  wire        rst_n,
    input  wire        demod_in,        // 1 = CW high, 0 = carrier notch (PW)

    output reg         cmd_valid,
    output reg  [3:0]  cmd_type,
    output reg  [1:0]  cmd_session,
    output reg         cmd_target,
    output reg  [3:0]  cmd_q,
    output reg  [1:0]  cmd_updn,
    output reg  [15:0] cmd_rn16,
    output reg  [31:0] cmd_data,
    output reg  [11:0] trcal_ticks,     // Measured TRcal duration for backscatter_tx BLF divider
    output reg         dr_sel           // Divide ratio from Query (0 => DR=8, 1 => DR=64/3)
);

    // Command opcodes matching gen2_tag.v
    localparam [3:0] CMD_QUERY     = 4'd1;
    localparam [3:0] CMD_QUERY_REP = 4'd2;
    localparam [3:0] CMD_QUERY_ADJ = 4'd3;
    localparam [3:0] CMD_ACK       = 4'd4;
    localparam [3:0] CMD_NAK       = 4'd5;
    localparam [3:0] CMD_REQ_RN    = 4'd6;

    // 2-FF input synchronizer + edge detector
    reg [2:0] sync_d;
    always @(posedge clk or negedge rst_n) begin
        if (!rst_n) sync_d <= 3'b111;
        else        sync_d <= {sync_d[1:0], demod_in};
    end
    wire din      = sync_d[1];
    wire fall_edg = (sync_d[2] == 1'b1) && (sync_d[1] == 1'b0);
    wire rise_edg = (sync_d[2] == 1'b0) && (sync_d[1] == 1'b1);

    // Receiver states
    localparam [2:0] RX_IDLE   = 3'd0;
    localparam [2:0] RX_DELIM  = 3'd1;
    localparam [2:0] RX_DATA0  = 3'd2;
    localparam [2:0] RX_RTCAL  = 3'd3;
    localparam [2:0] RX_TRCAL_OR_BIT0 = 3'd4;
    localparam [2:0] RX_BITS   = 3'd5;

    reg [2:0]  rstate;
    reg [11:0] pw_cnt;         // Pulse/symbol duration counter (ticks between falling edges)
    reg [11:0] rtcal_ticks;
    reg [11:0] pivot_ticks;    // RTcal / 2 (data-0 vs data-1 threshold)
    reg [39:0] shift_reg;
    reg [5:0]  bit_cnt;
    reg [5:0]  expected_bits;

    // Gen2 CRC-5 over 17-bit Query payload (poly x^5 + x^3 + 1 = 5'h09, preset 5'b01001)
    function [4:0] calc_crc5;
        input [16:0] bits;
        integer i;
        reg [4:0] crc;
        reg fb;
        begin
            crc = 5'b01001;
            for (i = 16; i >= 0; i = i - 1) begin
                fb  = bits[i] ^ crc[4];
                crc = {crc[3:0], 1'b0};
                if (fb) crc = crc ^ 5'b01001;
            end
            calc_crc5 = crc;
        end
    endfunction

    reg [39:0] next_sr;
    reg [5:0]  next_cnt;
    reg        rx_bit;
    reg [5:0]  exp_now;

    // Determine expected command length as soon as prefix bits arrive
    function [5:0] cmd_len_from_prefix;
        input [39:0] sr;
        input [5:0]  cnt;
        begin
            cmd_len_from_prefix = 6'd63;
            if (cnt >= 6'd2) begin
                // First 2 bits sit at sr[cnt-1 : cnt-2]
                case (sr[cnt-1 -: 2])
                    2'b00: cmd_len_from_prefix = 6'd4;   // QueryRep (2+2)
                    2'b01: cmd_len_from_prefix = 6'd18;  // ACK (2+16)
                    2'b10: begin
                        if (cnt >= 6'd4) begin
                            case (sr[cnt-1 -: 4])
                                4'b1000: cmd_len_from_prefix = 6'd22; // Query (4+13+5 CRC5)
                                4'b1001: cmd_len_from_prefix = 6'd9;  // QueryAdjust (4+2+3)
                                default: cmd_len_from_prefix = 6'd63;
                            endcase
                        end
                    end
                    2'b11: begin
                        if (cnt >= 6'd8) begin
                            case (sr[cnt-1 -: 8])
                                8'b11000000: cmd_len_from_prefix = 6'd8;  // NAK
                                8'b11000001: cmd_len_from_prefix = 6'd40; // Req_RN (8+16+16)
                                default:     cmd_len_from_prefix = 6'd63;
                            endcase
                        end
                    end
                endcase
            end
        end
    endfunction

    always @(posedge clk or negedge rst_n) begin
        if (!rst_n) begin
            rstate        <= RX_IDLE;
            pw_cnt        <= 12'd0;
            rtcal_ticks   <= 12'd60;
            pivot_ticks   <= 12'd30;
            trcal_ticks   <= 12'd160;
            dr_sel        <= 1'b0;
            shift_reg     <= 40'd0;
            bit_cnt       <= 6'd0;
            expected_bits <= 6'd63;
            cmd_valid     <= 1'b0;
            cmd_type      <= 4'd0;
            cmd_session   <= 2'd0;
            cmd_target    <= 1'b0;
            cmd_q         <= 4'd0;
            cmd_updn      <= 2'd0;
            cmd_rn16      <= 16'd0;
            cmd_data      <= 32'd0;
        end else begin
            cmd_valid <= 1'b0;

            case (rstate)
                RX_IDLE: begin
                    pw_cnt <= 12'd0;
                    if (fall_edg) begin
                        rstate <= RX_DELIM;
                        pw_cnt <= 12'd1;
                    end
                end

                // Measure Delimiter low width (at 2 MHz, 12.5 us = 25 ticks; accept 14..45 ticks)
                RX_DELIM: begin
                    if (rise_edg) begin
                        if (pw_cnt >= 12'd14 && pw_cnt <= 12'd45) begin
                            rstate <= RX_DATA0;
                            pw_cnt <= 12'd1;
                        end else begin
                            rstate <= RX_IDLE;
                        end
                    end else if (pw_cnt > 12'd60) begin
                        rstate <= RX_IDLE;
                    end else begin
                        pw_cnt <= pw_cnt + 12'd1;
                    end
                end

                // Preamble data-0 (Tari): ends at next falling edge
                RX_DATA0: begin
                    if (fall_edg) begin
                        rstate <= RX_RTCAL;
                        pw_cnt <= 12'd1;
                    end else if (pw_cnt > 12'd400) begin
                        rstate <= RX_IDLE;
                    end else begin
                        pw_cnt <= pw_cnt + 12'd1;
                    end
                end

                // Preamble RTcal: sets pivot = RTcal / 2
                RX_RTCAL: begin
                    if (fall_edg) begin
                        rtcal_ticks   <= pw_cnt;
                        pivot_ticks   <= pw_cnt >> 1;
                        rstate        <= RX_TRCAL_OR_BIT0;
                        pw_cnt        <= 12'd1;
                        bit_cnt       <= 6'd0;
                        shift_reg     <= 40'd0;
                        expected_bits <= 6'd63;
                    end else if (pw_cnt > 12'd600) begin
                        rstate <= RX_IDLE;
                    end else begin
                        pw_cnt <= pw_cnt + 12'd1;
                    end
                end

                // Gen2 spec 6.3.1.2.8: if pulse > RTcal, it's TRcal (Query preamble);
                // otherwise it's already bit 0 of a Frame-Sync command (ACK/QueryRep/etc.)!
                RX_TRCAL_OR_BIT0: begin
                    if (fall_edg) begin
                        if (pw_cnt > rtcal_ticks) begin
                            trcal_ticks <= pw_cnt;
                            rstate      <= RX_BITS;
                            pw_cnt      <= 12'd1;
                        end else begin
                            rx_bit    = (pw_cnt > pivot_ticks) ? 1'b1 : 1'b0;
                            shift_reg <= {39'd0, rx_bit};
                            bit_cnt   <= 6'd1;
                            rstate    <= RX_BITS;
                            pw_cnt    <= 12'd1;
                        end
                    end else if (pw_cnt > 12'd1200) begin
                        rstate <= RX_IDLE;
                    end else begin
                        pw_cnt <= pw_cnt + 12'd1;
                    end
                end

                // Collect serial PIE bits (each bit ends at a falling edge, or last bit ends by timeout > RTcal)
                RX_BITS: begin
                    if (fall_edg) begin
                        rx_bit   = (pw_cnt > pivot_ticks) ? 1'b1 : 1'b0;
                        next_sr  = {shift_reg[38:0], rx_bit};
                        next_cnt = bit_cnt + 6'd1;
                        exp_now  = cmd_len_from_prefix(next_sr, next_cnt);
                        shift_reg     <= next_sr;
                        bit_cnt       <= next_cnt;
                        expected_bits <= exp_now;
                        pw_cnt        <= 12'd1;

                        if (next_cnt == exp_now) begin
                            // Complete frame received on trailing notch!
                            rstate <= RX_IDLE;
                            if (exp_now == 6'd4) begin
                                // QueryRep: {2'b00, session[1:0]}
                                cmd_valid   <= 1'b1;
                                cmd_type    <= CMD_QUERY_REP;
                                cmd_session <= next_sr[1:0];
                            end else if (exp_now == 6'd18) begin
                                // ACK: {2'b01, RN16[15:0]}
                                cmd_valid <= 1'b1;
                                cmd_type  <= CMD_ACK;
                                cmd_rn16  <= next_sr[15:0];
                            end else if (exp_now == 6'd22) begin
                                // Query: {1000, DR, M[1:0], TRext, Sel[1:0], Sess[1:0], Target, Q[3:0], CRC5[4:0]}
                                if (calc_crc5(next_sr[21:5]) == next_sr[4:0]) begin
                                    cmd_valid   <= 1'b1;
                                    cmd_type    <= CMD_QUERY;
                                    dr_sel      <= next_sr[17];
                                    cmd_updn    <= {1'b0, (next_sr[13:12] == 2'b11)}; // SL filter
                                    cmd_session <= next_sr[11:10];
                                    cmd_target  <= next_sr[9];
                                    cmd_q       <= next_sr[8:5];
                                end
                            end else if (exp_now == 6'd9) begin
                                // QueryAdjust: {1001, Sess[1:0], UpDn[2:0]} (110=>+1, 011=>-1, 000=>0)
                                cmd_valid   <= 1'b1;
                                cmd_type    <= CMD_QUERY_ADJ;
                                cmd_session <= next_sr[4:3];
                                cmd_updn    <= (next_sr[2:0] == 3'b110) ? 2'd1 :
                                               (next_sr[2:0] == 3'b011) ? 2'd2 : 2'd0;
                            end else if (exp_now == 6'd8) begin
                                // NAK
                                cmd_valid <= 1'b1;
                                cmd_type  <= CMD_NAK;
                            end else if (exp_now == 6'd40) begin
                                // Req_RN: {8'hC1, RN16[15:0], CRC16[15:0]}
                                cmd_valid <= 1'b1;
                                cmd_type  <= CMD_REQ_RN;
                                cmd_rn16  <= next_sr[31:16];
                            end
                        end
                    end else if (pw_cnt > (rtcal_ticks + 12'd40)) begin
                        // Aborted / timed-out frame
                        rstate <= RX_IDLE;
                    end else begin
                        pw_cnt <= pw_cnt + 12'd1;
                    end
                end

                default: rstate <= RX_IDLE;
            endcase
        end
    end

endmodule
