import fs from "node:fs";
import path from "node:path";
import { gzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { parsePracujPageData, pracujSearchLinks } from "@/server/integrations/adapters/pracuj";
import { decodeCapture, pracujBookmarklet } from "@/lib/pracuj-bookmarklet";

function pageDataOf(name: string) {
  const html = fs.readFileSync(path.join(__dirname, "../fixtures/html", name), "utf8");
  const next = JSON.parse(html.match(/id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/)![1]);
  return Object.fromEntries(next.props.pageProps.dehydratedState.queries.map((q: any) => [q.queryKey[0], q.state.data]));
}

describe("pracuj.pl browser import", () => {
  it("reads a results page as snippets and an offer page as full text with the same id scheme", () => {
    const list = parsePracujPageData("https://it.pracuj.pl/praca/python;kw", pageDataOf("pracuj-search.html"));
    expect(list.length).toBeGreaterThan(5);
    expect(list.every((j) => j.raw.snippetOnly === true && j.sourceType === "pracuj")).toBe(true);
    const url = "https://www.pracuj.pl/praca/senior-devops-engineer-warszawa,oferta,1005284395";
    const [offer] = parsePracujPageData(url, pageDataOf("pracuj-offer-pl.html"));
    expect(offer).toMatchObject({ externalId: "1005284395", sourceType: "pracuj" });
    expect(offer.raw.snippetOnly).toBe(false);
    expect(offer.descriptionText.length).toBeGreaterThan(1000);
  });
  it("rejects other hosts, empty pages and foreign offer links", () => {
    const data = pageDataOf("pracuj-search.html");
    expect(() => parsePracujPageData("https://pracuj.pl.example.com/x", data)).toThrow(/Not a Pracuj/);
    expect(() => parsePracujPageData("https://www.pracuj.pl/praca", {})).toThrow(/No offers/);
    data.positionedJobOffers = null;
    data.jobOffers.groupedOffers = [data.jobOffers.groupedOffers[0]];
    data.jobOffers.groupedOffers[0].offers[0].offerAbsoluteUri = "javascript:alert(1)";
    expect(parsePracujPageData("https://www.pracuj.pl/praca", data)[0].url).toBeNull();
  });
  it("round-trips a capture and embeds the portal address in the bookmark", async () => {
    const capture = { url: "https://www.pracuj.pl/praca", data: { jobOffers: { groupedOffers: [{ jobTitle: "Zażółć" }] } } };
    expect(await decodeCapture(`#${gzipSync(JSON.stringify(capture)).toString("base64url")}`)).toEqual(capture);
    await expect(decodeCapture("")).rejects.toThrow();
    expect(decodeURIComponent(pracujBookmarklet("http://localhost:4000"))).toContain('"http://localhost:4000/import/pracuj"');
  });
  it("builds search links from the saved source, else from desired roles", () => {
    expect(pracujSearchLinks({ queries: ["python"], useDiscoveryQueries: false, location: "warszawa" }, ["pm"])).toEqual([{ label: "python", url: "https://it.pracuj.pl/praca/python;kw/warszawa;wp?rd=30" }]);
    expect(pracujSearchLinks(undefined, ["pm"]).map((l) => l.label)).toEqual(["pm"]);
  });
});
