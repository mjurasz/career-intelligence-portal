import { z } from "zod";
import { route, HttpError } from "@/lib/api";
import { importAlertEmail, importFromPracujPage, importFromText, importFromUrl } from "@/server/application/job-service";

export const POST = route(async (req, { userId }) => {
  const ct = req.headers.get("content-type") ?? "";
  if (ct.includes("multipart/form-data")) {
    const form = await req.formData();
    const file = form.get("file");
    if (!(file instanceof File)) throw new HttpError(400, "No .eml file uploaded");
    if (file.size > 5 * 1024 * 1024) throw new HttpError(400, "File too large");
    return importAlertEmail(userId, Buffer.from(await file.arrayBuffer()));
  }
  const pageQuery = z.record(z.string(), z.unknown()).nullable().optional();
  const b = z
    .discriminatedUnion("mode", [
      z.object({ mode: z.literal("url"), url: z.string().url() }),
      z.object({ mode: z.literal("pracuj_page"), url: z.string().url(), data: z.object({ jobOffers: pageQuery, positionedJobOffers: pageQuery, jobOffer: pageQuery }) }),
      z.object({ mode: z.literal("text"), title: z.string().min(2).max(300), companyName: z.string().max(200).nullable().optional(), url: z.string().url().nullable().optional().or(z.literal("")), location: z.string().max(200).nullable().optional(), text: z.string().min(100).max(60000) }),
    ])
    .parse(await req.json());
  if (b.mode === "pracuj_page") return importFromPracujPage(userId, b.url, b.data);
  return b.mode === "url" ? importFromUrl(userId, b.url) : importFromText(userId, { ...b, url: b.url || null });
});
