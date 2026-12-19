import { randomBytes } from "node:crypto";
import { execFile, spawn } from "node:child_process";
import { readFile, readdir, stat } from "node:fs/promises";
import http from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";
import type { ArchiveConfig } from "../config";
import { DEFAULT_GEDCOM_FILE, importGedcomPerson } from "../persons/gedcom";
import { escapeAttribute } from "../site-generator/html";
import { listPeople, savePerson } from "./persons";
import {
  checkPhotoDestination,
  listPhotos,
  photoPath,
  previewPhoto,
  readPhotoMetadata,
  reviewPhotoFaceTags,
} from "./photos";

const exec = promisify(execFile);

function message(error: unknown): string {
  if (error instanceof Error) {
    const output = "stdout" in error && typeof error.stdout === "string" ? error.stdout : "";
    const stderr = "stderr" in error && typeof error.stderr === "string" ? error.stderr : "";
    return [error.message, output, stderr && !error.message.includes(stderr.trim()) ? stderr : ""]
      .filter(Boolean)
      .join("\n");
  }
  return String(error);
}

async function requestJson(request: http.IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    size += buffer.length;
    if (size > 1024 * 1024) throw new Error("Request is too large");
    chunks.push(buffer);
  }
  return JSON.parse(Buffer.concat(chunks).toString("utf8")) as unknown;
}

function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("Expected an object");
  }
  return value as Record<string, unknown>;
}

async function openSiteInFirefox(siteDir: string): Promise<void> {
  const index = path.join(siteDir, "index.html");
  let isFile: boolean;
  try {
    isFile = (await stat(index)).isFile();
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") {
      throw new Error(`Archive site index not found at ${index}. Generate the site first.`);
    }
    throw error;
  }
  if (!isFile) throw new Error(`Archive site index is not a file: ${index}`);
  const child = spawn("firefox", ["--new-window", pathToFileURL(index).href], {
    detached: true,
    stdio: ["ignore", "ignore", "inherit"],
  });
  await new Promise<void>((resolve, reject) => {
    let finished = false;
    const timer = setTimeout(() => {
      finished = true;
      child.unref();
      resolve();
    }, 500);
    child.once("error", (error) => {
      clearTimeout(timer);
      reject(new Error(`Could not start Firefox: ${error.message}`));
    });
    child.once("exit", (code, signal) => {
      clearTimeout(timer);
      if (code === 0) {
        resolve();
      } else {
        const detail = signal ? `signal ${signal}` : `exit code ${code}`;
        if (finished) console.error(`Firefox exited with ${detail}`);
        else
          reject(
            new Error(`Firefox exited with ${detail}. Check the server terminal for details.`),
          );
      }
    });
  });
}

