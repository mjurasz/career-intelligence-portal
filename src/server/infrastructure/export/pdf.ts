/**
 * PDF rendering of a CV: text-based, single column (ATS-friendly), with a clear visual hierarchy –
 * name and headline, contact row, section headings with a rule, item title with right-aligned dates,
 * organization line, hanging-indent bullets, inline skill/language rows, page numbers.
 * Fonts: Inter (OFL, full Polish coverage); DejaVu Sans as a fallback.
 */
import PDFDocument from "pdfkit";
import { existsSync } from "node:fs";
import path from "node:path";
import type { CvDocument, CvItem, CvSection } from "@/server/domain/types";
import { TEMPLATES, type Template, type TemplateId } from "./templates";
import { contactParts, dateRange, inlineRows, isInlineSection, isOpenEnded, subline } from "./layout";

// Resolved at runtime from the working directory (not via the bundler, which cannot load .ttf).
const NM = path.join(process.cwd(), "node_modules");
const FONT_SETS = [
  {
    regular: path.join(NM, "@expo-google-fonts/inter/400Regular/Inter_400Regular.ttf"),
    medium: path.join(NM, "@expo-google-fonts/inter/500Medium/Inter_500Medium.ttf"),
    bold: path.join(NM, "@expo-google-fonts/inter/600SemiBold/Inter_600SemiBold.ttf"),
    italic: path.join(NM, "@expo-google-fonts/inter/400Regular_Italic/Inter_400Regular_Italic.ttf"),
  },
  ...[process.env.CIP_FONT_DIR, path.join(NM, "dejavu-fonts-ttf", "ttf")].filter(Boolean).map((dir) => ({
    regular: path.join(dir!, "DejaVuSans.ttf"),
    medium: path.join(dir!, "DejaVuSans.ttf"),
    bold: path.join(dir!, "DejaVuSans-Bold.ttf"),
    italic: path.join(dir!, "DejaVuSans-Oblique.ttf"),
  })),
];
function fonts() {
  const set = FONT_SETS.find((s) => Object.values(s).every((p) => existsSync(p)));
  if (!set) throw new Error("No CV fonts found – install dependencies or set CIP_FONT_DIR");
  return set;
}

type Doc = PDFKit.PDFDocument;

export async function renderPdf(cv: CvDocument, templateId: TemplateId = "classic"): Promise<Buffer> {
  const t = TEMPLATES[templateId] ?? TEMPLATES.classic;
  const footer = 18;
  const doc = new PDFDocument({ size: "A4", bufferPages: true, margins: { top: t.margin, bottom: t.margin + footer, left: t.margin, right: t.margin }, info: { Title: `CV – ${cv.header.fullName}`, Author: cv.header.fullName, Creator: "Career Intelligence Portal" } });
  const f = fonts();
  doc.registerFont("regular", f.regular);
  doc.registerFont("medium", f.medium);
  doc.registerFont("bold", f.bold);
  doc.registerFont("italic", f.italic);
  const chunks: Buffer[] = [];
  doc.on("data", (c: Buffer) => chunks.push(c));
  const done = new Promise<Buffer>((resolve) => doc.on("end", () => resolve(Buffer.concat(chunks))));

  const x0 = t.margin;
  const W = doc.page.width - 2 * t.margin;
  const bottom = () => doc.page.height - doc.page.margins.bottom;
  const ensure = (h: number) => {
    if (doc.y + h > bottom()) doc.addPage();
  };
  const height = (font: string, size: number, text: string, width = W) => doc.font(font).fontSize(size).heightOfString(text, { width, lineGap: t.lineGap });

  header(doc, cv, t, x0, W);
  for (const s of cv.sections) section(doc, cv, s, t, x0, W, ensure, height);

  // Page numbers (only when there is more than one page)
  const range = doc.bufferedPageRange();
  if (range.count > 1) {
    for (let i = 0; i < range.count; i++) {
      doc.switchToPage(range.start + i);
      const y = doc.page.height - t.margin;
      doc.page.margins.bottom = 0;
      doc.font("regular").fontSize(t.smallSize - 0.6).fillColor(t.muted).text(`${cv.header.fullName}  ·  ${i + 1}/${range.count}`, x0, y, { width: W, align: "right", lineBreak: false });
    }
  }
  doc.end();
  return done;
}

function header(doc: Doc, cv: CvDocument, t: Template, x0: number, W: number) {
  doc.font("bold").fontSize(t.nameSize).fillColor(t.text).text(cv.header.fullName, x0, doc.y, { width: W });
  if (cv.header.headline) {
    doc.moveDown(0.15).font("medium").fontSize(t.headlineSize).fillColor(t.accent).text(cv.header.headline, { width: W });
  }
  const parts = contactParts(cv.header.contactLine);
  if (parts.length) {
    doc.moveDown(0.35).font("regular").fontSize(t.smallSize).fillColor(t.muted).text(parts.join("   ·   "), { width: W, lineGap: 1.5 });
  }
  const y = doc.y + 8;
  doc.moveTo(x0, y).lineTo(x0 + W, y).lineWidth(1.2).strokeColor(t.accent).stroke();
  doc.y = y + 2;
}

