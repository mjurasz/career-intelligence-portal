/**
 * DOCX rendering of a CV with the same structure as the PDF: real Word styles (Title, Heading 1),
 * a right tab stop for dates, Word bullet numbering with hanging indent, inline skill rows.
 * Single column, no tables or text boxes, so ATS parsers read it in order.
 */
import { AlignmentType, BorderStyle, Document, HeadingLevel, LevelFormat, Packer, Paragraph, TabStopType, TextRun } from "docx";
import type { CvDocument, CvItem, CvSection } from "@/server/domain/types";
import { TEMPLATES, type Template, type TemplateId } from "./templates";
import { contactParts, dateRange, inlineRows, isInlineSection, isOpenEnded, subline } from "./layout";

const hex = (c: string) => c.replace("#", "");
// A4 width 11906 twips minus 2 × 1000 margins
const MARGIN = 1000;
const CONTENT_WIDTH = 11906 - 2 * MARGIN;

export async function renderDocx(cv: CvDocument, templateId: TemplateId = "classic"): Promise<Buffer> {
  const t = TEMPLATES[templateId] ?? TEMPLATES.classic;
  const body = t.docxBody;
  const children: Paragraph[] = [];

  children.push(new Paragraph({ heading: HeadingLevel.TITLE, spacing: { after: 40 }, children: [new TextRun({ text: cv.header.fullName })] }));
  if (cv.header.headline) children.push(new Paragraph({ spacing: { after: 60 }, children: [new TextRun({ text: cv.header.headline, size: body + 3, color: hex(t.accent) })] }));
  const parts = contactParts(cv.header.contactLine);
  if (parts.length) children.push(new Paragraph({ spacing: { after: 60 }, children: [new TextRun({ text: parts.join("   ·   "), size: body - 3, color: hex(t.muted) })] }));
  children.push(new Paragraph({ spacing: { after: 80 }, border: { bottom: { style: BorderStyle.SINGLE, size: 10, color: hex(t.accent), space: 1 } }, children: [] }));

  for (const s of cv.sections) children.push(...section(cv, s, t));

  const doc = new Document({
    creator: "Career Intelligence Portal",
    title: `CV – ${cv.header.fullName}`,
    styles: {
      default: { document: { run: { font: "Calibri", size: body, color: hex(t.text) }, paragraph: { spacing: { line: 264 } } } },
      paragraphStyles: [
        { id: "Title", name: "Title", basedOn: "Normal", next: "Normal", run: { size: Math.round(t.nameSize * 2.1), bold: true, color: hex(t.text) } },
        { id: "Heading1", name: "Heading 1", basedOn: "Normal", next: "Normal", quickFormat: true, run: { size: body - 1, bold: true, color: hex(t.accent), characterSpacing: 24 }, paragraph: { spacing: { before: 280, after: 100 }, keepNext: true, border: { bottom: { style: BorderStyle.SINGLE, size: 4, color: hex(t.rule), space: 2 } } } },
      ],
    },
    numbering: {
      config: [{ reference: "cv-bullets", levels: [{ level: 0, format: LevelFormat.BULLET, text: "•", alignment: AlignmentType.LEFT, style: { paragraph: { indent: { left: 300, hanging: 220 } }, run: { color: hex(t.accent) } } }] }],
    },
    sections: [{ properties: { page: { size: { width: 11906, height: 16838 }, margin: { top: MARGIN, bottom: MARGIN, left: MARGIN, right: MARGIN } } }, children }],
  });
  return Packer.toBuffer(doc);
}

function section(cv: CvDocument, s: CvSection, t: Template): Paragraph[] {
  const out: Paragraph[] = [new Paragraph({ heading: HeadingLevel.HEADING_1, children: [new TextRun({ text: s.title.toUpperCase() })] })];
  if (isInlineSection(s)) {
    for (const row of inlineRows(s)) {
      out.push(new Paragraph({ spacing: { after: 40 }, children: [...(row.label ? [new TextRun({ text: `${row.label}: `, bold: true })] : []), new TextRun({ text: row.value })] }));
    }
    return out;
  }
  if (s.text) out.push(new Paragraph({ spacing: { after: 60 }, children: [new TextRun({ text: s.text })] }));
  s.items.forEach((i, idx) => out.push(...item(cv, s, i, idx, t)));
  return out;
}

function item(cv: CvDocument, s: CvSection, i: CvItem, idx: number, t: Template): Paragraph[] {
  const out: Paragraph[] = [];
  const dates = dateRange(i, cv.language, isOpenEnded(s));
  const title = i.title?.trim() || i.organization?.trim() || "";
  const sub = i.title?.trim() ? subline(i) : i.location ?? "";
  const hasMore = Boolean(sub || i.text || i.bullets.length);
  if (title || dates) {
    out.push(
      new Paragraph({
        spacing: { before: idx > 0 ? 160 : 40, after: 0 },
        keepNext: hasMore,
        tabStops: [{ type: TabStopType.RIGHT, position: CONTENT_WIDTH }],
        children: [new TextRun({ text: title, bold: true, size: t.docxBody + 1 }), ...(dates ? [new TextRun({ text: `\t${dates}`, size: t.docxBody - 3, color: hex(t.muted) })] : [])],
      }),
    );
  }
  if (sub) out.push(new Paragraph({ spacing: { after: 40 }, keepNext: Boolean(i.text || i.bullets.length), children: [new TextRun({ text: sub, size: t.docxBody - 2, color: hex(t.accent) })] }));
  if (i.text) out.push(new Paragraph({ spacing: { after: 40 }, children: [new TextRun({ text: i.text })] }));
  for (const b of i.bullets) out.push(new Paragraph({ numbering: { reference: "cv-bullets", level: 0 }, spacing: { after: 30 }, children: [new TextRun({ text: b.text })] }));
  return out;
}
