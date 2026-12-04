import { connect } from "node:net";
const socket = connect(Number(process.env.CONNECT_PORT ?? 44405), "127.0.0.1");
let bytes = Buffer.alloc(0);
const deadline = setTimeout(() => {
  socket.destroy();
  process.exitCode = 1;
}, 2000);
const finish = (code) => {
  clearTimeout(deadline);
  socket.destroy();
  process.exitCode = code;
};
socket.on("error", () => finish(1));
socket.on("data", (chunk) => {
  bytes = Buffer.concat([bytes, chunk]);
  if (bytes.length >= 4) finish(bytes.subarray(0, 4).equals(Buffer.from([0xc1, 4, 0, 1])) ? 0 : 1);
});
socket.on("close", () => {
  clearTimeout(deadline);
  if (bytes.length < 4) process.exitCode = 1;
});
