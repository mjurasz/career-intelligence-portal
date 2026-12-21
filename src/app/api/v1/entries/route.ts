
import { body, route } from "@/lib/api";
import { saveEntry } from "@/server/application/profile-service";
import { EntrySchema } from "@/lib/schemas";


export const POST = route(async (req, { userId }) => {
  const b = await body(req, EntrySchema);
  return saveEntry(userId, { type: b.type, data: { ...b.data, kind: b.type } as never });
});
