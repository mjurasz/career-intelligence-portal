import { route, HttpError } from "@/lib/api";
import { importDocument, listDocuments } from "@/server/application/profile-service";

export const GET = route(async (_req, { userId }) => listDocuments(userId));

export const POST = route(async (req, { userId }) => {
  const form = await req.formData();
  const files = form.getAll("files").filter((f): f is File => f instanceof File);
  if (!files.length) throw new HttpError(400, "No files uploaded");
  const kind = String(form.get("kind") ?? "cv");
  const results = [];
  for (const f of files) {
    const { document, duplicate } = await importDocument(userId, { filename: f.name, mimeType: f.type || "application/octet-stream", data: Buffer.from(await f.arrayBuffer()) }, { kind });
    results.push({ id: document.id, filename: document.filename, duplicate });
  }
  return { documents: results };
});
