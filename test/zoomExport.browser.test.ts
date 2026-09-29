import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { chromium, type Page } from "playwright-core";
import { createServer } from "vite";

const width = 480;
const height = 360;

function run(command: string, args: string[], maxBuffer = 20_000_000): Buffer {
  const result = spawnSync(command, args, { maxBuffer });
  if (result.status !== 0) throw new Error(`${command}: ${result.stderr?.toString()}`);
  return result.stdout;
}

function decodeFrame(mp4: Buffer, index: number, videoWidth: number, videoHeight: number) {
  const result = spawnSync("ffmpeg", [
    "-v", "error", "-i", "pipe:0", "-vf", `select=eq(n\\,${index})`,
    "-vsync", "0", "-frames:v", "1", "-f", "rawvideo", "-pix_fmt", "rgb24", "pipe:1",
  ], { input: mp4, maxBuffer: videoWidth * videoHeight * 4 });
  assert.equal(result.status, 0, result.stderr.toString());
  assert.equal(result.stdout.length, videoWidth * videoHeight * 3);
  return (x: number, y: number) => {
    const offset = (y * videoWidth + x) * 3;
    return [...result.stdout.subarray(offset, offset + 3)];
  };
}

function isMagenta([r, g, b]: number[]) { return r > 140 && b > 110 && g < 105; }
function isGreen([r, g, b]: number[]) { return g > 120 && g > r * 1.5 && g > b * 1.5; }

async function exported(page: Page) {
  const downloadPromise = page.waitForEvent("download", { timeout: 60_000 });
  await page.getByTestId("button-start-export").click();
  const download = await downloadPromise;
  const file = await download.path();
  assert.ok(file, "browser produced a downloadable MP4");
  return readFile(file);
}

