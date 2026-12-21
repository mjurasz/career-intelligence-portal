import { route } from "@/lib/api";
import { exportAllData } from "@/server/application/privacy-service";

export const GET = route(async (_req, { userId }) => {
  const data = await exportAllData(userId);
  return new Response(JSON.stringify(data, null, 2), { headers: { "Content-Type": "application/json", "Content-Disposition": `attachment; filename="cip-export-${new Date().toISOString().slice(0, 10)}.json"` } });
});
