import { chromium } from "playwright";
import { mkdirSync, writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
const url = process.argv[2] || "http://localhost:3250";
const folder = mkdtempSync(join(tmpdir(), "mis-demo-"));
console.log(folder);
const browser = await chromium.launch();
const p = await browser.newPage({
  viewport: { width: 1280, height: 720 },
  reducedMotion: "reduce",
});
p.setDefaultTimeout(10000);
const scenes = [];
async function shot(title, caption, selectors, duration = 8) {
  const frame = join(folder, scenes.length + ".png");
  await p.evaluate(
    async ({ title, caption, selectors, number }) => {
      await document.fonts.ready;
      const view = document.createElement("div");
      view.id = "film";
      view.style.cssText =
        "position:fixed;inset:0;z-index:10000;background:#f5f7fe;display:grid;grid-template-rows:84px 500px 136px";
      view.innerHTML =
        '<div style="background:#fff;display:flex;align-items:center;justify-content:space-between;padding:0 58px;border-bottom:1px solid #dddff0"><strong style="font-size:30px;letter-spacing:-1px">Misconception<span style="color:#4744db">AI</span></strong><b style="letter-spacing:2px;text-transform:uppercase;color:#3938af;font-size:18px"></b></div><div style="display:grid;place-items:center;overflow:hidden"><div style="width:1080px;transform-origin:center"></div></div><div style="background:#162247;color:white;padding:18px 62px;display:flex;align-items:center;gap:30px;font-size:29px;line-height:1.32"><strong style="color:#9debd2;font-size:45px"></strong><div></div></div>';
      view.querySelector("b").textContent = title;
      view.lastElementChild.firstElementChild.textContent = String(
        number,
      ).padStart(2, "0");
      view.lastElementChild.lastElementChild.textContent = caption;
      const content = view.children[1].firstElementChild;
      for (const selector of selectors) {
        const el = document.querySelector(selector);
        if (!el) throw Error(selector);
        const copy = el.cloneNode(true);
        copy.style.margin = "8px 0";
        content.appendChild(copy);
      }
      document.body.append(view);
      await document.fonts.ready;
      const factor = Math.min(1.06, 470 / content.offsetHeight);
      content.style.transform = "scale(" + factor + ")";
      content.parentElement.style.gridTemplateRows = "500px";
    },
    { title, caption, selectors, number: scenes.length + 1 },
  );
  await p.screenshot({ path: frame });
  await p.locator("#film").evaluate((el) => el.remove());
  scenes.push({ title, caption, frame, duration });
}
try {
  await p.goto(url + "/compare", { waitUntil: "networkidle" });
  await shot(
    "Same wrong answer",
    "Two students started with the same equation and wrote the same wrong answer. Would you give them the same hint?",
    [".paths"],
  );
  await p.getByText("See the steps").click();
  await p.getByText("Reveal diagnoses").click();
  await shot(
    "Different first mistakes",
    "A lost a term while distributing. B divided correctly, then changed only one side. Each gets a different question.",
    [".paths"],
  );
  await p.goto(url + "/workspace", { waitUntil: "networkidle" });
  await shot(
    "The classroom problem",
    "A wrong answer can hide several good steps. How can a teacher find the first misunderstanding on every worksheet?",
    [".welcome", ".steps"],
  );
  await p.goto(url + "/?judge=1", { waitUntil: "networkidle" });
  await shot(
    "A student’s view",
    "Start with a prepared handwriting sample. Students can edit each line before the app checks their reasoning.",
    [".split"],
  );
  await p.getByText("Check sample").click();
  await p.locator(".bad").waitFor();
  await shot(
    "First error isolation",
    "The first line is valid. The second changes the equation. The last line fades so the student can focus on one decision.",
    [".split"],
  );
  await p.getByText("Hint 1 of 3").click();
  await p.getByText("Hint 2 of 3").click();
  await shot(
    "A question before a solution",
    "The student gets a question and chooses when to open a hint. The app checks the wording against a reviewed list.",
    ["main > section.card"],
  );
  await p.locator(".explain summary").click();
  await shot(
    "How the model works",
    "A classifier learns six patterns from 136 synthetic pairs of math steps. It compares nearby operators and how numbers carry over.",
    [".modelNote", ".safety"],
  );
  await p.locator(".profile-menu > summary").click();
  await p.getByText("Español").click();
  await p.keyboard.press("Escape");
  await p.locator(".explain summary").click();
  await shot(
    "Language access",
    "Switch to Spanish without losing the work or hints. The math stays the same, and students can still test their own revision.",
    ["main > section.card"],
  );
  await p.locator(".profile-menu > summary").click();
  await p.getByText("English", { exact: true }).click();
  await p.keyboard.press("Escape");
  await p.getByLabel("Fix Step 2").fill("2x+6=14");
  await p.getByRole("button", { name: "Check fix", exact: true }).click();
  await p.getByText("You corrected step 2", { exact: true }).waitFor();
  await shot(
    "Verify a correction",
    "The student revises the first wrong step. The checker verifies the revision and leaves later steps available for review.",
    [".good"],
  );
  await p.getByRole("link", { name: "Open class report" }).click();
  await p.locator(".actionCard").waitFor();
  await shot(
    "A teacher’s view",
    "This synthetic class now includes the sample diagnosis. The most common issue suggests a small activity the teacher can use today.",
    [".modelNote", ".actionCard"],
  );
  await p.getByText("Create activity").click();
  await p.locator(".warmup article").first().waitFor();
  await shot(
    "Five minutes tomorrow",
    "The teacher gets two problems to project. Each comes with a discussion question that invites students to explain their reasoning.",
    [".warmup"],
  );
  await p.goto(url + "/impact#evidence");
  await p.locator(".scores").waitFor();
  await shot(
    "Testing the demo",
    "On 30 synthetic development cases the app found every stopping point. It correctly classified 20 of 24 errors and deferred on four.",
    [".scores"],
  );
  await shot(
    "Knowing when to step back",
    "Two general checks once counted as correct guesses. We changed the scoring rule so every deferral is visible.",
    ["#evidence .modelNote"],
  );
  await p.goto(url + "/review", { waitUntil: "networkidle" });
  await p.locator(".blindWork button").nth(1).click();
  await p.locator(".blindChoice").selectOption("0");
  await p.locator(".blindReveal").click();
  await shot(
    "A teacher checks the model",
    "In this example the checker locates the first error, but the classifier defers. A teacher can choose a more focused question.",
    [".blindPanel"],
  );
  await p.goto(url + "/impact", { waitUntil: "networkidle" });
  await shot(
    "What comes next",
    "The next question is whether students can explain a new problem a week later. That takes a classroom study with school approval.",
    [".pilot"],
  );
} finally {
  await browser.close();
}
mkdirSync("public", { recursive: true });
writeFileSync(
  join(folder, "list.txt"),
  scenes
    .map((s) => "file '" + s.frame + "'\nduration " + s.duration)
    .join("\n") +
    "\nfile '" +
    scenes.at(-1).frame +
    "'\n",
);
writeFileSync(
  "public/walkthrough.txt",
  scenes
    .map(
      (s, i) =>
        String(Math.floor((i * 8) / 60)).padStart(2, "0") +
        ":" +
        String((i * 8) % 60).padStart(2, "0") +
        "  " +
        s.title +
        "\n" +
        s.caption,
    )
    .join("\n\n"),
);
execFileSync(process.env.FFMPEG || "ffmpeg", [
  "-loglevel",
  "error",
  "-y",
  "-f",
  "concat",
  "-safe",
  "0",
  "-i",
  join(folder, "list.txt"),
  "-vf",
  "fps=12,format=yuv420p",
  "-c:v",
  "libx264",
  "-preset",
  "fast",
  "-crf",
  "19",
  "-movflags",
  "+faststart",
  "public/walkthrough.mp4",
]);
