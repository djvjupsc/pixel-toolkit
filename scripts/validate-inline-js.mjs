import { readFileSync, mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";

const html = readFileSync("index.html", "utf8");
const scriptTag = /<script\\b([^>]*)>([\\s\\S]*?)<\\/script\\s*>/gi;
const tempDir = mkdtempSync(join(tmpdir(), "pixel-toolkit-js-check-"));
let checked = 0;
let match;

try {
  while ((match = scriptTag.exec(html)) !== null) {
    const attrs = match[1] || "";
    if (/\\bsrc\\s*=/.test(attrs)) continue;
    const type = attrs.match(/\\btype\\s*=\\s*["']?([^\\s"'>]+)/i)?.[1]?.toLowerCase();
    if (type && !["text/javascript", "application/javascript", "module"].includes(type)) continue;
    const extension = type === "module" ? "mjs" : "js";
    const file = join(tempDir, `inline-${++checked}.${extension}`);
    writeFileSync(file, match[2], "utf8");
    const result = spawnSync(process.execPath, ["--check", file], { encoding: "utf8" });
    if (result.status !== 0) {
      process.stderr.write(`Inline script ${checked} failed syntax validation.\\n`);
      process.stderr.write(result.stderr || result.stdout || "Unknown Node.js syntax error.\\n");
      process.exitCode = 1;
      break;
    }
  }
  if (process.exitCode !== 1) {
    if (checked === 0) throw new Error("No inline JavaScript blocks were found in index.html.");
    console.log(`JavaScript syntax validation passed for ${checked} inline script block(s).`);
  }
} finally {
  rmSync(tempDir, { recursive: true, force: true });
}
