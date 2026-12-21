import { route } from "@/lib/api";
import { listBoard } from "@/server/application/job-service";

export const GET = route(async (req, { userId }) => {
  const u = new URL(req.url);
  return listBoard(userId, {
    q: u.searchParams.get("q") ?? undefined,
    minScore: u.searchParams.get("minScore") ? Number(u.searchParams.get("minScore")) : undefined,
    source: u.searchParams.get("source") ?? undefined,
    workModel: u.searchParams.get("workModel") ?? undefined,
    sort: (u.searchParams.get("sort") as never) ?? undefined,
  });
});
