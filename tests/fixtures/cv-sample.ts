/** Fictional CV used to test and preview the export templates (not a real person). */
import type { CvDocument } from "@/server/domain/types";

export const sampleCv: CvDocument = {
  language: "pl",
  header: { fullName: "Anna Przykładowa", headline: "Senior IT Project Manager · Bankowość i telekomunikacja", contactLine: "anna.przykladowa@example.com | +48 600 000 000 | Warszawa | linkedin.com/in/przyklad" },
  sections: [
    { id: "s1", type: "summary", title: "Podsumowanie", text: "Kierowniczka projektów IT z 11-letnim doświadczeniem w bankowości i telekomunikacji. Łączę zarządzanie dostarczaniem z analizą biznesową; prowadziłam programy integracyjne dla zespołów rozproszonych w trzech krajach.", items: [] },
    {
      id: "s2", type: "experience", title: "Doświadczenie zawodowe", items: [
        { id: "e1", title: "Senior IT Project Manager", organization: "Przykładowy Bank S.A.", location: "Warszawa", startDate: "2019-02", endDate: null, text: null, bullets: [
          { id: "e1b1", text: "Prowadziłam program integracji systemu core-banking obejmujący 4 zespoły deweloperskie i 2 dostawców zewnętrznych." },
          { id: "e1b2", text: "Wprowadziłam Scrum i kwartalne planowanie dla 25 inżynierów; skróciłam cykl wydań z 8 do 3 tygodni." },
          { id: "e1b3", text: "Koordynowałam przeglądy bezpieczeństwa i zgodności (KNF, RODO) z działami compliance i ryzyka." },
        ] },
        { id: "e2", title: "Business Analyst / Product Owner", organization: "Przykładowy Telekom Sp. z o.o.", location: "Kraków", startDate: "2015-06", endDate: "2019-01", text: null, bullets: [
          { id: "e2b1", text: "Zbierałam i dokumentowałam wymagania dla systemów billingowych obsługujących 3 mln klientów." },
          { id: "e2b2", text: "Przygotowywałam scenariusze UAT razem z interesariuszami biznesowymi." },
        ] },
        { id: "e3", title: "Młodsza analityczka systemów", organization: "Software House Demo", location: null, startDate: "2013-09", endDate: "2015-05", text: "Wsparcie analityczne projektów dla sektora publicznego.", bullets: [] },
      ],
    },
    { id: "s3", type: "skills", title: "Umiejętności", text: null, items: [
      { id: "k1", title: "Zarządzanie", bullets: [{ id: "k1a", text: "Scrum" }, { id: "k1b", text: "PRINCE2" }, { id: "k1c", text: "Zarządzanie interesariuszami" }, { id: "k1d", text: "Zarządzanie dostawcami" }] },
      { id: "k2", title: "Narzędzia", bullets: [{ id: "k2a", text: "Jira" }, { id: "k2b", text: "Confluence" }, { id: "k2c", text: "SQL" }, { id: "k2d", text: "Power BI" }] },
    ] },
    { id: "s4", type: "education", title: "Wykształcenie", items: [
      { id: "ed1", title: "Magister, Informatyka i ekonometria", organization: "Uniwersytet Przykładowy", startDate: "2008", endDate: "2013", bullets: [] },
    ] },
    { id: "s5", type: "certifications", title: "Certyfikaty", items: [
      { id: "c1", title: "PRINCE2 Practitioner", organization: "AXELOS", startDate: "2020", endDate: "2020", bullets: [] },
      { id: "c2", title: "Professional Scrum Master I", organization: "Scrum.org", startDate: "2018", endDate: "2018", bullets: [] },
    ] },
    { id: "s6", type: "languages", title: "Języki", text: "Polski – ojczysty; Angielski – C1; Niemiecki – B1", items: [] },
  ],
};
