// Test mutant: y_o is updated on every active cycle, even when valid_i is low.
module addpipe16 (
    input  wire        clk,
    input  wire        rst_n,
    input  wire        valid_i,
    input  wire [15:0] a_i,
    input  wire [15:0] b_i,
    output reg         valid_o,
    output reg  [15:0] y_o
);
    always @(posedge clk) begin
        if (!rst_n) begin
            valid_o <= 1'b0;
            y_o <= 16'd0;
        end else begin
            valid_o <= valid_i;
            y_o <= a_i + b_i;
        end
    end
endmodule
