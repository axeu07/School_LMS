import { Suspense } from "react";
import { notFound } from "next/navigation";
import { SignIn } from "@/features/auth/sign-in";

const scopes = ["westfield", "harborview", "cedar", "platform"] as const;
/** Schools onboarded through the API have their own sign-in address. */
const apiEnabled = Boolean(process.env.NEXT_PUBLIC_API_URL);
const slugPattern = /^[a-z0-9](?:[a-z0-9-]{0,78}[a-z0-9])?$/;

type Props = { params: Promise<{ scope: string }> };

export const dynamicParams = true;

export function generateStaticParams() {
  return scopes.map((scope) => ({ scope }));
}

const known = (scope: string) =>
  (scopes as readonly string[]).includes(scope) ||
  (apiEnabled && slugPattern.test(scope));

export async function generateMetadata({ params }: Props) {
  const { scope } = await params;
  return {
    title:
      (scope === "platform" ? "Platform sign-in" : "Sign in") + " | LessonBox",
  };
}

export default async function Page({ params }: Props) {
  const { scope } = await params;
  if (!known(scope)) notFound();
  return (
    <Suspense
      fallback={<main className="route-message">Loading sign-in…</main>}
    >
      <SignIn scope={scope} />
    </Suspense>
  );
}
