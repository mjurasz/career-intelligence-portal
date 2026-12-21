/** Synthetic payloads following each source's documented format (see README.md). */
export const adzunaPage = {
  count: 2,
  results: [
    {
      id: "4711",
      title: "Senior <strong>Solution Architect</strong>",
      description: "We are looking for a Solution Architect to design integration architecture. Hybrid work in Warszawa. B2B or UoP.",
      created: "2026-12-18T09:00:00Z",
      redirect_url: "https://www.adzuna.pl/details/4711",
      salary_min: 300000,
      salary_max: 360000,
      salary_is_predicted: "0",
      location: { display_name: "Warszawa, Mazowieckie", area: ["Polska", "Mazowieckie", "Warszawa"] },
      company: { display_name: "Example Bank S.A." },
      category: { label: "IT Jobs", tag: "it-jobs" },
    },
    {
      id: "4712",
      title: "IT Project Manager",
      description: "Remote project manager for ERP rollout.",
      created: "2026-12-17T09:00:00Z",
      redirect_url: "https://www.adzuna.pl/details/4712",
      location: { display_name: "Kraków" },
      company: { display_name: "Example Soft" },
    },
  ],
};

export const greenhouseBoard = {
  jobs: [
    {
      id: 900001,
      title: "Enterprise Architect",
      updated_at: "2026-12-10T10:00:00-05:00",
      first_published: "2026-12-01T10:00:00-05:00",
      absolute_url: "https://boards.greenhouse.io/example/jobs/900001",
      location: { name: "Remote - Poland" },
      content: "&lt;p&gt;Own the &lt;strong&gt;enterprise architecture&lt;/strong&gt; roadmap.&lt;/p&gt;&lt;ul&gt;&lt;li&gt;10+ years in IT&lt;/li&gt;&lt;/ul&gt;",
    },
  ],
  meta: { total: 1 },
};

export const leverPostings = [
  {
    id: "abc-123",
    text: "Technical Product Manager",
    hostedUrl: "https://jobs.lever.co/example/abc-123",
    createdAt: 1765000000000,
    descriptionPlain: "Drive the HR technology product roadmap.",
    lists: [{ text: "Requirements", content: "<li>Product management experience</li><li>SAP SuccessFactors</li>" }],
    additionalPlain: "B2B contract.",
    categories: { location: "Warsaw, Poland", commitment: "Full-time", team: "Product" },
    workplaceType: "hybrid",
    salaryRange: { min: 25000, max: 32000, currency: "PLN", interval: "per-month-salary" },
  },
];

export const rssFeed = `<?xml version="1.0"?>
<rss version="2.0"><channel><title>Example careers</title>
<item><title>Business Analyst (k/m)</title><link>https://careers.example.com/jobs/1</link><guid>job-1</guid>
<pubDate>Mon, 14 Dec 2026 10:00:00 GMT</pubDate><description><![CDATA[<p>Remote. Business analysis for capital markets systems.</p>]]></description></item>
</channel></rss>`;

export const atomFeed = `<?xml version="1.0" encoding="utf-8"?>
<feed xmlns="http://www.w3.org/2005/Atom"><title>Jobs</title>
<entry><title>Cloud Architect</title><link href="https://example.org/j/7"/><id>urn:job:7</id><updated>2026-12-12T10:00:00Z</updated><summary>Hybrid, Wrocław</summary></entry>
</feed>`;

export const jobPostingHtml = `<!doctype html><html><head><title>Offer</title>
<script type="application/ld+json">{"@context":"https://schema.org","@type":"JobPosting","title":"Architekt rozwiązań IT","description":"<p>Projektowanie architektury integracji systemów. Praca hybrydowa.</p>","datePosted":"2026-12-15","validThrough":"2027-01-15","employmentType":"FULL_TIME","hiringOrganization":{"@type":"Organization","name":"Przykładowa Firma Sp. z o.o.","logo":"https://example.pl/logo.png"},"jobLocation":{"@type":"Place","address":{"@type":"PostalAddress","addressLocality":"Gdańsk","addressCountry":"PL"}},"baseSalary":{"@type":"MonetaryAmount","currency":"PLN","value":{"@type":"QuantitativeValue","minValue":22000,"maxValue":28000,"unitText":"MONTH"}}}</script>
</head><body><h1>Architekt rozwiązań IT</h1></body></html>`;

export const alertEmailHtml = `<html><body><table>
<tr><td><a href="https://www.linkedin.com/comm/jobs/view/4123456789/?trackingId=abc">Solution Architect</a><br>Example Bank · Warsaw (Hybrid)</td></tr>
<tr><td><a href="https://www.linkedin.com/comm/jobs/view/4123456789/?trk=2">View job</a></td></tr>
<tr><td><a href="https://click.example-mailer.com/r?url=https%3A%2F%2Fwww.pracuj.pl%2Fpraca%2Fkierownik-projektow-it-warszawa%2Coferta%2C1004567890">Kierownik projektów IT</a> – Firma Z, Warszawa, praca zdalna</td></tr>
<tr><td><a href="https://nofluffjobs.com/pl/job/product-owner-example-remote-1">Product Owner</a></td></tr>
<tr><td><a href="https://bulldogjob.pl/companies/jobs/123456-business-analyst-warszawa-example">Zobacz ofertę</a> Business Analyst</td></tr>
<tr><td><a href="https://example.com/unsubscribe">Unsubscribe</a></td></tr>
</table></body></html>`;

/** Synthetic Jooble REST API response (fields as documented). */
export const joobleResponse = {
  totalCount: 2,
  jobs: [
    { id: 9001, title: "Kierownik projektu IT", location: "Warszawa, mazowieckie", snippet: "Prowadzenie projektów IT w modelu hybrydowym. Umowa B2B.", salary: "18 000 - 24 000 zł", source: "example-board.pl", type: "Pełny etat", link: "https://pl.jooble.org/desc/9001", company: "Przykładowa Firma", updated: "2026-12-18T10:00:00.0000000" },
    { id: 9002, title: "IT Project Manager", location: "Kraków", snippet: "Remote-first team.", salary: "", source: "example-careers", type: "", link: "https://pl.jooble.org/desc/9002", company: "", updated: "2026-12-19T08:00:00.0000000" },
  ],
};
