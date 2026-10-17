import { spawn } from "node:child_process";
import { mkdtemp, writeFile, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

// LibreOffice-headless conversion of a DOCX buffer to a PDF buffer.
//
// Why LibreOffice and not docxtemplater/Puppeteer/mammoth?
//   * docxtemplater only fills placeholders; it cannot produce PDF.
//   * mammoth converts DOCX→HTML and loses layout fidelity (lists, tables,
//     headers/footers, page breaks all drift).
//   * Puppeteer rendering HTML is the same lossy path with extra Chromium
//     baggage.
//   * LibreOffice's `--convert-to pdf` uses the actual Word layout engine and
//     produces output indistinguishable from "Save as PDF" in Word for the
//     vast majority of templates.
//
// Deployment requirements:
//   * LibreOffice must be installed on the host (any 7.x+ release works).
//     On Linux: `apt-get install -y libreoffice-core libreoffice-writer`.
//     On the Windows dev box: the standard installer at
//     C:\Program Files\LibreOffice\program\soffice.exe is auto-detected.
//   * Override the binary path with the LIBREOFFICE_PATH env var if needed.
//
// Concurrency safety:
//   Each conversion gets its own UserInstallation profile directory so two
//   parallel calls don't collide on LibreOffice's single-user profile lock —
//   that was the historical pain point with running soffice as a service.

export interface ConvertOptions {
  /** Override the conversion timeout. Default 60s — typical conversions
   *  finish in 1-3s; the cap is a backstop for the rare hung soffice. */
  timeoutMs?: number;
}

const DEFAULT_TIMEOUT_MS = 60_000;

function resolveSofficeBin(): string {
  if (process.env.LIBREOFFICE_PATH) return process.env.LIBREOFFICE_PATH;
  if (process.platform === "win32") {
    // Standard Windows install path. If the operator put LibreOffice
    // somewhere else, they set LIBREOFFICE_PATH.
    return "C:\\Program Files\\LibreOffice\\program\\soffice.exe";
  }
  // Linux / macOS: rely on PATH. Production Docker images should install
  // libreoffice and expose `soffice` on PATH.
  return "soffice";
}

/**
 * Convert a DOCX byte buffer to a PDF byte buffer using LibreOffice headless.
 * Throws a descriptive Error on conversion failure so callers can log a clear
 * message — the email-delivery code path treats a PDF failure as a soft fall-
 * back (deliver the DOCX) rather than failing the whole sign request.
 */
export async function convertDocxToPdf(
  docxBytes: Buffer | Uint8Array,
  options: ConvertOptions = {}
): Promise<Buffer> {
  const sofficeBin = resolveSofficeBin();
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;

  const workDir = await mkdtemp(join(tmpdir(), "aca-pdf-"));
  const profileDir = join(workDir, "profile");
  const inputPath = join(workDir, "input.docx");
  const outputPath = join(workDir, "input.pdf");

  try {
    await writeFile(inputPath, docxBytes);

    await new Promise<void>((resolve, reject) => {
      const args = [
        // Per-invocation profile — avoids the global ~/.config/libreoffice lock
        // that breaks concurrent conversions when soffice is used as a service.
        `-env:UserInstallation=${pathToFileURL(profileDir).href}`,
        "--headless",
        "--nologo",
        "--nofirststartwizard",
        "--norestore",
        "--convert-to", "pdf",
        "--outdir", workDir,
        inputPath,
      ];
      const child = spawn(sofficeBin, args, { stdio: ["ignore", "pipe", "pipe"] });

      // Collect stderr so a failure produces a useful log line rather than
      // a bare exit-code number.
      let stderr = "";
      child.stderr?.on("data", (chunk: Buffer) => { stderr += chunk.toString(); });

      const timer = setTimeout(() => {
        child.kill("SIGKILL");
        reject(new Error(`LibreOffice conversion timed out after ${timeoutMs}ms`));
      }, timeoutMs);

      child.on("error", (err) => {
        clearTimeout(timer);
        // ENOENT here means soffice isn't installed or LIBREOFFICE_PATH is wrong.
        if ((err as NodeJS.ErrnoException).code === "ENOENT") {
          reject(new Error(
            `LibreOffice binary not found at "${sofficeBin}". ` +
            `Install libreoffice on the host or set LIBREOFFICE_PATH.`
          ));
          return;
        }
        reject(err);
      });

      child.on("exit", (code, signal) => {
        clearTimeout(timer);
        if (signal === "SIGKILL") return; // timer path already rejected
        if (code === 0) resolve();
        else reject(new Error(
          `LibreOffice exited with code ${code}${stderr ? `: ${stderr.trim()}` : ""}`
        ));
      });
    });

    return await readFile(outputPath);
  } finally {
    // Best-effort cleanup. If rm fails (e.g. soffice still has a file handle
    // on Windows after a timeout), leave the temp dir to be reaped by the OS.
    await rm(workDir, { recursive: true, force: true }).catch(() => {});
  }
}
