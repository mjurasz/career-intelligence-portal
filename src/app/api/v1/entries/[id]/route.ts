import { body, route } from "@/lib/api";
import { deleteEntry, saveEntry } from "@/server/application/profile-service";
import { EntrySchema } from "@/lib/schemas";

export const PUT = route<{ id: string }>(async (req, { userId, params }) => {
  const b = await body(req, EntrySchema);
  return saveEntry(userId, { id: params.id, type: b.type, data: { ...b.data, kind: b.type } as never });
});
export const DELETE = route<{ id: string }>(async (_req, { userId, params }) => deleteEntry(userId, params.id));
