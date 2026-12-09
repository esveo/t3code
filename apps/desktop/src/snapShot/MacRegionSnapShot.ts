// @effect-diagnostics nodeBuiltinImport:off -- This macOS platform boundary spawns the native capture tool and reads its temporary output with Node.
// esveo fork: region SnapShots use macOS's own selection, which spans every display.

import * as NodeChildProcess from "node:child_process";
import * as NodeFSP from "node:fs/promises";

import * as Electron from "electron";

const MAC_SCREEN_CAPTURE_PATH = "/usr/sbin/screencapture";
// The user is still choosing while this runs.
const REGION_SELECTION_TIMEOUT_MS = 120_000;
const MAX_REGION_SIZE: Electron.Size = { width: 2_560, height: 1_600 };

export const MAC_REGION_SOURCE_NAME = "Screen region";

export function macRegionSnapShotArguments(outputPath: string): string[] {
  return ["-i", "-o", "-x", "-t", "png", outputPath];
}

function runRegionSelection(outputPath: string): Promise<void> {
  return new Promise((resolve, reject) => {
    NodeChildProcess.execFile(
      MAC_SCREEN_CAPTURE_PATH,
      macRegionSnapShotArguments(outputPath),
      { timeout: REGION_SELECTION_TIMEOUT_MS },
      (error) => {
        // Esc ends the selection with status 1 on some macOS versions; the timeout kills it.
        if (error && error.code !== 1 && !error.killed) reject(error);
        else resolve();
      },
    );
  });
}

/** Resolves undefined when the user cancels the selection (Esc writes no file). */
export async function captureMacRegionSnapshot(
  outputPath: string,
): Promise<{ readonly source: { readonly name: string }; readonly png: Buffer } | undefined> {
  await NodeFSP.rm(outputPath, { force: true });
  await runRegionSelection(outputPath);
  const capturedPng = await NodeFSP.readFile(outputPath).catch(() => undefined);
  if (!capturedPng) return undefined;
  const image = Electron.nativeImage.createFromBuffer(capturedPng);
  if (image.isEmpty()) throw new Error("macOS returned an invalid snapshot.");
  const size = image.getSize();
  const scale = Math.min(
    MAX_REGION_SIZE.width / size.width,
    MAX_REGION_SIZE.height / size.height,
    1,
  );
  if (scale >= 1) return { source: { name: MAC_REGION_SOURCE_NAME }, png: capturedPng };
  const png = image
    .resize({
      width: Math.max(1, Math.round(size.width * scale)),
      height: Math.max(1, Math.round(size.height * scale)),
      quality: "best",
    })
    .toPNG();
  await NodeFSP.writeFile(outputPath, png);
  return { source: { name: MAC_REGION_SOURCE_NAME }, png };
}
