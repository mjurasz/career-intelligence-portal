import { z } from "zod";
import { body, route, HttpError } from "@/lib/api";
import { getVersion, manualEdit, renderVersion, setChangeStatus, setTemplate } from "@/server/application/cv-service";

export const GET = route<{ id: string }>(async (_req, { userId, params }) => {
  const v = await getVersion(userId, params.id);
  if (!v) throw new HttpError(404, "CV version not found");
  return { version: v, rendered: renderVersion(v) };
});

const Patch = z.discriminatedUnion("action", [
  z.object({ action: z.literal("status"), changeId: z.string(), status: z.enum(["accepted", "rejected", "proposed"]) }),
  z.object({ action: z.literal("edit"), op: z.enum(["replace_bullet", "replace_section_text", "add_bullet", "remove_bullet", "replace_headline"]), sectionId: z.string().nullable(), itemId: z.string().nullable(), bulletId: z.string().nullable(), text: z.string().max(5000).nullable() }),
  z.object({ action: z.literal("template"), template: z.enum(["classic", "compact"]) }),
]);

export const PATCH = route<{ id: string }>(async (req, { userId, params }) => {
  const b = await body(req, Patch);
  if (b.action === "status") return setChangeStatus(userId, params.id, b.changeId, b.status);
  if (b.action === "template") return setTemplate(userId, params.id, b.template);
  return manualEdit(userId, params.id, b);
});
