import { describe, expect, it } from "vitest";
import { extractScriptJson, looksLikeChallenge } from "@/server/integrations/scrape";

describe("scrape guard rails", () => {
  it("detects challenge pages", () => {
    expect(looksLikeChallenge("<html><title>Just a moment...</title><div id='cf-chl'></div>")).toBe(true);
    expect(looksLikeChallenge("<html><h1>Python Developer</h1></html>")).toBe(false);
  });
  it("extracts script JSON including Angular-escaped state", () => {
    expect(extractScriptJson<{ a: number }>(`<script id="__NEXT_DATA__" type="application/json">{"a":1}</script>`, "__NEXT_DATA__")).toEqual({ a: 1 });
    expect(extractScriptJson<{ b: string }>(`<script id="serverApp-state" type="application/json">{&q;b&q;:&q;x&a;y&q;}</script>`, "serverApp-state")).toEqual({ b: "x&y" });
    expect(extractScriptJson("<p>none</p>", "__NEXT_DATA__")).toBeNull();
  });
});
