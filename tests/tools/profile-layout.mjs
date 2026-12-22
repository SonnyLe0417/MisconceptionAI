import assert from "node:assert/strict";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright";

async function assertPageFits(page, description) {
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), description);
}

export async function verifyProfileLayouts(browser, base, studentState, classmateState, roomName) {
  for (const { width, height } of [{ width: 320, height: 780 }, { width: 390, height: 844 }, { width: 768, height: 900 }, { width: 1440, height: 980 }]) {
    for (const large of [false, true]) {
      const page = await browser.newPage({ storageState: studentState, viewport: { width, height } });
      try {
        await page.addInitScript(({ large }) => {
          localStorage.lang = large ? "es" : "en";
          localStorage.large = large ? "1" : "0";
          localStorage.contrast = large ? "1" : "0";
        }, { large });
        await page.goto(base + "/profile");
        await page.getByRole("button", { name: large ? "Guardar perfil" : "Save profile" }).waitFor();
        for (const count of [80, 24, 160, 40]) await page.getByText(`${count} / ${count} ${large ? "caracteres" : "characters"}`, { exact: true }).waitFor();
        await assertPageFits(page, `Profile fits ${width} pixels with ${large ? "Large" : "Normal"} text`);
        await page.locator(".profile-menu > summary").focus();
        await page.keyboard.press("Enter");
        await page.getByRole("link", { name: large ? "Perfil" : "Profile", exact: true }).waitFor();
        await assertPageFits(page, "Open account menu fits");
        await page.keyboard.press("Escape");
        assert.ok(await page.locator(".profile-menu > summary").evaluate(node => node === document.activeElement));
        await page.goto(base + "/settings");
        await page.getByRole("button", { name: large ? "Cambiar contraseña" : "Change password" }).waitFor();
        await assertPageFits(page, `Settings fits ${width} pixels with ${large ? "Large" : "Normal"} text`);
      } finally { await page.close(); }
      const peerPage = await browser.newPage({ storageState: classmateState, viewport: { width, height } });
      try {
        await peerPage.addInitScript(({ large }) => { localStorage.large = large ? "1" : "0"; }, { large });
        await peerPage.goto(base + "/classroom");
        await peerPage.getByRole("button", { name: roomName, exact: true }).click();
        await peerPage.getByRole("heading", { name: "Classmates", exact: true }).waitFor();
        await peerPage.getByText("B".repeat(160), { exact: true }).waitFor();
        await assertPageFits(peerPage, `Classmates fits ${width} pixels with ${large ? "Large" : "Normal"} text`);
      } finally { await peerPage.close(); }
    }
  }
  console.log("PASS Profile, Settings, menu and classroom layouts on 320, 390, 768, and 1440 pixel widths, in Normal and Large text");
}

export async function verifyProfileZoom(base, studentState) {
  const temp = await mkdtemp(join(tmpdir(), "misconception-profile-zoom-"));
  const extension = join(temp, "extension");
  await mkdir(extension);
  await writeFile(join(extension, "manifest.json"), JSON.stringify({
    manifest_version: 3, name: "Local profile zoom checks", version: "1.0", background: { service_worker: "worker.js" },
  }));
  await writeFile(join(extension, "worker.js"), "chrome.runtime.onInstalled.addListener(() => {});\n");
  const context = await chromium.launchPersistentContext(join(temp, "browser"), {
    channel: "chromium", viewport: { width: 1280, height: 960 },
    args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`],
  });
  try {
    const worker = context.serviceWorkers()[0] ?? await context.waitForEvent("serviceworker", { timeout: 12_000 });
    await context.addCookies(studentState.cookies);
    const page = context.pages()[0];
    for (const large of [false, true]) {
      await page.goto(base + "/settings");
      await page.getByRole("button", { name: large ? "Large text" : "Normal text", exact: true }).click();
      for (const factor of [1, 1.25, 1.5, 2]) {
        const applied = await worker.evaluate(async factor => {
          const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
          await chrome.tabs.setZoom(tab.id, factor);
          return chrome.tabs.getZoom(tab.id);
        }, factor);
        assert.equal(applied, factor);
        await page.goto(base + "/profile");
        await page.getByRole("button", { name: "Save profile" }).waitFor();
        await assertPageFits(page, `Profile fits at ${factor * 100}% Chrome zoom`);
        await page.goto(base + "/settings");
        await page.getByRole("button", { name: "Change password" }).waitFor();
        await assertPageFits(page, `Settings fits at ${factor * 100}% Chrome zoom`);
      }
    }
  } finally { await context.close(); await rm(temp, { recursive: true, force: true }); }
  console.log("PASS real Chromium browser zoom at 100%, 125%, 150%, and 200% in Normal and Large text");
}