export function createGuiServer(config: ArchiveConfig, projectRoot: string): http.Server {
  const token = randomBytes(32).toString("hex");
  const publicDir = path.join(projectRoot, "src", "gui", "public");
  let active = false;
  let server: http.Server;

  async function runOperation(input: unknown): Promise<{ output: string; personKey?: string }> {
    const request = object(input);
    const action = request.action;
    if (typeof action !== "string") throw new Error("An action is required");
    if (action === "import-person") {
      if (
        typeof request.gedcomId !== "string" ||
        !request.gedcomId.trim() ||
        typeof request.prefix !== "string" ||
        (request.wikiTreeId !== undefined && typeof request.wikiTreeId !== "string") ||
        (request.gedcomFile !== undefined && typeof request.gedcomFile !== "string")
      ) {
        throw new Error("GEDCOM import requires an ID, person prefix and valid text fields");
      }
      const result = await importGedcomPerson({
        gedcomId: request.gedcomId,
        prefix: request.prefix,
        wikiTreeId:
          typeof request.wikiTreeId === "string" && request.wikiTreeId.trim()
            ? request.wikiTreeId.trim()
            : undefined,
        gedcomFile: path.resolve(
          typeof request.gedcomFile === "string" && request.gedcomFile.trim()
            ? request.gedcomFile.trim()
            : DEFAULT_GEDCOM_FILE,
        ),
        personsDir: config.paths.persons,
      });
      return {
        output: `Created ${result.personKey} in ${result.filePath}`,
        personKey: result.personKey,
      };
    }
    let command = process.execPath;
    let args: string[];
    if (action === "site") {
      args = [path.join(projectRoot, "dist", "index.js")];
    } else if (action === "update-all") {
      args = [path.join(projectRoot, "dist", "wikitree-update.js"), "--all"];
    } else if (action === "update-person") {
      if (
        typeof request.personId !== "string" ||
        !/^(?:TM|TF|NM|NF|EX|CU)\d+$/u.test(request.personId)
      ) {
        throw new Error("A valid person ID is required");
      }
      args = [path.join(projectRoot, "dist", "wikitree-update.js"), "--person", request.personId];
    } else {
      const file = await photoPath(config.paths.photos, request.photo);
      const sourceExtension = path.extname(file);
      const ext = sourceExtension.toLowerCase();
      if (action === "collage") {
        if (path.basename(file, sourceExtension) !== path.basename(path.dirname(file))) {
          throw new Error("For collage export, the image basename must match its parent folder");
        }
        if (!["standard", "xnview", "digikam"].includes(String(request.coordinates))) {
          throw new Error("Choose a valid face coordinate system");
        }
        if (![".jpg", ".jpeg", ".tif", ".tiff", ".png", ".webp", ".gif", ".avif"].includes(ext)) {
          throw new Error("This format cannot be used for a collage; convert PSD first");
        }
        args = [
          path.join(projectRoot, "dist", "collage", "index.js"),
          file,
          `--${request.coordinates}`,
        ];
      } else if (action === "copy-metadata") {
        if (![".jpg", ".jpeg", ".tif", ".tiff"].includes(ext)) {
          throw new Error("Select a JPG or TIFF in the folder to copy metadata");
        }
        const directory = path.dirname(file);
        for (const name of await readdir(directory)) {
          if ([".tif", ".tiff"].includes(path.extname(name).toLowerCase())) {
            await checkPhotoDestination(config.paths.photos, path.join(directory, name));
          }
        }
        command = path.join(projectRoot, "scripts", "metadata-copy-to-tif");
        args = [directory];
      } else if (action === "delete-faces") {
        if (![".jpg", ".jpeg", ".tif", ".tiff"].includes(ext)) {
          throw new Error("Face metadata deletion supports JPG and TIFF");
        }
        if (typeof request.faceTagRevision !== "string") {
          throw new Error("Review the current face tags before deleting them");
        }
        const review = await reviewPhotoFaceTags(file);
        if (review.revision !== request.faceTagRevision) {
          throw new Error(
            "Face metadata changed since it was reviewed. Review it again before deleting.",
          );
        }
        if (!review.groups.some((group) => group.removed)) {
          throw new Error("No removable face-region or person-name metadata was found");
        }
        command = path.join(projectRoot, "scripts", "delete-face-region-metadata");
        args = [file];
      } else if (action === "convert-psd") {
        if (ext !== ".psd") throw new Error("Select a PSD to convert");
        await checkPhotoDestination(config.paths.photos, `${file.slice(0, -ext.length)}.tif`);
        command = path.join(projectRoot, "scripts", "psd-to-tif.sh");
        args = [file];
      } else {
        throw new Error(`Unknown operation: ${action}`);
      }
    }
    const result = await exec(command, args, { cwd: projectRoot, maxBuffer: 8 * 1024 * 1024 });
    return {
      output: [result.stdout, result.stderr].filter(Boolean).join("\n") || "Operation completed.",
    };
  }

  async function handle(
    request: http.IncomingMessage,
    response: http.ServerResponse,
  ): Promise<void> {
    response.setHeader("X-Content-Type-Options", "nosniff");
    response.setHeader("Cache-Control", "no-store");
    response.setHeader(
      "Content-Security-Policy",
      "default-src 'self'; img-src 'self' data:; style-src 'self'; script-src 'self'; base-uri 'none'; frame-ancestors 'none'",
    );
    const address = server.address() as AddressInfo | null;
    const host = `127.0.0.1:${address?.port}`;
    if (request.headers.host !== host) {
      response.writeHead(403).end("Invalid host");
      return;
    }
    const sendJson = (status: number, value: unknown): void => {
      response.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
      response.end(JSON.stringify(value));
    };
    try {
      const url = new URL(request.url ?? "/", `http://${host}`);
      if (request.method === "GET") {
        if (url.pathname === "/" || url.pathname === "/app.js" || url.pathname === "/style.css") {
          const name = url.pathname === "/" ? "index.html" : url.pathname.slice(1);
          const content = await readFile(path.join(publicDir, name), "utf8");
          const type = name.endsWith(".js")
            ? "text/javascript"
            : name.endsWith(".css")
              ? "text/css"
              : "text/html";
          response.writeHead(200, { "Content-Type": `${type}; charset=utf-8` });
          response.end(
            name === "index.html"
              ? content
                  .replace("__GUI_TOKEN__", token)
                  .replace("__GEDCOM_FILE__", escapeAttribute(DEFAULT_GEDCOM_FILE))
                  .replace(
                    "__ARCHIVE_INDEX_URL__",
                    escapeAttribute(pathToFileURL(path.join(config.paths.site, "index.html")).href),
                  )
              : content,
          );
        } else if (url.pathname === "/api/photos") {
          sendJson(200, { photos: await listPhotos(config.paths.photos) });
        } else if (url.pathname === "/api/photo") {
          const file = await photoPath(config.paths.photos, url.searchParams.get("path"));
          sendJson(200, { metadata: await readPhotoMetadata(file) });
        } else if (url.pathname === "/api/face-tags") {
          const file = await photoPath(config.paths.photos, url.searchParams.get("path"));
          if (![".jpg", ".jpeg", ".tif", ".tiff"].includes(path.extname(file).toLowerCase())) {
            throw new Error("Face metadata deletion supports JPG and TIFF");
          }
          sendJson(200, await reviewPhotoFaceTags(file));
        } else if (url.pathname === "/api/preview") {
          const file = await photoPath(config.paths.photos, url.searchParams.get("path"));
          const preview = await previewPhoto(file);
          response.writeHead(200, { "Content-Type": "image/jpeg" });
          response.end(preview);
        } else if (url.pathname === "/api/people") {
          sendJson(200, await listPeople(config.paths.persons));
        } else {
          sendJson(404, { error: "Not found" });
        }
        return;
      }
      if (request.method === "POST") {
        if (
          request.headers.origin !== `http://${host}` ||
          request.headers["x-archive-token"] !== token
        ) {
          sendJson(403, { error: "Invalid request origin or token" });
          return;
        }
        if (active) {
          sendJson(409, { error: "Another write operation is running. Please wait." });
          return;
        }
        active = true;
        try {
          const input = await requestJson(request);
          if (url.pathname === "/api/person") {
            await savePerson(config.paths.persons, input);
            sendJson(200, { output: "Person saved." });
          } else if (url.pathname === "/api/open-site") {
            await openSiteInFirefox(config.paths.site);
            sendJson(200, { output: "Requested a new Firefox window for the archive site." });
          } else if (url.pathname === "/api/run") {
            sendJson(200, await runOperation(input));
          } else {
            sendJson(404, { error: "Not found" });
          }
        } finally {
          active = false;
        }
        return;
      }
      sendJson(405, { error: "Method not allowed" });
    } catch (error) {
      if (!response.headersSent) sendJson(400, { error: message(error) });
      else response.destroy(error instanceof Error ? error : undefined);
    }
  }
  server = http.createServer((request, response) => void handle(request, response));
  return server;
}
