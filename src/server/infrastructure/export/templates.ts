export type TemplateId = "classic" | "compact";

export interface Template {
  /** PDF page margin in points. */
  margin: number;
  nameSize: number;
  headlineSize: number;
  headingSize: number;
  bodySize: number;
  smallSize: number;
  lineGap: number;
  /** Space before a section heading, in points. */
  sectionGap: number;
  /** Space before an item (job, degree), in points. */
  itemGap: number;
  accent: string;
  text: string;
  muted: string;
  rule: string;
  /** DOCX body size in half-points. */
  docxBody: number;
}

export const TEMPLATES: Record<TemplateId, Template> = {
  classic: { margin: 52, nameSize: 24, headlineSize: 11.5, headingSize: 9.5, bodySize: 10, smallSize: 8.8, lineGap: 2.2, sectionGap: 16, itemGap: 9, accent: "#1f4e79", text: "#1f2328", muted: "#5b6470", rule: "#d0d7de", docxBody: 21 },
  compact: { margin: 40, nameSize: 20, headlineSize: 10.5, headingSize: 9, bodySize: 9.2, smallSize: 8.2, lineGap: 1.4, sectionGap: 11, itemGap: 6, accent: "#2b2b2b", text: "#1f2328", muted: "#5b6470", rule: "#d0d7de", docxBody: 19 },
};
