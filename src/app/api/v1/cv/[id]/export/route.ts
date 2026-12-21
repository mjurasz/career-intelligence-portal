import { route } from "@/lib/api";
import { exportVersion } from "@/server/application/cv-service";

export const GET = route<{ id: string }>(async (req, { userId, params }) => {
  const u = new URL(req.url);
  const format = (["pdf", "docx", "md"].includes(u.searchParams.get("format") ?? "") ? u.searchParams.get("format") : "pdf") as "pdf" | "docx" | "md";
  const which = u.searchParams.get("which") === "original" ? "original" : "optimized";
  const inline = u.searchParams.get("inline") === "1";
  const f = await exportVersion(userId, params.id, format, which);
  return new Response(new Uint8Array(f.data), { headers: { "Content-Type": f.contentType, "Content-Disposition": `${inline ? "inline" : "attachment"}; filename="${f.filename}"`, "Cache-Control": "no-store" } });
});
