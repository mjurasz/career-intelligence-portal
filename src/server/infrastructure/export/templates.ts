export type TemplateId = "classic" | "compact";
export const TEMPLATES: Record<TemplateId, { margin: number; nameSize: number; headingSize: number; bodySize: number; lineGap: number; sectionGap: number; accent: string; docxBody: number }> = {
  classic: { margin: 50, nameSize: 20, headingSize: 11, bodySize: 10, lineGap: 1.5, sectionGap: 0.6, accent: "#1f3a5f", docxBody: 21 },
  compact: { margin: 38, nameSize: 17, headingSize: 10, bodySize: 9, lineGap: 0.8, sectionGap: 0.4, accent: "#222222", docxBody: 19 },
};
