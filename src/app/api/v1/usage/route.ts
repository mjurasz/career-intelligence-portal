import { route } from "@/lib/api";
import { aiUsage } from "@/server/application/insights-service";

export const GET = route(async (_req, { userId }) => aiUsage(userId));
