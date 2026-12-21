import { route } from "@/lib/api";
import { listQuestions } from "@/server/application/question-service";

export const GET = route(async (req, { userId }) => listQuestions(userId, new URL(req.url).searchParams.get("status") === "all" ? "all" : "open"));
