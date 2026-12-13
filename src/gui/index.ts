import path from "node:path";
import { loadConfig } from "../config";
import { createGuiServer } from "./server";

const args = process.argv.slice(2);
if (args.length > 0 && (args.length !== 2 || args[0] !== "--port" || !/^\d+$/u.test(args[1]))) {
  console.error("Usage: npm run gui -- [--port <port>]");
  process.exit(1);
}
const port = args.length ? Number(args[1]) : 4317;
if (!Number.isSafeInteger(port) || port < 1 || port > 65535) {
  console.error("Port must be between 1 and 65535");
  process.exit(1);
}
const server = createGuiServer(loadConfig(), path.resolve(__dirname, "../.."));
server.on("error", (error) => {
  console.error(`GUI server failed: ${error.message}`);
  process.exitCode = 1;
});
server.listen(port, "127.0.0.1", () => {
  console.log(`Ancestor Archive GUI: http://127.0.0.1:${port}/`);
  console.log("The interface is available on this computer only. Press Ctrl+C to stop.");
});
