// rtl/gen2_tag.v
// Synthesizable ISO/IEC 18000-63 (RAIN / EPCglobal Gen2v2) Passive UHF RFID Tag FSM
// Implements:
//  - All 7 Gen2 states: Ready, Arbitrate, Reply, Acknowledged, Open, Secured, Killed
//  - 4-session inventoried flags (S0..S3) with analog TRAM persistence hooks + SL flag
//  - 16-bit Galois LFSR PRNG (RN16 & Slotted ALOHA slot counter) + Gen2 CRC-16-CCITT
//  - Full inventory & access commands: Query, QueryRep, QueryAdjust, ACK, NAK, Req_RN,
//    Select (EPC prefix mask), Read, Write (checks HV charge-pump pwr_write_ok + Lock),
//    Lock, Kill, and T2 timeout.

`timescale 1ns/1ps

module gen2_tag (
    input  wire        clk,
    input  wire        rst_n,            // Active-low Power-On Reset from analog POR
    input  wire [15:0] lfsr_seed,        // Per-tag unique seed (factory TID entropy)
    input  wire [95:0] epc_init,         // Initial 96-bit EPC from single-poly NVM
    input  wire [15:0] pc_in,            // 16-bit Protocol Control word (e.g. 16'h3000)
    input  wire [31:0] tid_serial,       // Factory-locked 32-bit TID serial word
    input  wire [31:0] user_init,        // Initial 32-bit User NVM bank
    input  wire [31:0] kill_pwd,         // 32-bit Kill password from Reserved NVM

    // Analog mixed-signal hooks
    input  wire        pwr_write_ok,     // 1 when RF power >= write sensitivity (HV pump OK)
    input  wire        tram_s1_init,     // S1 cap above threshold at POR
    input  wire        tram_s2_init,     // S2 cap above threshold at POR
    input  wire        tram_s3_init,     // S3 cap above threshold at POR
    input  wire        tram_s1_expired,  // S1 leaky cap decayed below threshold while powered

    // Decoded reader command interface (from PIE demodulator)
    input  wire        cmd_valid,
    input  wire [3:0]  cmd_type,
    input  wire [1:0]  cmd_session,      // 0=S0, 1=S1, 2=S2, 3=S3
    input  wire        cmd_target,       // 0=A, 1=B (or Select SL assertion value)
    input  wire [3:0]  cmd_q,            // Q parameter (0..15 -> 2^Q slots)
    input  wire [1:0]  cmd_updn,         // QueryAdjust: 0=same, 1=Q+1, 2=Q-1 | Select/Mem bank
    input  wire [15:0] cmd_rn16,         // Echoed RN16 / handle (or Select mask)
    input  wire [31:0] cmd_data,         // Kill password, Write word [15:0] + word_ptr [17:16], or Select match

    // Tag state, memory & backscatter response outputs
    output reg  [2:0]  state,
    output reg  [3:0]  sess_flags,       // Bit i = session Si flag (0=A, 1=B) -> drives TRAM WE
    output reg         sl_flag,          // Selected (SL) flag set by Select command
    output reg  [1:0]  lock_bits,        // bit0=EPC locked, bit1=User locked
    output reg  [14:0] slot_cnt,         // 15-bit Slotted ALOHA countdown counter
    output reg  [3:0]  cur_q,
    output reg  [1:0]  cur_session,
    output reg  [15:0] rn16_reg,
    output reg  [15:0] handle_reg,
    output reg  [95:0] epc_mem,          // Live rewritable 96-bit EPC NVM
    output reg  [31:0] user_mem,         // Live rewritable 32-bit User NVM
    output reg         resp_valid,
    output reg  [2:0]  resp_type,        // 0=NONE,1=RN16,2=EPC,3=HANDLE,4=DATA,5=WRITE_OK,6=ERR_LOCK,7=ERR_PWR
    output reg  [15:0] resp_data,        // RN16, Handle, Read 16-bit word, or Gen2 error code
    output wire [15:0] epc_crc16
);

    // Gen2 States
    localparam [2:0] ST_READY        = 3'd0;
    localparam [2:0] ST_ARBITRATE    = 3'd1;
    localparam [2:0] ST_REPLY        = 3'd2;
    localparam [2:0] ST_ACKNOWLEDGED = 3'd3;
    localparam [2:0] ST_OPEN         = 3'd4;
    localparam [2:0] ST_SECURED      = 3'd5;
    localparam [2:0] ST_KILLED       = 3'd6;

    // Command Opcodes
    localparam [3:0] CMD_NONE        = 4'd0;
    localparam [3:0] CMD_QUERY       = 4'd1;
    localparam [3:0] CMD_QUERY_REP   = 4'd2;
    localparam [3:0] CMD_QUERY_ADJ   = 4'd3;
    localparam [3:0] CMD_ACK         = 4'd4;
    localparam [3:0] CMD_NAK         = 4'd5;
    localparam [3:0] CMD_REQ_RN      = 4'd6;
    localparam [3:0] CMD_KILL        = 4'd8;
    localparam [3:0] CMD_TIMEOUT_T2  = 4'd9;
    localparam [3:0] CMD_SELECT      = 4'd10;
    localparam [3:0] CMD_READ        = 4'd11;
    localparam [3:0] CMD_WRITE       = 4'd12;
    localparam [3:0] CMD_LOCK        = 4'd13;

    // Response Types
    localparam [2:0] RESP_NONE       = 3'd0;
    localparam [2:0] RESP_RN16       = 3'd1;
    localparam [2:0] RESP_EPC        = 3'd2;
    localparam [2:0] RESP_HANDLE     = 3'd3;
    localparam [2:0] RESP_DATA       = 3'd4;
    localparam [2:0] RESP_WRITE_OK   = 3'd5;
    localparam [2:0] RESP_ERR_LOCK   = 3'd6; // Gen2 0x04 Memory Locked
    localparam [2:0] RESP_ERR_PWR    = 3'd7; // Gen2 0x0B Insufficient Power (HV pump)

    // 16-bit Galois LFSR PRNG (poly 0xB400)
    reg [15:0] lfsr;
    function [15:0] lfsr_next;
        input [15:0] s;
        begin
            lfsr_next = s[0] ? ((s >> 1) ^ 16'hB400) : (s >> 1);
        end
    endfunction

    // Combinational Gen2 CRC-16-CCITT over {pc_in[15:0], epc_mem[95:0]} (112 bits)
    function [15:0] calc_gen2_crc16;
        input [111:0] data_in;
        integer i;
        reg [15:0] crc;
        reg fb;
        begin
            crc = 16'hFFFF;
            for (i = 111; i >= 0; i = i - 1) begin
                fb  = data_in[i] ^ crc[15];
                crc = {crc[14:0], 1'b0};
                if (fb) crc = crc ^ 16'h1021;
            end
            calc_gen2_crc16 = ~crc;
        end
    endfunction

    assign epc_crc16 = calc_gen2_crc16({pc_in, epc_mem});

    // Mask 15-bit slot from random value given Q (0..15)
    function [14:0] mask_slot;
        input [15:0] r;
        input [3:0]  q;
        reg [15:0] mask;
        begin
            if (q == 4'd0)       mask = 16'h0000;
            else if (q >= 4'd15) mask = 16'h7FFF;
            else                 mask = (16'h0001 << q) - 16'h0001;
            mask_slot = r[14:0] & mask[14:0];
        end
    endfunction

    reg [15:0] r1, r2;
    reg [14:0] new_slot;
    reg [3:0]  next_q;
    reg [3:0]  eff_flags;
    reg        sel_match;
    reg [15:0] epc_lo_reg;
    reg [15:0] user_lo_reg;
    reg        por_loaded;

    always @(*) begin
        epc_mem  = {epc_init[95:16], epc_lo_reg};
        user_mem = {user_init[31:16], user_lo_reg};
    end

    always @(posedge clk or negedge rst_n) begin
        if (!rst_n) begin
            state       <= ST_READY;
            sess_flags  <= 4'b0000;
            sl_flag     <= 1'b0;
            lock_bits   <= 2'b00;
            slot_cnt    <= 15'd0;
            cur_q       <= 4'd0;
            cur_session <= 2'd0;
            rn16_reg    <= 16'h0000;
            handle_reg  <= 16'h0000;
            epc_lo_reg  <= 16'h9ABC;
            user_lo_reg <= 16'hA5A5;
            lfsr        <= 16'hBEEF;
            por_loaded  <= 1'b0;
            resp_valid  <= 1'b0;
            resp_type   <= RESP_NONE;
            resp_data   <= 16'h0000;
        end else begin
            resp_valid <= 1'b0;
            resp_type  <= RESP_NONE;

            // Load dynamic POR inputs (TRAM caps, seed, initial NVM low words) cleanly on first clock
            if (!por_loaded) begin
                por_loaded  <= 1'b1;
                sess_flags  <= {tram_s3_init, tram_s2_init, tram_s1_init, 1'b0};
                epc_lo_reg  <= epc_init[15:0];
                user_lo_reg <= user_init[15:0];
                lfsr        <= (lfsr_seed == 16'h0000) ? 16'hACE1 : lfsr_seed;
            end

            r1 = lfsr_next(por_loaded ? lfsr : ((lfsr_seed == 16'h0000) ? 16'hACE1 : lfsr_seed));
            r2 = lfsr_next(r1);
            lfsr <= r1;

            if (state == ST_KILLED) begin
                state <= ST_KILLED;
            end else if (cmd_valid) begin
                case (cmd_type)
                    // ---------------------------------------------------------
                    // QUERY
                    // ---------------------------------------------------------
                    CMD_QUERY: begin
                        eff_flags = por_loaded ? sess_flags : {tram_s3_init, tram_s2_init, tram_s1_init, 1'b0};
                        if (tram_s1_expired) eff_flags[1] = 1'b0;
                        if ((state == ST_ACKNOWLEDGED || state == ST_OPEN || state == ST_SECURED) &&
                            (cmd_session == cur_session)) begin
                            eff_flags[cur_session] = ~eff_flags[cur_session];
                        end
                        sess_flags  <= eff_flags;
                        cur_session <= cmd_session;
                        cur_q       <= cmd_q;

                        // cmd_updn[0]==1 means filter by SL==1 as well (Gen2 Sel=11)
                        if ((eff_flags[cmd_session] == cmd_target) && (!cmd_updn[0] || sl_flag)) begin
                            new_slot = mask_slot(r1, cmd_q);
                            slot_cnt <= new_slot;
                            if (new_slot == 15'd0) begin
                                state      <= ST_REPLY;
                                rn16_reg   <= r2;
                                resp_valid <= 1'b1;
                                resp_type  <= RESP_RN16;
                                resp_data  <= r2;
                                lfsr       <= r2;
                            end else begin
                                state <= ST_ARBITRATE;
                            end
                        end else begin
                            state <= ST_READY;
                        end
                    end

                    // ---------------------------------------------------------
                    // QUERY_REP (implicit A->B confirmation when in Acknowledged)
                    // ---------------------------------------------------------
                    CMD_QUERY_REP: begin
                        if (cmd_session == cur_session) begin
                            case (state)
                                ST_ARBITRATE: begin
                                    if (slot_cnt == 15'd0) begin
                                        slot_cnt <= 15'h7FFF;
                                    end else begin
                                        new_slot = slot_cnt - 15'd1;
                                        slot_cnt <= new_slot;
                                        if (new_slot == 15'd0) begin
                                            state      <= ST_REPLY;
                                            rn16_reg   <= r1;
                                            resp_valid <= 1'b1;
                                            resp_type  <= RESP_RN16;
                                            resp_data  <= r1;
                                        end
                                    end
                                end
                                ST_REPLY: state <= ST_ARBITRATE;
                                ST_ACKNOWLEDGED, ST_OPEN, ST_SECURED: begin
                                    sess_flags[cur_session] <= tram_s1_expired && (cur_session == 2'd1)
                                                               ? 1'b0 : ~sess_flags[cur_session];
                                    state <= ST_READY;
                                end
                                default: ;
                            endcase
                        end
                    end

                    // ---------------------------------------------------------
                    // QUERY_ADJUST
                    // ---------------------------------------------------------
                    CMD_QUERY_ADJ: begin
                        if (cmd_session == cur_session) begin
                            case (state)
                                ST_ARBITRATE, ST_REPLY: begin
                                    if (cmd_updn == 2'd1 && cur_q < 4'd15)      next_q = cur_q + 4'd1;
                                    else if (cmd_updn == 2'd2 && cur_q > 4'd0)  next_q = cur_q - 4'd1;
                                    else                                        next_q = cur_q;
                                    cur_q    <= next_q;
                                    new_slot  = mask_slot(r1, next_q);
                                    slot_cnt <= new_slot;
                                    if (new_slot == 15'd0) begin
                                        state      <= ST_REPLY;
                                        rn16_reg   <= r2;
                                        resp_valid <= 1'b1;
                                        resp_type  <= RESP_RN16;
                                        resp_data  <= r2;
                                        lfsr       <= r2;
                                    end else begin
                                        state <= ST_ARBITRATE;
                                    end
                                end
                                ST_ACKNOWLEDGED, ST_OPEN, ST_SECURED: begin
                                    sess_flags[cur_session] <= tram_s1_expired && (cur_session == 2'd1)
                                                               ? 1'b0 : ~sess_flags[cur_session];
                                    state <= ST_READY;
                                end
                                default: ;
                            endcase
                        end
                    end

                    // ---------------------------------------------------------
                    // ACK(RN16)
                    // ---------------------------------------------------------
                    CMD_ACK: begin
                        if (state == ST_REPLY || state == ST_ACKNOWLEDGED) begin
                            if (cmd_rn16 == rn16_reg) begin
                                state      <= ST_ACKNOWLEDGED;
                                resp_valid <= 1'b1;
                                resp_type  <= RESP_EPC;
                                resp_data  <= rn16_reg;
                            end else begin
                                state <= ST_ARBITRATE;
                            end
                        end else if (state == ST_OPEN || state == ST_SECURED) begin
                            if (cmd_rn16 == handle_reg) begin
                                resp_valid <= 1'b1;
                                resp_type  <= RESP_EPC;
                                resp_data  <= handle_reg;
                            end else begin
                                state <= ST_ARBITRATE;
                            end
                        end
                    end

                    // ---------------------------------------------------------
                    // NAK / T2 TIMEOUT
                    // ---------------------------------------------------------
                    CMD_NAK, CMD_TIMEOUT_T2: begin
                        if (state == ST_REPLY || state == ST_ACKNOWLEDGED ||
                            state == ST_OPEN  || state == ST_SECURED) begin
                            state <= ST_ARBITRATE;
                        end
                    end

                    // ---------------------------------------------------------
                    // REQ_RN -> Open state with new handle
                    // ---------------------------------------------------------
                    CMD_REQ_RN: begin
                        if (state == ST_ACKNOWLEDGED && cmd_rn16 == rn16_reg) begin
                            handle_reg <= r1;
                            state      <= ST_OPEN;
                            resp_valid <= 1'b1;
                            resp_type  <= RESP_HANDLE;
                            resp_data  <= r1;
                        end
                    end

                    // ---------------------------------------------------------
                    // SELECT: mask-compare top 16 bits of EPC ((epc[95:80] & mask) == pattern)
                    // Sets SL=1 on match, SL=0 on mismatch; returns tag to Ready.
                    // ---------------------------------------------------------
                    CMD_SELECT: begin
                        sel_match = ((epc_mem[95:80] & cmd_rn16) == (cmd_data[15:0] & cmd_rn16));
                        sl_flag <= sel_match;
                        state   <= ST_READY;
                    end

                    // ---------------------------------------------------------
                    // READ: bank = cmd_updn (0=Res, 1=EPC[15:0], 2=TID[15:0], 3=User[15:0])
                    // ---------------------------------------------------------
                    CMD_READ: begin
                        if ((state == ST_OPEN || state == ST_SECURED) && (cmd_rn16 == handle_reg)) begin
                            resp_valid <= 1'b1;
                            resp_type  <= RESP_DATA;
                            case (cmd_updn)
                                2'd0: resp_data <= kill_pwd[15:0];
                                2'd1: resp_data <= epc_mem[15:0];
                                2'd2: resp_data <= tid_serial[15:0];
                                2'd3: resp_data <= user_mem[15:0];
                            endcase
                        end
                    end

                    // ---------------------------------------------------------
                    // WRITE: bank = cmd_updn (1=EPC low 16b, 3=User low 16b)
                    // Requires HV charge pump power (pwr_write_ok=1) AND bank unlocked!
                    // ---------------------------------------------------------
                    CMD_WRITE: begin
                        if ((state == ST_OPEN || state == ST_SECURED) && (cmd_rn16 == handle_reg)) begin
                            resp_valid <= 1'b1;
                            if (!pwr_write_ok) begin
                                resp_type <= RESP_ERR_PWR;
                                resp_data <= 16'h000B; // Gen2 Insufficient Power
                            end else if ((cmd_updn == 2'd1 && lock_bits[0]) ||
                                         (cmd_updn == 2'd3 && lock_bits[1]) ||
                                         (cmd_updn == 2'd2)) begin
                                resp_type <= RESP_ERR_LOCK;
                                resp_data <= 16'h0004; // Gen2 Memory Locked (TID is always ROM)
                            end else begin
                                if (cmd_updn == 2'd1)      epc_lo_reg  <= cmd_data[15:0];
                                else if (cmd_updn == 2'd3) user_lo_reg <= cmd_data[15:0];
                                resp_type <= RESP_WRITE_OK;
                                resp_data <= handle_reg;
                            end
                        end
                    end

                    // ---------------------------------------------------------
                    // LOCK: locks EPC (cmd_updn=1) or User (cmd_updn=3) bank
                    // ---------------------------------------------------------
                    CMD_LOCK: begin
                        if ((state == ST_OPEN || state == ST_SECURED) && (cmd_rn16 == handle_reg)) begin
                            resp_valid <= 1'b1;
                            if (!pwr_write_ok) begin
                                resp_type <= RESP_ERR_PWR;
                                resp_data <= 16'h000B;
                            end else begin
                                if (cmd_updn == 2'd1)      lock_bits[0] <= 1'b1;
                                else if (cmd_updn == 2'd3) lock_bits[1] <= 1'b1;
                                resp_type <= RESP_WRITE_OK;
                                resp_data <= handle_reg;
                            end
                        end
                    end

                    // ---------------------------------------------------------
                    // KILL
                    // ---------------------------------------------------------
                    CMD_KILL: begin
                        if ((state == ST_OPEN || state == ST_SECURED) &&
                            (cmd_rn16 == handle_reg) && (cmd_data == kill_pwd) && (kill_pwd != 32'd0)) begin
                            if (pwr_write_ok) begin
                                state <= ST_KILLED;
                            end else begin
                                resp_valid <= 1'b1;
                                resp_type  <= RESP_ERR_PWR;
                                resp_data  <= 16'h000B;
                            end
                        end
                    end

                    default: ;
                endcase
            end
        end
    end

endmodule
