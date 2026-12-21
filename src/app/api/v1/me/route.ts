import { NextResponse } from "next/server";
import { z } from "zod";
import { body, route } from "@/lib/api";
import { deleteAllData, deleteCareerData } from "@/server/application/privacy-service";
import { SESSION_COOKIE } from "@/server/infrastructure/session";

export const DELETE = route(async (req, { userId }) => {
  const { scope, confirm } = await body(req, z.object({ scope: z.enum(["career", "account"]), confirm: z.literal("DELETE") }));
  void confirm;
  if (scope === "career") {
    await deleteCareerData(userId);
    return { ok: true };
  }
  await deleteAllData(userId);
  const res = NextResponse.json({ ok: true });
  res.cookies.delete(SESSION_COOKIE);
  return res;
});
