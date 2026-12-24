/**
 * The browser the server drives for searching, research and testing pages.
 * CloakBrowser (version 0.6, which needs no license key) when selected, otherwise Chromium,
 * Chrome or Edge through Playwright.
 */
import path from "node:path";
import { chromium, type Browser } from "playwright-core";
import type { Config } from "../config.js";
import { startGuard } from "./guard.js";

const WEBRTC = "--force-webrtc-ip-handling-policy=disable_non_proxied_udp";

let launching: Promise<{ browser: Browser; engine: string }> | undefined;
let researchLaunching: Promise<{ browser: Browser; engine: string }> | undefined;

async function launch(config: Config, loopback: boolean): Promise<{ browser: Browser; engine: string }> {
  // Pages may only reach public addresses; only the agent's own browser may reach this computer in local mode.
  const proxy = { server: await startGuard(loopback), bypass: "<-loopback>" };
  const problems: string[] = [];

  if (config.browserEngine === "cloak") {
    try {
      process.env.CLOAKBROWSER_AUTO_UPDATE ??= "false";
      // Keep the browser inside the app's data folder so the project is self-contained.
      process.env.CLOAKBROWSER_CACHE_DIR ??= path.join(config.dataDir, "cloakbrowser");
      const cloak = await import("cloakbrowser");
      const browser = (await cloak.launch({ headless: true, args: [WEBRTC], proxy })) as unknown as Browser;
      return { browser, engine: "CloakBrowser" };
    } catch (error) {
      problems.push(`CloakBrowser: ${(error as Error).message.split("\n")[0]}`);
      console.warn(`${problems[0]} — using Chromium instead.`);
    }
  }

  const choices = config.browserPath
    ? [{ executablePath: config.browserPath }]
    : [{}, { channel: "chrome" }, { channel: "msedge" }];
  for (const choice of choices) {
    // Prefer Chromium's own sandbox; some containers do not allow it.
    for (const chromiumSandbox of [true, false]) {
      try {
        const browser = await chromium.launch({ ...choice, chromiumSandbox, args: [WEBRTC], proxy });
        return { browser, engine: "channel" in choice ? String(choice.channel) : "Chromium" };
      } catch (error) {
        problems.push((error as Error).message.split("\n")[0]!);
      }
    }
  }
  throw new Error(`No browser could be started. Run \`npm run setup:browser\`. (${problems.at(-1)})`);
}

export async function sharedBrowser(config: Config): Promise<{ browser: Browser; engine: string }> {
  const current = await launching?.catch(() => undefined);
  if (current?.browser.isConnected()) return current;
  launching = launch(config, config.allowLoopbackBrowsing);
  return launching;
}

/** A separate browser for research pages: never reaches loopback, even in host mode. */
export async function researchBrowser(config: Config): Promise<{ browser: Browser; engine: string }> {
  const current = await researchLaunching?.catch(() => undefined);
  if (current?.browser.isConnected()) return current;
  researchLaunching = launch(config, false);
  return researchLaunching;
}

export async function closeBrowser(): Promise<void> {
  const current = await launching?.catch(() => undefined);
  const research = await researchLaunching?.catch(() => undefined);
  launching = undefined;
  researchLaunching = undefined;
  await Promise.all([current?.browser.close().catch(() => {}), research?.browser.close().catch(() => {})]);
}
