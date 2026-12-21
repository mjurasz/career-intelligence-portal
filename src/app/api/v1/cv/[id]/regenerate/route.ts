import { z } from "zod";
import { body, route, HttpError } from "@/lib/api";
import { getVersion, tailorForJob } from "@/server/application/cv-service";

export const POST = route<{ id: string }>(async (req, { userId, params }) => {
  const { sectionId } = await body(req, z.object({ sectionId: z.string().nullable() }));
  const v = await getVersion(userId, params.id);
  if (!v?.jobId) throw new HttpError(404, "CV version not found");
  const next = await tailorForJob(userId, v.jobId, { restrictToSectionId: sectionId, fromVersionId: v.id });
  return { id: next.id };
});