function section(
  doc: Doc,
  cv: CvDocument,
  s: CvSection,
  t: Template,
  x0: number,
  W: number,
  ensure: (h: number) => void,
  height: (font: string, size: number, text: string, width?: number) => number,
) {
  // Keep the heading with at least the first lines of content.
  const firstItem = s.items[0];
  const firstH = s.text ? height("regular", t.bodySize, s.text.split(/(?<=[.!?])\s/)[0]) : firstItem ? height("bold", t.bodySize + 0.5, firstItem.title ?? "x") * 2 : 0;
  ensure(t.sectionGap + t.headingSize + 10 + Math.min(firstH, 60));
  doc.y += t.sectionGap;
  doc.font("bold").fontSize(t.headingSize).fillColor(t.accent).text(s.title.toUpperCase(), x0, doc.y, { width: W, characterSpacing: 1.1 });
  const ry = doc.y + 2.5;
  doc.moveTo(x0, ry).lineTo(x0 + W, ry).lineWidth(0.6).strokeColor(t.rule).stroke();
  doc.y = ry + 6;

  if (isInlineSection(s)) {
    for (const row of inlineRows(s)) {
      const text = row.label ? `${row.label}: ${row.value}` : row.value;
      ensure(height("regular", t.bodySize, text));
      doc.fillColor(t.text);
      if (row.label) doc.font("bold").fontSize(t.bodySize).text(`${row.label}: `, x0, doc.y, { width: W, continued: true, lineGap: t.lineGap });
      doc.font("regular").fontSize(t.bodySize).text(row.value, row.label ? undefined : x0, row.label ? undefined : doc.y, { width: W, lineGap: t.lineGap });
      doc.y += 2;
    }
    return;
  }

  if (s.text) {
    ensure(height("regular", t.bodySize, s.text));
    doc.font("regular").fontSize(t.bodySize).fillColor(t.text).text(s.text, x0, doc.y, { width: W, lineGap: t.lineGap, align: "left" });
  }
  s.items.forEach((i, idx) => item(doc, cv, s, i, idx, t, x0, W, ensure, height));
}

function item(
  doc: Doc,
  cv: CvDocument,
  s: CvSection,
  i: CvItem,
  idx: number,
  t: Template,
  x0: number,
  W: number,
  ensure: (h: number) => void,
  height: (font: string, size: number, text: string, width?: number) => number,
) {
  const dates = dateRange(i, cv.language, isOpenEnded(s));
  const title = i.title?.trim() || i.organization?.trim() || "";
  const sub = i.title?.trim() ? subline(i) : i.location ?? "";
  doc.font("regular").fontSize(t.smallSize);
  const dateW = dates ? doc.widthOfString(dates) + 2 : 0;
  const titleW = W - (dateW ? dateW + 14 : 0);
  const firstBullet = i.bullets[0]?.text ?? i.text ?? "";
  const need = (title ? height("bold", t.bodySize + 0.6, title, titleW) : 0) + (sub ? t.smallSize + 6 : 0) + (firstBullet ? height("regular", t.bodySize, firstBullet, W - 12) : 0);
  ensure((idx > 0 ? t.itemGap : 2) + need);
  doc.y += idx > 0 ? t.itemGap : 2;

  if (title || dates) {
    const y = doc.y;
    if (dates) doc.font("regular").fontSize(t.smallSize).fillColor(t.muted).text(dates, x0, y + 1.2, { width: W, align: "right", lineBreak: false });
    doc.font("bold").fontSize(t.bodySize + 0.6).fillColor(t.text).text(title, x0, y, { width: titleW, lineGap: 1 });
  }
  if (sub) doc.font("medium").fontSize(t.smallSize + 0.2).fillColor(t.accent).text(sub, x0, doc.y + 0.5, { width: W });
  if (i.text) {
    doc.y += 2;
    ensure(height("regular", t.bodySize, i.text));
    doc.font("regular").fontSize(t.bodySize).fillColor(t.text).text(i.text, x0, doc.y, { width: W, lineGap: t.lineGap });
  }
  if (i.bullets.length) doc.y += 3;
  for (const b of i.bullets) {
    const h = height("regular", t.bodySize, b.text, W - 12);
    ensure(h);
    const y = doc.y;
    doc.font("regular").fontSize(t.bodySize).fillColor(t.accent).text("•", x0 + 2, y, { width: 10, lineBreak: false });
    doc.font("regular").fontSize(t.bodySize).fillColor(t.text).text(b.text, x0 + 12, y, { width: W - 12, lineGap: t.lineGap });
    doc.y += 1.5;
  }
}
