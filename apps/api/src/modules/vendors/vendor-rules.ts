/** An order's statuses, and who may move it where. */
export const orderStatuses = [
  "Placed",
  "Accepted",
  "Packed",
  "Dispatched",
  "Out for delivery",
  "Delivered",
  "Received",
  "Declined",
  "Cancelled",
  "Refunded",
] as const;
export type OrderStatus = (typeof orderStatuses)[number];

/** What the vendor reports, in order. Steps may be skipped, never undone. */
const vendorSteps: OrderStatus[] = [
  "Accepted",
  "Packed",
  "Dispatched",
  "Out for delivery",
  "Delivered",
];

/** Nothing more is expected from the vendor. */
export const closedStatuses: OrderStatus[] = [
  "Received",
  "Declined",
  "Cancelled",
  "Refunded",
];
export const openStatuses = orderStatuses.filter(
  (status) => !closedStatuses.includes(status),
);

/**
 * The statuses one side may move an order to now.
 *
 * - Vendor: any later delivery step; Declined only while the order is new.
 * - School: Received at any point (goods often arrive before the vendor
 *   updates), Cancelled until it is delivered, and Refunded once the order
 *   has ended or was delivered.
 */
export function nextStatuses(
  status: OrderStatus,
  side: "school" | "vendor",
): OrderStatus[] {
  if (side === "vendor") {
    if (status === "Placed") return [...vendorSteps, "Declined"];
    const step = vendorSteps.indexOf(status);
    return step < 0 ? [] : vendorSteps.slice(step + 1);
  }
  if (status === "Refunded") return [];
  if (closedStatuses.includes(status)) return ["Refunded"];
  return status === "Delivered"
    ? ["Received", "Refunded"]
    : ["Received", "Cancelled"];
}

export const orderNumber = (number: number) =>
  "PO-" + String(number).padStart(4, "0");
