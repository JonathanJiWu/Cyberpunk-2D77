"use strict";
// =============================================================================
// What the game page may load from app://cp2d77/, and where it is on disk.
// Kept apart from main.js (no Electron here) so tests/desktop-paths.test.cjs
// can check it with both POSIX and Windows path rules.
// =============================================================================
const path = require("path");

// index.html, style.css and the files in js/, img/, sound/ and fonts/, one
// folder deep at most (img/paine/...). File names are plain: letters, digits
// and _ . + -
const PUBLIC = /^\/(index\.html|style\.css|(js|img|sound|fonts)\/([\w-]+\/)?[\w.+-]+)$/;

// The URL's pathname, still percent-encoded as new URL() gives it, to a file
// inside gameDir, or null. Encoded separators (%2F, %5C) and NULs, backslashes
// and "." or ".." segments are refused, so the path that is checked is the
// path that is opened, on every platform.
function gameFile(rawPathname, gameDir, p = path) {
  if (typeof rawPathname !== "string" || /%(2f|5c|00)/i.test(rawPathname)) return null;
  let pathname;
  try {
    pathname = decodeURIComponent(rawPathname);
  } catch (err) {
    return null; // malformed escapes
  }
  if (pathname === "/") pathname = "/index.html";
  if (/[\\\0]/.test(pathname)) return null;
  if (pathname.split("/").some((seg) => seg === "." || seg === "..")) return null;
  if (!PUBLIC.test(pathname)) return null;
  const file = p.join(gameDir, ...pathname.split("/").filter(Boolean));
  const inside = p.relative(gameDir, file);
  if (!inside || inside.startsWith("..") || p.isAbsolute(inside)) return null;
  return file;
}

module.exports = { PUBLIC, gameFile };
