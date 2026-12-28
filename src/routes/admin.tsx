import { createFileRoute, Link, Outlet, redirect, useNavigate } from "@tanstack/react-router";
import { useQuery } from "convex/react";
import { toast } from "sonner";

import { api } from "@/../convex/_generated/api";
import { AdminTourProvider } from "@/components/admin/guest-list-tour";
import ConvexProvider from "@/integrations/convex/provider";
import { signOut } from "@/lib/auth-client";
import { getAdminSession } from "@/lib/functions/admin-session";
import { redirectWithToast } from "@/lib/functions/redirect-with-toast";
import { setToast } from "@/lib/functions/set-toast";
import { AdminLoginSearchSchema } from "@/lib/schemas/admin-search";
import { seo } from "@/lib/seo";

/**
 * The couple's guest-list tool.
 *
 * Deliberately not the wedding's cream-and-red system: this is a table of 400
 * rows read for minutes at a time, and cream-on-cream with red type would be
 * punishing. White ground, the template's zinc palette, Geist. The wedding ink
 * appears exactly twice — the LL wordmark below and the primary button fill.
 */
export const Route = createFileRoute("/admin")({
  head: () => ({
    meta: seo({ title: "Admin", description: "Guest list administration.", path: "/admin", noPreview: true }),
  }),
  beforeLoad: async ({ location }) => {
    const admin = await getAdminSession();

    if (admin.status === "signedOut") {
      await setToast({ data: { status: "info", description: "Please sign in to continue" } });
      throw redirect({ to: "/login", search: AdminLoginSearchSchema.parse(location.search) });
    }

    if (admin.status === "forbidden") {
      await redirectWithToast({
        to: "/",
        toast: { status: "error", description: "That account cannot see the guest list" },
      });
    }

    return { admin };
  },
  component: () => (
    <ConvexProvider>
      <AdminLayout />
    </ConvexProvider>
  ),
});

const NAV = [
  { to: "/admin", label: "Guest list" },
  { to: "/admin/dashboard", label: "Dashboard" },
  { to: "/admin/messages", label: "Messages" },
] as const;

function AdminLayout() {
  const { admin } = Route.useRouteContext();
  const navigate = useNavigate();
  const unseen = useQuery(api.whatsapp.inbox.unseenCount, admin.status === "ok" ? {} : "skip");

  if (admin.status !== "ok") return null;

  const handleSignOut = async () => {
    try {
      await signOut();
      toast.success("Signed out");
      await navigate({ to: "/" });
    } catch (error) {
      toast.error("Sign out failed", {
        description: error instanceof Error ? error.message : "Unknown error",
      });
    }
  };

  return (
    <div className="flex min-h-svh flex-col bg-white text-[#18181B]">
      {/* Nothing wraps: on a phone the address is the first thing to go and the
          name truncates, because the pages and the way out are what matter. */}
      <header className="flex h-[60px] shrink-0 items-center justify-between gap-3 border-b border-[#E4E4E7] px-4 sm:px-6">
        <div className="flex min-w-0 items-baseline gap-2.5">
          <Link to="/" className="flex min-w-0 items-baseline gap-2.5 rounded-sm hover:opacity-80">
            {/* The artwork, not the letters. Setting "LL" in Pinyon Script renders two
                separate L's, which at this size reads as a smudge rather than as the
                interlocking mark on the invitation. Decorative: the name follows it. */}
            <img
              src="/art/monogram-ink.svg"
              alt=""
              aria-hidden
              width={26}
              height={26}
              className="size-[26px] shrink-0 self-center"
            />
            <span className="truncate text-[13.5px] font-semibold">Laura &amp; Lucien</span>
          </Link>
          <span className="hidden text-[13.5px] text-[#D4D4D8] sm:inline">/</span>
          {/* Kept on a phone, unlike the breadcrumb it replaced: with two pages it
              is navigation now, not decoration. */}
          <nav data-tour="navigation" aria-label="Admin" className="flex shrink-0 items-baseline gap-3">
            {NAV.map((item) => (
              <Link
                key={item.to}
                to={item.to}
                // The guest list's tab and the open conversation live in the search;
                // the page is still the same page.
                activeOptions={{ exact: true, includeSearch: false }}
                className="text-[13.5px] whitespace-nowrap text-[#71717A] underline-offset-4 hover:underline data-[status=active]:font-medium data-[status=active]:text-[#18181B]"
              >
                {item.label}
                {item.to === "/admin/messages" && unseen ? (
                  <span
                    aria-label={`${unseen} not seen yet`}
                    className="ml-1.5 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 align-[1px] text-[10.5px] font-medium text-primary-foreground"
                  >
                    {unseen}
                  </span>
                ) : null}
              </Link>
            ))}
          </nav>
        </div>
        <div className="flex shrink-0 items-center gap-4">
          <span className="hidden max-w-[220px] truncate text-[12.5px] text-[#71717A] md:inline">
            {admin.user.email}
          </span>
          <button
            type="button"
            onClick={handleSignOut}
            className="text-[12.5px] whitespace-nowrap text-[#52525B] underline-offset-4 hover:underline"
          >
            Sign out
          </button>
        </div>
      </header>

      <AdminTourProvider key={admin.user.id} userId={admin.user.id}>
        <Outlet />
      </AdminTourProvider>
    </div>
  );
}
