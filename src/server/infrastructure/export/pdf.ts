/** ATS-friendly PDF rendering (text-based, single column, embedded Unicode font for Polish characters). */
import PDFDocument from "pdfkit";
import { existsSync } from "node:fs";
import path from "node:path";
import type { CvDocument } from "@/server/domain/types";
import { TEMPLATES, type TemplateId } from "./templates";

// Resolved at runtime from the working directory (not via the bundler, which cannot load .ttf).
// The standalone build copies these files via outputFileTracingIncludes in next.config.ts.
const FONT_DIRS = [process.env.CIP_FONT_DIR, path.join(process.cwd(), "node_modules", "dejavu-fonts-ttf", "ttf")].filter(Boolean) as string[];
function fontPath(file: string) {
  for (const dir of FONT_DIRS) {
    const p = path.join(dir, file);
    if (existsSync(p)) return p;
  }
  throw new Error(`Font ${file} not found – install dependencies or set CIP_FONT_DIR`);
}

export async function renderPdf(cv: CvDocument, templateId: TemplateId = "classic"): Promise<Buffer> {
  const t = TEMPLATES[templateId] ?? TEMPLATES.classic;
  const doc = new PDFDocument({ size: "A4", margins: { top: t.margin, bottom: t.margin, left: t.margin, right: t.margin }, info: { Title: `CV – ${cv.header.fullName}`, Author: cv.header.fullName } });
  doc.registerFont("regular", fontPath("DejaVuSans.ttf"));
  doc.registerFont("bold", fontPath("DejaVuSans-Bold.ttf"));
  doc.registerFont("italic", fontPath("DejaVuSans-Oblique.ttf"));
  const chunks: Buffer[] = [];
  doc.on("data", (c: Buffer) => chunks.push(c));
  const done = new Promise<Buffer>((resolve) => doc.on("end", () => resolve(Buffer.concat(chunks))));

  doc.font("bold").fontSize(t.nameSize).fillColor("#111111").text(cv.header.fullName);
  if (cv.header.headline) doc.font("regular").fontSize(t.bodySize + 1).fillColor("#333333").text(cv.header.headline);
  if (cv.header.contactLine) doc.font("regular").fontSize(t.bodySize - 1).fillColor("#555555").text(cv.header.contactLine);
  doc.moveDown(0.6);

  const present = cv.language === "pl" ? "obecnie" : "present";
  for (const s of cv.sections) {
    doc.moveDown(t.sectionGap);
    doc.font("bold").fontSize(t.headingSize).fillColor(t.accent).text(s.title.toUpperCase());
    const y = doc.y + 1;
    doc.moveTo(doc.page.margins.left, y).lineTo(doc.page.width - doc.page.margins.right, y).lineWidth(0.5).strokeColor("#cccccc").stroke();
    doc.moveDown(0.3).fillColor("#111111");
    if (s.text) doc.font("regular").fontSize(t.bodySize).text(s.text, { align: "left", lineGap: t.lineGap });
    for (const i of s.items) {
      const head = [i.title, i.organization].filter(Boolean).join(" — ");
      const dates = [i.startDate, i.endDate ?? (i.startDate ? present : null)].filter(Boolean).join(" – ");
      if (head) {
        doc.moveDown(0.25).font("bold").fontSize(t.bodySize + 0.5).text(head, { continued: Boolean(dates) });
        if (dates) doc.font("regular").fillColor("#555555").text(`   ${dates}${i.location ? ` · ${i.location}` : ""}`).fillColor("#111111");
      }
      if (i.text) doc.font("regular").fontSize(t.bodySize).text(i.text, { lineGap: t.lineGap });
      for (const b of i.bullets) doc.font("regular").fontSize(t.bodySize).text(`•  ${b.text}`, { indent: 8, lineGap: t.lineGap });
    }
  }
  doc.end();
  return done;
}
