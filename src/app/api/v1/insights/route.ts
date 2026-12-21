import { route } from "@/lib/api";
import { dashboard } from "@/server/application/insights-service";

export const GET = route(async (req, { userId }) => dashboard(userId, Number(new URL(req.url).searchParams.get("days") ?? 90)));
