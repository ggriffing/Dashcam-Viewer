import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import {
  findPortHolder,
  formatPortInUseMessage,
  parseLsofProcessFields,
} from "./portInUse.ts";

describe("parseLsofProcessFields", () => {
  it("reads the first process from lsof -Fpc output", () => {
    const holder = parseLsofProcessFields(
      "p1052\ncControlCenter\nf12\nn*:5000\n",
    );
    assert.deepEqual(holder, { command: "ControlCenter", pid: 1052 });
  });

  it("returns null when the output has no process", () => {
    assert.equal(parseLsofProcessFields(""), null);
    assert.equal(parseLsofProcessFields("f12\nn*:5000\n"), null);
  });
});

describe("formatPortInUseMessage", () => {
  it("explains AirPlay Receiver when ControlCenter holds the port", () => {
    const message = formatPortInUseMessage({
      port: 5000,
      host: "0.0.0.0",
      holder: { command: "ControlCenter", pid: 1052 },
    });
    assert.match(message, /Port 5000 is already in use \(0\.0\.0\.0:5000\)/);
    assert.match(message, /AirPlay Receiver \(ControlCenter, pid 1052\)/);
    assert.match(message, /AirDrop & Handoff/);
    assert.match(message, /Killing it will not help/);
    assert.match(message, /PORT=5001 npm run dev/);
    assert.match(message, /http:\/\/localhost:5001/);
    assert.doesNotMatch(message, /kill 1052/);
  });

  it("offers kill for a leftover node process", () => {
    const message = formatPortInUseMessage({
      port: 5000,
      host: "0.0.0.0",
      holder: { command: "node", pid: 4242 },
    });
    assert.match(message, /node \(pid 4242\)/);
    assert.match(message, /previous `npm run dev`/);
    assert.match(message, /kill 4242/);
  });

  it("falls back to lsof and mentions AirPlay on macOS port 5000", () => {
    const message = formatPortInUseMessage({
      port: 5000,
      host: "0.0.0.0",
      holder: null,
      platform: "darwin",
    });
    assert.match(message, /lsof -nP -iTCP:5000 -sTCP:LISTEN/);
    assert.match(message, /AirPlay Receiver \(ControlCenter\) often claims ports 5000 and 7000/);
  });

  it("does not mention AirPlay for an unknown listener on other platforms", () => {
    const message = formatPortInUseMessage({
      port: 3000,
      host: "0.0.0.0",
      holder: null,
      platform: "linux",
    });
    assert.doesNotMatch(message, /AirPlay/);
    assert.match(message, /PORT=3001 npm run dev/);
  });
});

describe("findPortHolder", () => {
  it("identifies the process listening on a port", async () => {
    const server = createServer();
    await new Promise<void>((resolve) => {
      server.listen(0, "127.0.0.1", resolve);
    });
    const address = server.address();
    assert.ok(address && typeof address === "object");

    try {
      const holder = await findPortHolder(address.port);
      assert.ok(holder);
      assert.equal(holder.command, "node");
      assert.equal(holder.pid, process.pid);
    } finally {
      await new Promise<void>((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
      });
    }
  });
});
