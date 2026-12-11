// rtl/backscatter_tx.v
// Synthesizable ISO/IEC 18000-63 (Gen2) FM0 Backscatter Modulator
// Waits turnaround time T1, locks bit rate to TRcal (BLF = DR / TRcal), emits the
// mandatory 6-symbol Gen2 FM0 preamble (1, 0, 1, 0, v, 1 with phase violation 'v'),
// serializes RN16 (16b), Handle (16b), or PC+EPC+CRC16 (128b), plus dummy '1'.

`timescale 1ns/1ps

module backscatter_tx (
    input  wire        clk,
    input  wire        rst_n,
    input  wire [11:0] trcal_ticks,     // Measured TRcal from pie_rx (sets BLF!)
    input  wire        dr_sel,          // 0 => DR=8 (half-bit = TRcal/16), 1 => DR=64/3

    input  wire        resp_valid,
    input  wire [2:0]  resp_type,       // 1=RN16, 2=PC+EPC+CRC16, 3=HANDLE, 4=DATA
    input  wire [15:0] resp_data,
    input  wire [15:0] pc_word,
    input  wire [95:0] epc_mem,
    input  wire [15:0] epc_crc16,

    output reg         tx_active,
    output reg         mod_out          // 1-bit drive to backscatter FET gate
);

    localparam [1:0] TX_IDLE     = 2'd0;
    localparam [1:0] TX_WAIT_T1  = 2'd1;
    localparam [1:0] TX_PREAMBLE = 2'd2;
    localparam [1:0] TX_PAYLOAD  = 2'd3;

    reg [1:0]   tstate;
    reg [11:0]  half_bit_ticks;
    reg [11:0]  timer;
    reg         half_phase;             // 0 = first half of symbol, 1 = second half
    reg [2:0]   pre_idx;                // 0..5 for Gen2 FM0 preamble {1,0,1,0,v,1}
    reg [128:0] payload_sr;             // Up to 128b + 1 dummy trailing '1'
    reg [7:0]   bits_rem;

    // Compute half-bit period from TRcal: for DR=8, T_bit = TRcal/8 -> T_half = TRcal/16
    wire [11:0] calc_half = (trcal_ticks >> 4) < 12'd2 ? 12'd2 : (trcal_ticks >> 4);
    wire [11:0] t1_delay  = (calc_half << 3); // ~4 bit periods T1 turnaround

    // Gen2 FM0 Preamble symbol rules (idx 0..5):
    //   0: '1' (flip at start, hold at mid)
    //   1: '0' (flip at start, flip at mid)
    //   2: '1' (flip at start, hold at mid)
    //   3: '0' (flip at start, flip at mid)
    //   4: 'v' (NO flip at start = FM0 VIOLATION!, flip at mid)
    //   5: '1' (flip at start, hold at mid)
    wire pre_flip_start = (pre_idx != 3'd4);
    wire pre_flip_mid   = (pre_idx == 3'd1 || pre_idx == 3'd3 || pre_idx == 3'd4);

    always @(posedge clk or negedge rst_n) begin
        if (!rst_n) begin
            tstate         <= TX_IDLE;
            half_bit_ticks <= 12'd10;
            timer          <= 12'd0;
            half_phase     <= 1'b0;
            pre_idx        <= 3'd0;
            payload_sr     <= 129'd0;
            bits_rem       <= 8'd0;
            tx_active      <= 1'b0;
            mod_out        <= 1'b0;
        end else begin
            if (resp_valid && (resp_type >= 3'd1 && resp_type <= 3'd4)) begin
                half_bit_ticks <= calc_half;
                timer          <= t1_delay;
                tstate         <= TX_WAIT_T1;
                tx_active      <= 1'b0;
                mod_out        <= 1'b0;
                if (resp_type == 3'd2) begin
                    // 128 bits {PC, EPC, CRC16} + trailing dummy '1' (129 bits total)
                    payload_sr <= {pc_word, epc_mem, epc_crc16, 1'b1};
                    bits_rem   <= 8'd129;
                end else begin
                    // 16 bits {RN16/Handle/Data} + trailing dummy '1' (17 bits total)
                    payload_sr <= {resp_data, 1'b1, 112'd0};
                    bits_rem   <= 8'd17;
                end
            end else begin
                case (tstate)
                    TX_IDLE: begin
                        tx_active <= 1'b0;
                        mod_out   <= 1'b0;
                    end

                    TX_WAIT_T1: begin
                        if (timer == 12'd0) begin
                            tstate     <= TX_PREAMBLE;
                            tx_active  <= 1'b1;
                            pre_idx    <= 3'd0;
                            half_phase <= 1'b0;
                            mod_out    <= 1'b1; // Start preamble symbol 0 ('1') high
                            timer      <= half_bit_ticks - 12'd1;
                        end else begin
                            timer <= timer - 12'd1;
                        end
                    end

                    TX_PREAMBLE: begin
                        if (timer == 12'd0) begin
                            timer <= half_bit_ticks - 12'd1;
                            if (!half_phase) begin
                                // Mid-symbol transition
                                half_phase <= 1'b1;
                                if (pre_flip_mid) mod_out <= ~mod_out;
                            end else begin
                                // End of preamble symbol -> advance
                                half_phase <= 1'b0;
                                if (pre_idx == 3'd5) begin
                                    tstate  <= TX_PAYLOAD;
                                    mod_out <= ~mod_out; // Boundary flip into payload bit 0
                                end else begin
                                    pre_idx <= pre_idx + 3'd1;
                                    // Next symbol's start flip (pre_idx+1 == 4 is 'v' -> NO flip!)
                                    if (pre_idx != 3'd3) mod_out <= ~mod_out;
                                end
                            end
                        end else begin
                            timer <= timer - 12'd1;
                        end
                    end

                    TX_PAYLOAD: begin
                        if (timer == 12'd0) begin
                            timer <= half_bit_ticks - 12'd1;
                            if (!half_phase) begin
                                // Mid-bit: FM0 '0' flips, FM0 '1' holds steady
                                half_phase <= 1'b1;
                                if (payload_sr[128] == 1'b0) mod_out <= ~mod_out;
                            end else begin
                                half_phase <= 1'b0;
                                if (bits_rem == 8'd1) begin
                                    tstate    <= TX_IDLE;
                                    tx_active <= 1'b0;
                                    mod_out   <= 1'b0;
                                end else begin
                                    bits_rem   <= bits_rem - 8'd1;
                                    payload_sr <= {payload_sr[127:0], 1'b0};
                                    mod_out    <= ~mod_out; // Mandatory FM0 bit-boundary flip
                                end
                            end
                        end else begin
                            timer <= timer - 12'd1;
                        end
                    end
                endcase
            end
        end
    end

endmodule
