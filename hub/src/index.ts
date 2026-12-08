import { homedir } from "node:os";
import { join } from "node:path";
import { Hub } from "./hub.ts";

const port = Number(process.env.AGENT_RADAR_PORT ?? 7777);
const statePath = process.env.AGENT_RADAR_STATE ?? join(homedir(), ".agent-radar", "state.json");

const hub = new Hub({ port, statePath });
hub.listen().then(
  (p) => console.log(`[agent-radar] hub on http://127.0.0.1:${p} (state: ${statePath})`),
  (err: NodeJS.ErrnoException) => {
    console.error(err.code === "EADDRINUSE" ? `[agent-radar] port ${port} is already in use` : err);
    process.exit(1);
  },
);

for (const sig of ["SIGINT", "SIGTERM"] as const) {
  process.on(sig, () => void hub.close().then(() => process.exit(0)));
}
