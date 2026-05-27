import { exec } from "child_process";
import os from "os";

/**
 * Play a system alert sound.
 * Currently supports Windows via PowerShell Beep.
 */
export async function playAlert(frequency = 1000, duration = 400): Promise<void> {
  return new Promise((resolve) => {
    if (os.platform() === "win32") {
      const command = `powershell.exe -c "[console]::beep(${frequency}, ${duration})"`;
      exec(command, (error) => {
        if (error) {
          console.error(`  ⚠️  Failed to play sound: ${error.message}`);
        }
        resolve();
      });
    } else {
      // Fallback for macOS/Linux using terminal-notifier or system bell if needed
      process.stdout.write("\u0007"); // System bell
      resolve();
    }
  });
}

/**
 * Helper to wait for a specific duration.
 */
export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
