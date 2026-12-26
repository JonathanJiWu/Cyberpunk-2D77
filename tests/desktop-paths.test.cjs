// What the desktop app's app:// scheme serves (desktop/paths.js), with both
// POSIX and Windows path rules: no Electron needed. node tests/desktop-paths.test.cjs
"use strict";
const path = require("path");
const { gameFile } = require("../desktop/paths");

let failed = 0;
function check(label, got, want) {
  const ok = got === want;
  if (!ok) failed++;
  console.log(`${ok ? "ok  " : "FAIL"} - ${label}: ${got === null ? "refused" : got}${ok ? "" : `  (wanted ${want === null ? "refused" : want})`}`);
}

for (const [name, p, root] of [["posix", path.posix, "/opt/game/app.asar"], ["win32", path.win32, "C:\\Games\\Cyberpunk 2D77\\resources\\app.asar"]]) {
  const at = (...parts) => p.join(root, ...parts);
  // served: the page and everything it loads
  check(`${name} /`, gameFile("/", root, p), at("index.html"));
  check(`${name} /index.html`, gameFile("/index.html", root, p), at("index.html"));
  check(`${name} /style.css`, gameFile("/style.css", root, p), at("style.css"));
  check(`${name} /js/main.js`, gameFile("/js/main.js", root, p), at("js", "main.js"));
  check(`${name} /img/paine/paine3.png`, gameFile("/img/paine/paine3.png", root, p), at("img", "paine", "paine3.png"));
  check(`${name} /fonts/PressStart2P-Regular.ttf`, gameFile("/fonts/PressStart2P-Regular.ttf", root, p), at("fonts", "PressStart2P-Regular.ttf"));
  check(`${name} /sound/Where+There+Is+No+Darkness.mp3`, gameFile("/sound/Where+There+Is+No+Darkness.mp3", root, p), at("sound", "Where+There+Is+No+Darkness.mp3"));
  check(`${name} /img/a%20b.png (a space is not a plain name)`, gameFile("/img/a%20b.png", root, p), null);
  // refused: everything else in the app, however it is spelled
  for (const bad of [
    "/package.json", "/desktop/main.js", "/desktop/paths.js", "/node_modules/electron-updater/package.json",
    "/tests/game.test.cjs", "/art/characters/paine/spec.json", "/img/a/b/c.png",
    "/js", "/js/", "/js/..", "/js%2F..", "/js%2f..%2fpackage.json", "/%2e%2e/package.json", "/js/%2e%2e/package.json",
    "/js/..%5Cdesktop%5Cmain.js", "/img/..%5Cindex.html", "/img/..%5C..%5Capp-update.yml", "/js/..\\desktop\\main.js",
    "/js/main.js%00.png", "/js/%E0%A4%A", "/./index.html", "/js/./main.js", "//index.html", "/index.html/",
    "/C:/Windows/win.ini", "/img/C:%5CWindows%5Cwin.ini",
  ]) check(`${name} ${bad}`, gameFile(bad, root, p), null);
}
console.log(failed ? `${failed} failed` : "all passed");
process.exit(failed ? 1 : 0);
