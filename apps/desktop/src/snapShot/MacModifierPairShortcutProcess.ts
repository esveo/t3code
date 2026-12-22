// oxlint-disable effecttsgo/node-builtin-import -- This macOS platform boundary spawns the native modifier-key poller with Node.

import * as NodeChildProcess from "node:child_process";

import type { SnapShotModifier } from "@t3tools/contracts";

import { JXA_STDIN_ARGS, sendJxaScript } from "../electron/MacJxa.ts";
import pollerScript from "./modifierPair.jxa.js?raw";

const MAC_MODIFIER_PAIR_DEVICE_MASKS: Record<SnapShotModifier, readonly [number, number]> = {
  shift: [0x2, 0x4],
  control: [0x1, 0x2000],
  alt: [0x20, 0x40],
  meta: [0x8, 0x10],
};
const MAC_COMMAND_FLAG_MASK = 0x100000;

export function startMacModifierPairShortcutProcess(
  modifier: SnapShotModifier,
  onTrigger: (region?: boolean) => void,
  onFailure: (error: Error) => void,
): Promise<() => void> {
  const [left, right] = MAC_MODIFIER_PAIR_DEVICE_MASKS[modifier];
  // esveo fork: Command held with the pair captures a screen region instead of the window.
  const regionMask = modifier === "meta" ? 0 : MAC_COMMAND_FLAG_MASK;
  const poller = NodeChildProcess.spawn(
    "/usr/bin/osascript",
    [...JXA_STDIN_ARGS, String(left), String(right), String(regionMask)],
    { stdio: ["pipe", "ignore", "pipe"] },
  );
  sendJxaScript(poller.stdin, pollerScript);

  return new Promise((resolve, reject) => {
    let settled = false;
    let stopped = false;
    let buffered = "";
    const stop = () => {
      if (stopped) return;
      stopped = true;
      poller.kill();
    };
    const fail = (error: Error) => {
      if (stopped) return;
      if (settled) {
        stop();
        onFailure(error);
        return;
      }
      settled = true;
      stop();
      reject(error);
    };

    poller.stderr.on("data", (chunk: Buffer) => {
      buffered += chunk.toString();
      const lines = buffered.split("\n");
      buffered = lines.pop() ?? "";
      for (const line of lines) {
        const message = line.trim();
        if (message === "ready" && !settled) {
          settled = true;
          resolve(stop);
          continue;
        }
        if ((message !== "trigger" && message !== "trigger-region") || !settled || stopped)
          continue;
        try {
          onTrigger(message === "trigger-region");
        } catch {}
      }
    });
    poller.once("error", (error) => {
      fail(error);
    });
    poller.once("exit", (code) => {
      fail(new Error(`Snapshot shortcut helper exited with code ${code}`));
    });
  });
}
