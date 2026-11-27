import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright-core";

const origin = "http://127.0.0.1:4173";
const chromePath = process.env.CHROME_EXECUTABLE_PATH ??
  (process.platform === "darwin" ? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" : undefined);
if (!chromePath || !existsSync(chromePath)) {
  throw new Error("Install Chrome or set CHROME_EXECUTABLE_PATH to run the browser workflow.");
}

async function waitForPreview(previewProcess) {
  for (let attempt = 0; attempt < 60; attempt += 1) {
    if (previewProcess.exitCode !== null) throw new Error("Vite preview exited before it became ready.");
    try {
      const response = await fetch(origin);
      if (response.ok) return;
    } catch {
      // Retry below after the same short delay as non-2xx responses.
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error("Vite preview did not become ready.");
}

function isLocalTextModel(model) {
  const name = String(model.name ?? "").toLowerCase();
  const family = [model.details?.family, ...(model.details?.families ?? [])].filter(Boolean).join(" ").toLowerCase();
  const capabilities = Array.isArray(model.capabilities) ? model.capabilities.map((item) => String(item).toLowerCase()) : [];
  const descriptors = [model.name, model.provider, model.source, model.remote, model.is_remote,
    model.details?.provider, model.details?.source, model.details?.remote, model.details?.model_type]
    .filter((item) => typeof item === "string").join(" ").toLowerCase();
  const remote = model.remote === true || model.is_remote === true || model.details?.remote === true || /\b(?:cloud|remote|hosted)\b/.test(descriptors);
  const unsupportedCapability = capabilities.some((item) => /(?:embedding|vision|image|audio|multimodal)/.test(item));
  const unsupportedName = /(?:embed|vision|llava|moondream|clip|whisper|audio|tts|transcrib|vl:|:.*-vl|(?:^|[:._-])cloud(?:$|[:._-]))/i.test(name);
  return !remote && !unsupportedCapability && !unsupportedName && !/(?:embed|vision|multimodal|audio)/i.test(family);
}

async function checkModelAvailability() {
  const baseUrl = process.env.NORTHSTAR_OLLAMA_URL || process.env.OLLAMA_HOST || "http://127.0.0.1:11434";
  try {
    const endpoint = new URL(baseUrl);
    if (!new Set(["localhost", "127.0.0.1", "[::1]"]).has(endpoint.hostname.toLowerCase()) ||
        !new Set(["http:", "https:"]).has(endpoint.protocol) || endpoint.username || endpoint.password || endpoint.search || endpoint.hash || (endpoint.pathname !== "/" && endpoint.pathname !== "")) return false;
    const response = await fetch(new URL("/api/tags", endpoint), { signal: AbortSignal.timeout(1_500) });
    if (!response.ok) return false;
    const payload = await response.json();
    const models = Array.isArray(payload.models) ? payload.models.filter(isLocalTextModel) : [];
    const override = process.env.NORTHSTAR_MODEL?.trim();
    return override ? models.some((model) => model.name === override) : models.length > 0;
  } catch {
    return false;
  }
}

const previewProcess = spawn(process.execPath, [
  "node_modules/vite/bin/vite.js", "preview",
  "--host", "127.0.0.1", "--port", "4173", "--strictPort",
], { stdio: "ignore" });
let browser;
let tempDownload;

try {
  await waitForPreview(previewProcess);
  const hasLocalModel = await checkModelAvailability();
  browser = await chromium.launch({ executablePath: chromePath, headless: true });
  const page = await browser.newPage({ acceptDownloads: true });
  const consoleErrors = [];
  page.on("pageerror", (error) => consoleErrors.push(error.message));
  await page.goto(origin, { waitUntil: "networkidle" });
  assert.match(await page.title(), /Northstar \| CareOps Intelligence/);

  await page.getByRole("button", { name: "Operating teams" }).click();
  await page.getByRole("heading", { name: "Operating teams", exact: true }).waitFor();
  assert.equal(await page.locator(".team-dashboard__team-card").count(), 4,
    "The Operating Teams view should separate bed management, ED flow, nursing, and perioperative work.");
  assert.match(await page.locator(".team-dashboard").innerText(), /SYNTHETIC SNAPSHOT/);

  await page.getByRole("button", { name: "Status team" }).click();
  await page.getByRole("heading", { name: "Status team", exact: true }).waitFor();
  assert.match(await page.locator(".team-dashboard--status").innerText(), /No workflow trace yet/);
  assert.match(await page.locator(".team-dashboard--status").innerText(), /does not monitor hospital systems/i);
  await page.getByRole("button", { name: "Overview" }).click();

  const question = page.getByLabel("Ask a healthcare operations question");
  await question.fill("What is occupancy in Cardiology?");
  await question.press("Enter");
  await page.waitForSelector(".analysis-result");
  assert.match(await page.locator(".result-summary p").textContent(), /Cardiology occupancy is 93%/);
  await page.getByRole("button", { name: /Evidence & sources/ }).click();
  assert.ok(await page.locator(".source-list").isVisible());

  await page.getByRole("button", { name: "Status team" }).click();
  await page.locator(".team-dashboard__trace-step").first().waitFor();
  assert.equal(await page.locator(".team-dashboard__trace-step").count(), 5,
    "The Status Team view should expose the latest workflow trace.");
  await page.getByRole("button", { name: "Overview" }).click();

  await page.getByRole("button", { name: "Draft AI brief" }).click();
  let briefOutcome;
  if (hasLocalModel) {
    const briefStatus = await page.waitForSelector(".brief-result, .brief-error", { timeout: 105_000 });
    if (await briefStatus.evaluate((element) => element.matches(".brief-result"))) {
      assert.ok(await page.locator(".brief-citations .citation-id").count(),
        "Every AI brief should expose its selected evidence IDs, even when synthetic sources have no external URL.");
      await page.getByRole("button", { name: "Save brief draft" }).click();
      briefOutcome = "live Ollama brief returned with citations";
    } else {
      assert.match(await page.locator(".analysis-result").textContent(), /Cardiology occupancy is 93%/,
        "A fail-closed model error must preserve the deterministic result.");
      briefOutcome = "local model available; explicit fallback verified";
    }
  } else {
    await page.waitForSelector(".brief-error");
    assert.match(await page.locator(".analysis-result").textContent(), /Cardiology occupancy is 93%/,
      "A model outage must preserve the deterministic result.");
    briefOutcome = "no eligible local model; explicit fallback verified";
  }

  await page.getByRole("button", { name: "Save analysis" }).click();
  await page.getByRole("button", { name: "Status team" }).click();
  const queueText = await page.locator(".team-dashboard__status-panel").nth(1).innerText();
  assert.match(queueText, /[12] saved item/,
    "The Status Team review queue should reflect the saved analysis and optional saved AI brief.");
  await page.getByRole("button", { name: /Open saved work/ }).click();
  await page.getByRole("button", { name: "Saved analyses & drafts" }).click();
  assert.ok(await page.locator(".saved-item").count());
  if (hasLocalModel) assert.ok(await page.locator(".saved-review-question").count(), "Saved AI briefs should retain their evidence-linked review question.");
  const reviewState = page.getByLabel("Reviewer status").first();
  await reviewState.selectOption("In review");
  await page.reload({ waitUntil: "networkidle" });
  await page.getByRole("button", { name: "Saved analyses & drafts" }).click();
  assert.equal(await page.getByLabel("Reviewer status").first().inputValue(), "In review");

  const downloadEvent = page.waitForEvent("download");
  await page.getByRole("button", { name: /Export report/ }).click();
  const download = await downloadEvent;
  tempDownload = await download.path();
  assert.match(download.suggestedFilename(), /\.md$/);
  const exported = await readFile(tempDownload, "utf8");
  assert.match(exported, /Northstar CareOps Intelligence report/);

  await page.locator("#data-mode").selectOption("public");
  await question.fill("Compare bed utilization in New York and Texas");
  await question.press("Enter");
  await page.waitForFunction(() => {
    const result = document.querySelector(".analysis-result");
    return result?.textContent?.includes("New York providers") &&
      result.textContent.includes("Texas providers");
  });
  const publicResult = await page.locator(".analysis-result").textContent();
  assert.match(publicResult, /69\.9%/);
  assert.match(publicResult, /52\.1%/);
  assert.match(publicResult, /CMS Hospital Provider Cost Report/);
  assert.doesNotMatch(await page.locator(".result-summary p").textContent(), /forecast/i,
    "The public annual-data finding should not make a forecast claim.");
  assert.equal(consoleErrors.length, 0, consoleErrors.join("\n"));
  console.log(JSON.stringify({
    result: "passed",
    model: briefOutcome,
    publicComparison: "NY 69.9%, TX 52.1%",
    savedWorkReload: "persisted in browser storage",
    markdownExport: download.suggestedFilename(),
  }, null, 2));
} finally {
  await browser?.close();
  previewProcess.kill("SIGTERM");
  await Promise.race([once(previewProcess, "exit"), new Promise((resolve) => setTimeout(resolve, 2_000))]);
  if (tempDownload) await rm(tempDownload, { force: true });
}
