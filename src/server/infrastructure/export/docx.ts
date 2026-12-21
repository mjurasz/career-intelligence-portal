/** ATS-friendly DOCX rendering with real Word headings and bullet lists. */
import { AlignmentType, BorderStyle, Document, HeadingLevel, Packer, Paragraph, TextRun } from "docx";
import type { CvDocument } from "@/server/domain/types";
import { TEMPLATES, type TemplateId } from "./templates";

export async function renderDocx(cv: CvDocument, templateId: TemplateId = "classic"): Promise<Buffer> {
  const t = TEMPLATES[templateId] ?? TEMPLATES.classic;
  const present = cv.language === "pl" ? "obecnie" : "present";
  const children: Paragraph[] = [
    new Paragraph({ heading: HeadingLevel.TITLE, children: [new TextRun({ text: cv.header.fullName, bold: true })] }),
  ];
  if (cv.header.headline) children.push(new Paragraph({ children: [new TextRun({ text: cv.header.headline, size: t.docxBody + 2 })] }));
  if (cv.header.contactLine) children.push(new Paragraph({ children: [new TextRun({ text: cv.header.contactLine, size: t.docxBody - 2, color: "555555" })] }));

  for (const s of cv.sections) {
    children.push(new Paragraph({ heading: HeadingLevel.HEADING_1, spacing: { before: 240, after: 80 }, border: { bottom: { style: BorderStyle.SINGLE, size: 4, color: "CCCCCC", space: 2 } }, children: [new TextRun({ text: s.title.toUpperCase(), bold: true, color: t.accent.replace("#", "") })] }));
    if (s.text) children.push(new Paragraph({ children: [new TextRun({ text: s.text, size: t.docxBody })] }));
    for (const i of s.items) {
      const head = [i.title, i.organization].filter(Boolean).join(" — ");
      const dates = [i.startDate, i.endDate ?? (i.startDate ? present : null)].filter(Boolean).join(" – ");
      if (head || dates) {
        children.push(new Paragraph({ spacing: { before: 120 }, alignment: AlignmentType.LEFT, children: [new TextRun({ text: head, bold: true, size: t.docxBody + 1 }), ...(dates ? [new TextRun({ text: `   ${dates}${i.location ? ` · ${i.location}` : ""}`, size: t.docxBody, color: "555555" })] : [])] }));
      }
      if (i.text) children.push(new Paragraph({ children: [new TextRun({ text: i.text, size: t.docxBody })] }));
      for (const b of i.bullets) children.push(new Paragraph({ bullet: { level: 0 }, children: [new TextRun({ text: b.text, size: t.docxBody })] }));
    }
  }
  const doc = new Document({ creator: "Career Intelligence Portal", title: `CV – ${cv.header.fullName}`, styles: { default: { document: { run: { font: "Calibri" } } } }, sections: [{ children }] });
  return Packer.toBuffer(doc);
}
