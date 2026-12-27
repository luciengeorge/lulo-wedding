import { useSyncExternalStore } from "react";

import type { Toast } from "@/lib/toast";

import { Toaster } from "@/components/ui/sonner";
import { useToast } from "@/hooks/use-toast";

const NARROW = "(max-width: 767px)";

function subscribeNarrow(notify: () => void) {
  const query = window.matchMedia(NARROW);
  query.addEventListener("change", notify);
  return () => query.removeEventListener("change", notify);
}

/** A phone width, where the guest list's selection bar holds the bottom edge. False on the server. */
function useNarrow(): boolean {
  return useSyncExternalStore(
    subscribeNarrow,
    () => window.matchMedia(NARROW).matches,
    () => false,
  );
}

export default function Notifications({ toast }: { toast: Toast | null }) {
  const narrow = useNarrow();
  useToast(toast);
  return <Toaster closeButton richColors position={narrow ? "top-center" : undefined} />;
}
