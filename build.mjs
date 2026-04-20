import { build, context } from "esbuild";
import { cp, rm, mkdir } from "node:fs/promises";

const watch = process.argv.includes("--watch");
const outdir = "dist";

await rm(outdir, { recursive: true, force: true });
await mkdir(outdir, { recursive: true });
await cp("manifest.json", `${outdir}/manifest.json`);
await cp("src/popup.html", `${outdir}/popup.html`);
await cp("src/popup.css", `${outdir}/popup.css`);
await cp("icons", `${outdir}/icons`, { recursive: true });

const opts = {
  entryPoints: ["src/background.ts", "src/popup.ts"],
  bundle: true,
  format: "esm",
  target: "es2022",
  platform: "browser",
  outdir,
  logLevel: "info",
};

if (watch) {
  const ctx = await context(opts);
  await ctx.watch();
  console.log("watching...");
} else {
  await build(opts);
}