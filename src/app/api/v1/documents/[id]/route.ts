import { and, eq } from "drizzle-orm";
import { route, HttpError } from "@/lib/api";
import { db, schema } from "@/server/infrastructure/db/client";
import { deleteDocument, setPrimaryDocument } from "@/server/application/profile-service";

export const GET = route<{ id: string }>(async (_req, { userId, params }) => {
  const d = await db().query.documents.findFirst({ where: and(eq(schema.documents.userId, userId), eq(schema.documents.id, params.id)) });
  if (!d) throw new HttpError(404, "Document not found");
  return new Response(new Uint8Array(d.original), { headers: { "Content-Type": d.mimeType, "Content-Disposition": `attachment; filename="${encodeURIComponent(d.filename)}"` } });
});
export const PATCH = route<{ id: string }>(async (_req, { userId, params }) => setPrimaryDocument(userId, params.id));
export const DELETE = route<{ id: string }>(async (_req, { userId, params }) => deleteDocument(userId, params.id));