test("generated footage: playback, seek, camera layouts, map overlap and opt-out survive MP4 export", { timeout: 180_000 }, async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "zoom-export-"));
  const server = await createServer({ configFile: path.resolve("vite.config.ts"),
    server: { host: "127.0.0.1", port: 0, strictPort: false } });
  let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;
  try {
    for (const angle of ["front", "left", "right", "rear"]) {
      const base = angle === "rear" ? "0xb8842a" : "0x2050a0";
      run("ffmpeg", ["-hide_banner", "-loglevel", "error", "-f", "lavfi",
        "-i", `color=c=${base}:s=${width}x${height}:r=10:d=1`,
        "-vf", `drawbox=x=${angle === "rear" ? 198 : 82}:y=${angle === "rear" ? 138 : 85}:w=85:h=85:color=0xee18d0:t=fill`,
        "-frames:v", "10", "-c:v", "libx264", "-preset", "ultrafast",
        "-pix_fmt", "yuv420p", "-g", "1", "-y", path.join(dir, `${angle}.mp4`)]);
    }
    await server.listen();
    const address = server.httpServer!.address();
    if (!address || typeof address === "string") throw new Error("Vite did not bind a port");
    browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || "/repl/tools/bin/chromium",
      args: ["--no-sandbox", "--disable-dev-shm-usage", "--enable-features=WebCodecs"] });
    const page = await browser.newPage({ acceptDownloads: true });
    const errors: string[] = [];
    page.on("pageerror", e => errors.push(e.message));
    await page.route("**/api/map-available", route => route.fulfill({ json: { available: true } }));
    await page.route("**/api/map-proxy?**", route => route.fulfill({
      contentType: "image/svg+xml",
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="240" height="180"><rect width="240" height="180" fill="#08d010"/></svg>',
    }));
    await page.goto(`http://127.0.0.1:${address.port}/zoom-export-test.html`);
    await page.getByLabel("Generated camera clips").setInputFiles(
      ["front", "left", "right", "rear"].map(a => path.join(dir, `${a}.mp4`)));
    await page.getByTestId("zoom-callout-canvas-front").waitFor();
    await page.getByTestId("button-play-pause").click();
    await page.waitForFunction(() => Number(document.querySelector('[data-testid="current-frame"]')?.textContent) >= 1);
    await page.getByTestId("button-play-pause").click();
    await page.getByTestId("slider-timeline").fill("4");
    await page.getByTestId("button-edit-zoom").click();
    const canvas = page.getByTestId("zoom-callout-canvas-front");
    const bounds = await canvas.boundingBox();
    assert.ok(bounds);
    await canvas.click({ position: { x: bounds.width * .25, y: bounds.height * .33 } });
    await page.getByTestId("slider-timeline").fill("2");
    await page.getByRole("button", { name: "Start at playhead" }).click();
    await page.getByTestId("zoom-callout-duration").fill("0.1");
    await page.getByTestId("slider-timeline").fill("5");
    await page.waitForFunction(() => {
      const canvas = document.querySelector<HTMLCanvasElement>('[data-testid="zoom-callout-canvas-front"]');
      const alpha = canvas?.getContext("2d")?.getImageData(370, 259, 1, 1).data[3];
      return alpha !== undefined && alpha > 20 && alpha < 230;
    });
    await page.getByTestId("slider-timeline").fill("8");
    await page.waitForFunction(() => {
      const canvas = document.querySelector<HTMLCanvasElement>('[data-testid="zoom-callout-canvas-front"]');
      const data = canvas?.getContext("2d")?.getImageData(370, 259, 1, 1).data;
      return data && data[3] === 0;
    });
    await page.getByTestId("slider-timeline").fill("2"); // backward seek into selected range
    await page.waitForFunction(() => {
      const canvas = document.querySelector<HTMLCanvasElement>('[data-testid="zoom-callout-canvas-front"]');
      const data = canvas?.getContext("2d")?.getImageData(370, 259, 1, 1).data;
      return data && data[0] > 140 && data[2] > 110 && data[1] < 105 && data[3] > 0;
    });
    await page.getByTestId("button-edit-zoom").click();

    async function check(layout: "single" | "dual" | "quad", active: boolean) {
      await page.getByTestId("button-export-video").click();
      for (const angle of ["left", "right", "rear"]) {
        const checkbox = page.getByTestId(`checkbox-camera-${angle}`);
        const shouldBeChecked = layout === "quad" || (layout === "dual" && angle === "left");
        if ((await checkbox.getAttribute("data-state") === "checked") !== shouldBeChecked) {
          await checkbox.click();
        }
      }
      await page.getByTestId("checkbox-include-map").waitFor();
      if (!active) await page.getByTestId("checkbox-include-zoom-callout").click();
      const mp4 = await exported(page);
      const w = layout === "single" ? width : width * 2;
      const h = layout === "quad" ? height * 2 + 120 : height + 120;
      // Map is at the bottom-right of the entire output. In quad mode the
      // rear camera occupies that tile; in single/dual the front camera does.
      const x = layout === "single" ? 370 : 850;
      const y = layout === "quad" ? 360 + 259 : 259;
      for (const n of [1, 2, 3, 8]) {
        const sample = decodeFrame(mp4, n, w, h)(x, y);
        if (active && (n === 2 || n === 3)) {
          assert.ok(isMagenta(sample), `${layout} frame ${n}: inset should cover map: ${sample}`);
        } else {
          assert.ok(isGreen(sample), `${layout} frame ${n}: map should show without inset: ${sample}`);
        }
      }
      // Other camera tile must not receive the inset.
      if (layout !== "single") {
        const other = decodeFrame(mp4, 2, w, h)(100, 259);
        assert.ok(!isMagenta(other), `${layout}: unrelated camera tile altered: ${other}`);
      }
      await page.getByRole("dialog").waitFor({ state: "hidden" });
    }

    await check("single", true);
    await check("single", false);
    await check("dual", true);
    await page.getByLabel("Zoom callout camera").selectOption("rear");
    await check("quad", true);
    assert.deepEqual(errors, []);
  } finally {
    await browser?.close();
    await server.close();
    await rm(dir, { recursive: true, force: true });
  }
});