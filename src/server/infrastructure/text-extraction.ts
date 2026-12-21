/** Text extraction from uploaded career documents. Originals are stored untouched. */
import mammoth from "mammoth";
import { extractText, getDocumentProxy } from "unpdf";

export const SUPPORTED_MIME: Record<string, string> = {
  "application/pdf": "pdf",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "docx",
  "text/plain": "txt",
  "text/markdown": "md",
  "text/x-markdown": "md",
};

export const MAX_UPLOAD_BYTES = 8 * 1024 * 1024;

export function detectKind(filename: string, mime: string): "pdf" | "docx" | "txt" | "md" | null {
  const ext = filename.toLowerCase().split(".").pop() ?? "";
  if (ext === "pdf" || mime === "application/pdf") return "pdf";
  if (ext === "docx" || SUPPORTED_MIME[mime] === "docx") return "docx";
  if (ext === "md" || ext === "markdown" || SUPPORTED_MIME[mime] === "md") return "md";
  if (ext === "txt" || mime === "text/plain") return "txt";
  return null;
}

function assertMagic(kind: string, buf: Buffer) {
  if (kind === "pdf" && buf.subarray(0, 5).toString("latin1") !== "%PDF-") throw new Error("File is not a valid PDF");
  if (kind === "docx" && !(buf[0] === 0x50 && buf[1] === 0x4b)) throw new Error("File is not a valid DOCX");
}

export async function extractDocumentText(filename: string, mime: string, buf: Buffer): Promise<{ kind: string; text: string }> {
  if (buf.byteLength > MAX_UPLOAD_BYTES) throw new Error("File exceeds 8 MB limit");
  const kind = detectKind(filename, mime);
  if (!kind) throw new Error("Unsupported file type. Use PDF, DOCX, TXT or Markdown.");
  assertMagic(kind, buf);
  let text = "";
  if (kind === "pdf") {
    const pdf = await getDocumentProxy(new Uint8Array(buf));
    const out = await extractText(pdf, { mergePages: true });
    text = Array.isArray(out.text) ? out.text.join("\n") : out.text;
  } else if (kind === "docx") {
    const out = await mammoth.extractRawText({ buffer: buf });
    text = out.value;
  } else {
    text = buf.toString("utf8");
  }
  text = text.replace(/\r\n/g, "\n").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
  if (text.length < 50) throw new Error("Could not extract text from the document (is it a scanned image? OCR is not supported in the MVP)");
  return { kind, text };
}
