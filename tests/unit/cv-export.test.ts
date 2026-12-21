import { describe, expect, it } from "vitest";
import { renderPdf } from "@/server/infrastructure/export/pdf";
import { renderDocx } from "@/server/infrastructure/export/docx";
import { contactParts, dateRange, formatCvDate, inlineRows } from "@/server/infrastructure/export/layout";
import { sampleCv } from "../fixtures/cv-sample";

describe("CV layout helpers", () => {
  it("formats dates per language", () => {
    expect(formatCvDate("2019-02", "pl")).toBe("lut 2019");
    expect(formatCvDate("2019-02", "en")).toBe("Feb 2019");
    expect(formatCvDate("2019", "pl")).toBe("2019");
    expect(formatCvDate("wiosna 2019", "pl")).toBe("wiosna 2019");
  });
  it("builds date ranges", () => {
    expect(dateRange({ id: "a", startDate: "2019-02", endDate: null, bullets: [] }, "pl", true)).toBe("lut 2019 – obecnie");
    expect(dateRange({ id: "a", startDate: "2020", endDate: "2020", bullets: [] }, "en", false)).toBe("2020");
    expect(dateRange({ id: "a", startDate: "2020", endDate: null, bullets: [] }, "en", false)).toBe("2020");
  });
  it("splits contact lines", () => {
    expect(contactParts("a@b.pl | +48 600 | Warszawa")).toEqual(["a@b.pl", "+48 600", "Warszawa"]);
    expect(contactParts("a@b.pl • Kraków")).toEqual(["a@b.pl", "Kraków"]);
  });
  it("groups skill rows: labelled items keep a label, single skills are joined", () => {
    const rows = inlineRows({ id: "s", type: "skills", title: "Skills", items: [{ id: "1", title: "Tools", bullets: [{ id: "a", text: "Jira" }, { id: "b", text: "SQL" }] }, { id: "2", title: "Scrum", bullets: [] }, { id: "3", title: "PRINCE2", bullets: [] }] });
    expect(rows).toEqual([{ label: "Tools", value: "Jira · SQL" }, { label: null, value: "Scrum · PRINCE2" }]);
  });
});

describe("CV export", () => {
  it("renders a PDF for both templates", async () => {
    for (const t of ["classic", "compact"] as const) {
      const pdf = await renderPdf(sampleCv, t);
      expect(pdf.subarray(0, 5).toString()).toBe("%PDF-");
      expect(pdf.length).toBeGreaterThan(10_000);
    }
  });
  it("renders a DOCX", async () => {
    const docx = await renderDocx(sampleCv);
    expect(docx.subarray(0, 2).toString()).toBe("PK");
  });
});
