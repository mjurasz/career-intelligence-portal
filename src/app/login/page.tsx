import { LoginForm } from "./login-form";
import { serverDict } from "@/lib/i18n-server";

export default async function LoginPage() {
  const { locale } = await serverDict();
  return (
    <div className="flex min-h-screen items-center justify-center p-4">
      <LoginForm locale={locale} />
    </div>
  );
}
