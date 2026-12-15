"use client";

import Link from "next/link";
import {
  useIsClientSchool,
  useSectionPermitted,
} from "@/features/demo/school-modules";
import { roleHref } from "@/features/demo/navigation";
import { useAuthState } from "@/services/auth-store";
import {
  useServerVendorAlerts,
  useVendorLive,
} from "@/services/server-vendors";
import type { DemoRole } from "@/types/demo";

/**
 * Whether this workspace deals with vendors on the server: a vendor, or a
 * School Admin (or custom role) who manages them, in a client school.
 */
function useVendorSide(role: DemoRole) {
  const client = useIsClientSchool();
  const permitted = useSectionPermitted(role);
  return (
    client &&
    (role === "vendor" ||
      (role === "school-admin" && permitted("vendor-orders")))
  );
}

/** Mounted once per workspace: live messages and order updates. */
export function VendorLiveLink({ role }: { role: DemoRole }) {
  const side = useVendorSide(role);
  const { session } = useAuthState();
  // Support sessions have no live updates (the server refuses them).
  useVendorLive(
    side && session && !session.api?.support ? session.account : null,
  );
  return null;
}

function useAlerts(role: DemoRole) {
  return useServerVendorAlerts(useVendorSide(role)).view;
}

/** What waits on each page, for the menu. */
export function useVendorBadges(role: DemoRole): Record<string, number> {
  const alerts = useAlerts(role);
  if (!alerts) return {};
  return {
    "vendor-orders": alerts.orders.length,
    "vendor-messages": alerts.messages.reduce(
      (sum, item) => sum + item.unread,
      0,
    ),
  };
}

type Notice = { id: string; title: string; body: string; href: string };

/** Unread messages and changed orders, for the bell. */
export function useVendorNotices(role: DemoRole): Notice[] {
  const alerts = useAlerts(role);
  if (!alerts) return [];
  const vendor = role === "vendor";
  return [
    ...alerts.messages.map((item) => ({
      id: "chat-" + item.vendor,
      title:
        (vendor ? "The school" : item.company) +
        (item.unread > 1
          ? " sent " + item.unread + " messages"
          : " sent a message"),
      body: item.text,
      href: roleHref(role, "vendor-messages") + "?vendor=" + item.vendor,
    })),
    ...alerts.orders.map((item) => ({
      id: "order-" + item.id,
      title:
        vendor && item.status === "Placed"
          ? "New order: " + item.title
          : item.title + " · " + item.status,
      body: item.number + (vendor ? "" : " · " + item.company),
      href: roleHref(role, "vendor-orders") + "?order=" + item.id,
    })),
  ];
}

export function VendorNoticeList({
  notices,
  onOpen,
}: {
  notices: Notice[];
  onOpen: () => void;
}) {
  if (!notices.length) return null;
  return (
    <ul className="popover-list app-notices" aria-label="Vendor updates">
      {notices.slice(0, 8).map((item) => (
        <li key={item.id} className="is-unread">
          <Link href={item.href} onClick={onOpen}>
            <strong>{item.title}</strong>
            <span>{item.body}</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
