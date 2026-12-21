import { route } from "@/lib/api";
import { dismissCareerPath } from "@/server/application/profile-service";

export const DELETE = route<{ id: string }>(async (_req, { userId, params }) => dismissCareerPath(userId, params.id));
