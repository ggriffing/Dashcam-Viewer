import { execFile } from "node:child_process";

export type PortHolder = {
  command: string;
  pid: number;
};

const AIRPLAY_COMMANDS = new Set(["ControlCenter", "AirPlayXPCHelper"]);
const DEV_SERVER_COMMANDS = new Set(["node", "tsx"]);

/** Parse `lsof -Fpc` output and return the first listening process. */
export function parseLsofProcessFields(output: string): PortHolder | null {
  let command = "";
  let pid: number | null = null;

  for (const line of output.split("\n")) {
    if (line.startsWith("p") && pid === null) {
      const parsed = Number.parseInt(line.slice(1), 10);
      if (Number.isFinite(parsed)) pid = parsed;
    } else if (line.startsWith("c") && !command) {
      command = line.slice(1).trim();
    }
  }

  if (!command || pid === null) return null;
  return { command, pid };
}

export function formatPortInUseMessage(options: {
  port: number;
  host: string;
  holder: PortHolder | null;
  platform?: NodeJS.Platform;
}): string {
  const { port, host, holder } = options;
  const platform = options.platform ?? process.platform;
  const nextPort = port + 1;
  const lines = [`Port ${port} is already in use (${host}:${port}).`, ""];

  if (holder && AIRPLAY_COMMANDS.has(holder.command)) {
    lines.push(
      `macOS AirPlay Receiver (${holder.command}, pid ${holder.pid}) is listening on this port.`,
      "Killing it will not help — macOS starts it again.",
      "Turn it off in System Settings → General → AirDrop & Handoff → AirPlay Receiver,",
      "or start the dev server on a different port:",
    );
  } else if (holder) {
    lines.push(
      `${holder.command} (pid ${holder.pid}) is already listening on this port.`,
    );
    if (DEV_SERVER_COMMANDS.has(holder.command)) {
      lines.push("This is often a previous `npm run dev` that is still running.");
    }
    lines.push("", "Stop it:", "", `  kill ${holder.pid}`, "", "Or start the dev server on a different port:");
  } else {
    lines.push("Another process is already listening on this port.");
    if (platform === "darwin" && (port === 5000 || port === 7000)) {
      lines.push(
        "On macOS, AirPlay Receiver (ControlCenter) often claims ports 5000 and 7000.",
        "Turn it off in System Settings → General → AirDrop & Handoff → AirPlay Receiver,",
      );
    }
    lines.push(
      "",
      "See what owns it:",
      "",
      `  lsof -nP -iTCP:${port} -sTCP:LISTEN`,
      "",
      "Or start the dev server on a different port:",
    );
  }

  lines.push("", `  PORT=${nextPort} npm run dev`, "", `Then open http://localhost:${nextPort}`);
  return lines.join("\n");
}

export function findPortHolder(port: number): Promise<PortHolder | null> {
  return new Promise((resolve) => {
    execFile(
      "lsof",
      ["-nP", `-iTCP:${port}`, "-sTCP:LISTEN", "-Fpc"],
      { timeout: 2000 },
      (error, stdout) => {
        if (error || !stdout) {
          resolve(null);
          return;
        }
        resolve(parseLsofProcessFields(stdout));
      },
    );
  });
}

export async function reportListenError(
  err: NodeJS.ErrnoException,
  options: { port: number; host: string },
): Promise<void> {
  if (err.code !== "EADDRINUSE") {
    const detail = err.message || err.code || "unknown error";
    console.error(`\nFailed to listen on ${options.host}:${options.port}: ${detail}\n`);
    return;
  }

  const holder = await findPortHolder(options.port);
  console.error(`\n${formatPortInUseMessage({ ...options, holder })}\n`);
}
