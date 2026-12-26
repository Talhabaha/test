import { SERVER_PORT } from "../shared/constants.ts";
import { createServer } from "./app.ts";

const port = Number(process.env.PORT ?? SERVER_PORT);
if (!Number.isInteger(port) || port < 0 || port > 65535) {
  throw new Error(`Invalid PORT: ${process.env.PORT}`);
}
await createServer().listen(port);
console.log(`Arena server listening on http://localhost:${port}`);
