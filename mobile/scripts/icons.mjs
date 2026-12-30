/** Draws the launcher icons and splash screen from the LessonBox brand SVGs. */
import { mkdirSync, readFileSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const mobile = resolve(dirname(fileURLToPath(import.meta.url)), "..");
// sharp comes with Next.js in the root install.
const sharp = createRequire(join(mobile, "..", "package.json"))("sharp");
const brand = join(mobile, "..", "apps", "web", "public", "brand");
const res = join(mobile, "android", "app", "src", "main", "res");
const appIcon = readFileSync(join(brand, "lessonbox-app-icon.svg"));
const reversed = readFileSync(join(brand, "lessonbox-mark-reversed.svg"));
const clear = { r: 0, g: 0, b: 0, alpha: 0 };

const draw = (svg, size) =>
  sharp(svg, { density: 1200 })
    .resize(size, size, { fit: "contain", background: clear })
    .png()
    .toBuffer();
const onCanvas = async (svg, canvas, size, file) =>
  sharp({
    create: { width: canvas, height: canvas, channels: 4, background: clear },
  })
    .composite([{ input: await draw(svg, size) }])
    .png()
    .toFile(file);

const densities = { mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 };
for (const [name, scale] of Object.entries(densities)) {
  const dir = join(res, "mipmap-" + name);
  const icon = 48 * scale;
  await sharp(await draw(appIcon, icon)).toFile(join(dir, "ic_launcher.png"));
  await sharp(await draw(appIcon, icon)).toFile(
    join(dir, "ic_launcher_round.png"),
  );
  // Adaptive icon: 108dp canvas, the mark inside the 66dp safe circle.
  await onCanvas(
    reversed,
    108 * scale,
    Math.round(56 * scale),
    join(dir, "ic_launcher_foreground.png"),
  );
}
// Splash: Android shows a 288dp canvas and masks it to a 192dp circle.
const splash = join(res, "drawable-xxhdpi");
mkdirSync(splash, { recursive: true });
await onCanvas(appIcon, 864, 380, join(splash, "splash_icon.png"));
console.log("Icons are in " + res);
