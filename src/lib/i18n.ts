/** Minimal i18n: Polish and English dictionaries, locale from cookie. */
export type Locale = "pl" | "en";
export const LOCALES: Locale[] = ["pl", "en"];

const en = {
  appName: "Career Intelligence",
  nav: { dashboard: "Dashboard", board: "Job board", questions: "Questions", profile: "Career profile", insights: "Career intelligence", sources: "Job sources", preferences: "Search preferences", ai: "AI configuration", logs: "Logs & monitoring", settings: "Settings" },
  columns: { new: "New", pending_review: "Pending review", accepted: "Accepted", applied: "Applied", rejected: "Rejected" },
  columnHints: { new: "Waiting for AI analysis", pending_review: "Analysed – your decision", accepted: "CV tailoring starts automatically", applied: "Offers you applied to – full ad text is kept", rejected: "Reasons improve recommendations" },
  common: { save: "Save", cancel: "Cancel", delete: "Delete", search: "Search", loading: "Loading…", empty: "Nothing here yet", run: "Run now", edit: "Edit", add: "Add", close: "Close", confirm: "Confirm", reject: "Reject", refine: "Refine", skip: "Skip", open: "Open", export: "Export", saved: "Saved", error: "Something went wrong", demo: "DEMO DATA", logout: "Log out", yes: "Yes", no: "No" },
  board: { notAnalysed: "Not analysed",  importOffer: "Add offer", filter: "Filter offers…", minScore: "Min. score", sort: "Sort", sortScore: "Best match", sortDetected: "Newest", sortPublished: "Published", sortSalary: "Salary", showFiltered: "Show filtered-out", rejectTitle: "Why are you rejecting this offer?", rejectNote: "Optional note", missing: "to confirm", cv: "CV", explore: "Explore", expired: "Expired", reposted: "Reposted", sources: "sources" },
  cvStatus: { none: "—", queued: "CV queued", generating: "Generating CV…", ready: "CV ready", failed: "CV failed" },
  analysis: { pending: "Waiting", filtered_out: "Filtered out", analyzing: "Analysing…", done: "Analysed", failed: "Analysis failed", skipped_budget: "Skipped (AI budget/config)" },
  gap: { fully_matched: "Fully matched", partially_matched: "Partially matched", transferable: "Transferable skill", missing_in_cv: "Missing in CV", confirmation_required: "Confirmation required", actual_gap: "Actual skill gap" },
  dims: { technical: "Technical fit", experience: "Experience fit", seniority: "Seniority fit", business: "Business & industry fit", preferences: "Employment preferences fit", overall: "Overall fit", confidence: "Assessment confidence" },
  skillStatus: { confirmed: "Confirmed", document: "From documents", inferred: "Inferred by AI", unconfirmed: "Unconfirmed", rejected: "Not possessed" },
  reasons: { salary_too_low: "Salary too low", location: "Location", work_model: "Work model", seniority_too_low: "Too junior (regression)", seniority_too_high: "Too senior", role_not_interesting: "Role not interesting", industry: "Industry", company: "Company", contract_type: "Contract type", skills_mismatch: "Skills mismatch", duplicate: "Duplicate", other: "Other" },
  sampleCaveat: "Statistics describe offers collected from your configured sources only – a sample, not the whole labour market.",
};

const pl: typeof en = {
  appName: "Career Intelligence",
  nav: { dashboard: "Pulpit", board: "Tablica ofert", questions: "Pytania", profile: "Profil kariery", insights: "Analityka kariery", sources: "Źródła ofert", preferences: "Preferencje", ai: "Konfiguracja AI", logs: "Logi i monitoring", settings: "Ustawienia" },
  columns: { new: "Nowe", pending_review: "Oczekujące na decyzję", accepted: "Zaakceptowane", applied: "Zaaplikowane", rejected: "Odrzucone" },
  columnHints: { new: "Czekają na analizę AI", pending_review: "Przeanalizowane – Twoja decyzja", accepted: "Dopasowanie CV startuje automatycznie", applied: "Wysłane aplikacje – zachowana pełna treść oferty", rejected: "Powody poprawiają rekomendacje" },
  common: { save: "Zapisz", cancel: "Anuluj", delete: "Usuń", search: "Szukaj", loading: "Ładowanie…", empty: "Brak danych", run: "Uruchom teraz", edit: "Edytuj", add: "Dodaj", close: "Zamknij", confirm: "Potwierdź", reject: "Odrzuć", refine: "Doprecyzuj", skip: "Pomiń", open: "Otwórz", export: "Eksport", saved: "Zapisano", error: "Coś poszło nie tak", demo: "DANE DEMO", logout: "Wyloguj", yes: "Tak", no: "Nie" },
  board: { notAnalysed: "Do analizy",  importOffer: "Dodaj ofertę", filter: "Filtruj oferty…", minScore: "Min. ocena", sort: "Sortuj", sortScore: "Najlepsze dopasowanie", sortDetected: "Najnowsze", sortPublished: "Data publikacji", sortSalary: "Wynagrodzenie", showFiltered: "Pokaż odfiltrowane", rejectTitle: "Dlaczego odrzucasz tę ofertę?", rejectNote: "Notatka (opcjonalnie)", missing: "do potwierdzenia", cv: "CV", explore: "Eksploracja", expired: "Wygasła", reposted: "Ponownie opublikowana", sources: "źródła" },
  cvStatus: { none: "—", queued: "CV w kolejce", generating: "Generowanie CV…", ready: "CV gotowe", failed: "Błąd CV" },
  analysis: { pending: "Oczekuje", filtered_out: "Odfiltrowana", analyzing: "Analiza…", done: "Przeanalizowana", failed: "Błąd analizy", skipped_budget: "Pominięta (budżet/konfiguracja AI)" },
  gap: { fully_matched: "Spełnione", partially_matched: "Częściowo spełnione", transferable: "Kompetencja transferowalna", missing_in_cv: "Brak w CV", confirmation_required: "Wymaga potwierdzenia", actual_gap: "Rzeczywista luka" },
  dims: { technical: "Dopasowanie techniczne", experience: "Doświadczenie", seniority: "Poziom stanowiska", business: "Biznes i branża", preferences: "Preferencje zatrudnienia", overall: "Ocena ogólna", confidence: "Pewność oceny" },
  skillStatus: { confirmed: "Potwierdzona", document: "Z dokumentów", inferred: "Wnioskowana przez AI", unconfirmed: "Niepotwierdzona", rejected: "Nieposiadana" },
  reasons: { salary_too_low: "Za niskie wynagrodzenie", location: "Lokalizacja", work_model: "Model pracy", seniority_too_low: "Za niski poziom (regres)", seniority_too_high: "Za wysoki poziom", role_not_interesting: "Nieciekawa rola", industry: "Branża", company: "Firma", contract_type: "Rodzaj umowy", skills_mismatch: "Niedopasowanie kompetencji", duplicate: "Duplikat", other: "Inne" },
  sampleCaveat: "Statystyki dotyczą wyłącznie ofert zebranych ze skonfigurowanych źródeł – to próbka, a nie cały rynek pracy.",
};

export const DICTS = { en, pl };
export type Dict = typeof en;

export function getDict(locale: string | undefined): Dict {
  return locale === "en" ? en : pl;
}
