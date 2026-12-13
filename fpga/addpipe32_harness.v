// Common launch registers give both candidates the same reg-to-reg timing path.
module addpipe32_harness (
    input  wire       clk,
    input  wire       rst_n_i,
    input  wire       valid_i,
    input  wire [31:0] a_i,
    input  wire [31:0] b_i,
    output wire       valid_o,
    output wire [31:0] y_o
);
    reg [31:0] a_q, b_q;
    reg rst_n_q, valid_q;

    always @(posedge clk) begin
        a_q <= a_i;
        b_q <= b_i;
        valid_q <= valid_i;
        rst_n_q <= rst_n_i;
    end

    addpipe32 dut (
        .clk(clk), .rst_n(rst_n_q), .valid_i(valid_q),
        .a_i(a_q), .b_i(b_q), .valid_o(valid_o), .y_o(y_o)
    );
endmodule
