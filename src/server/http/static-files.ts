import { readFile, stat } from "node:fs/promises";
import { extname, relative, resolve, sep } from "node:path";
import type { Context, Handler } from "hono";

export function servePage(webRoot: string): Handler {
  const root = resolve(webRoot);
  return async (c) => {
    const requestPath = decodedPath(c.req.path);
    if (requestPath === undefined) return c.text("bad path", 400);
    const asked = fileInside(root, requestPath);
    if (asked && (await isFile(asked))) return sendFile(c, root, asked);
    if (extname(requestPath) !== "") return c.text("not found", 404);
    const index = resolve(root, "index.html");
    if (await isFile(index)) return sendFile(c, root, index);
    return c.text("the page is not built", 404);
  };
}

const longCache = "public, max-age=31536000, immutable";

async function sendFile(c: Context, root: string, file: string): Promise<Response> {
  const relativePath = relative(root, file).split(sep).join("/");
  const content = await readFile(file);
  return c.body(new Uint8Array(content), 200, {
    "Content-Type": contentTypeOf(file),
    "Cache-Control": relativePath.startsWith("assets/") ? longCache : "no-cache",
  });
}

function decodedPath(path: string): string | undefined {
  try {
    const decoded = decodeURIComponent(path);
    return decoded.includes("\0") ? undefined : decoded;
  } catch {
    return undefined;
  }
}

function fileInside(root: string, requestPath: string): string | undefined {
  const file = resolve(root, "." + requestPath);
  if (!file.startsWith(root + sep)) return undefined;
  const segments = relative(root, file).split(sep);
  if (segments.some((segment) => segment.startsWith("."))) return undefined;
  return file;
}

async function isFile(path: string): Promise<boolean> {
  try {
    return (await stat(path)).isFile();
  } catch {
    return false;
  }
}

const contentTypes: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json",
  ".webmanifest": "application/manifest+json",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".txt": "text/plain; charset=utf-8",
  ".map": "application/json",
  ".wasm": "application/wasm",
};

function contentTypeOf(file: string): string {
  return contentTypes[extname(file).toLowerCase()] ?? "application/octet-stream";
}
