import { loadEnvFile } from "node:process";

export const MAPS_API_KEY_NAMES = [
  "VITE_GOOGLE_MAPS_API_KEY",
  "VITE_GOOGLE_API_KEY",
] as const;

const POSTCSS_FROM_WARNING = "did not pass the `from` option to `postcss.parse`";

export function mapsApiKey(env: NodeJS.ProcessEnv = process.env): string | undefined {
  for (const name of MAPS_API_KEY_NAMES) {
    const value = env[name]?.trim();
    if (value) return value;
  }
  return undefined;
}

/** Load the project `.env` without overriding variables already set in the shell. */
export function loadProjectEnv(envFilePath: string): "loaded" | "missing" {
  try {
    loadEnvFile(envFilePath);
    return "loaded";
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return "missing";
    throw err;
  }
}

export function formatMapsEnvMessage(env: NodeJS.ProcessEnv = process.env): string | null {
  if (mapsApiKey(env)) return null;
  return [
    "Map overlay is off: .env has no VITE_GOOGLE_MAPS_API_KEY or VITE_GOOGLE_API_KEY.",
    "Video playback still works. Add one of those keys and restart.",
    "This is not the PostCSS warning. That warning is from Tailwind and does not mean an environment variable is missing.",
  ].join(" ");
}

export function isPostCssFromWarning(message: string): boolean {
  return message.includes(POSTCSS_FROM_WARNING);
}

export function formatPostCssFromWarning(): string {
  return [
    "PostCSS note: Tailwind parsed some CSS without a file path, so Vite warns about the `from` option.",
    "Styles still load. This is not a missing .env setting.",
  ].join(" ");
}
