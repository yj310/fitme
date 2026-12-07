import { Suspense } from "react";
import { AppShell } from "@/components/AppShell";
import { LoadingState } from "@/components/ui";

// AppShell reads usePathname(). Under cacheComponents that suspends on routes with an unknown
// dynamic param (/closet/[id]), so it needs a Suspense boundary; static routes still prerender.
export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <Suspense
      fallback={
        <div className="grid min-h-screen place-items-center">
          <LoadingState />
        </div>
      }
    >
      <AppShell>{children}</AppShell>
    </Suspense>
  );
}
