import type { DemoRole } from "@/types/demo";
import {
  orderStatuses,
  type ChatMessage,
  type OrderStatus,
  type Vendor,
  type VendorOrder,
  type VendorOrderDetail,
  type VendorsView,
} from "@/services/server-vendors";

/**
 * Sample vendors for the browser demo (demo schools keep no vendor records).
 * Client schools read theirs from the server (server-vendors.ts).
 */
const stamp = (days: number, hour = 10) => {
  const date = new Date();
  date.setDate(date.getDate() + days);
  date.setHours(hour, 15, 0, 0);
  return date.toISOString();
};
const day = (days: number) => stamp(days).slice(0, 10);

const vendor = (
  id: number,
  company: string,
  category: string,
  name: string,
  fields: Partial<Vendor> = {},
): Vendor => ({
  id: "demo-vendor-" + id,
  company,
  category,
  name,
  email: name.toLowerCase().replace(" ", ".") + "@example.test",
  phone: "",
  address: "",
  gstin: "",
  active: true,
  account: "active",
  openOrders: 0,
  unread: 0,
  lastMessage: "",
  lastMessageMine: false,
  lastMessageAt: "",
  ...fields,
});

const vendors = [
  vendor(1, "Sharma Book Depot", "Books", "Rakesh Sharma", {
    openOrders: 2,
    lastMessage: "Class 1 books are packed. We dispatch tomorrow morning.",
    lastMessageAt: stamp(0, 9),
  }),
  vendor(2, "Smart Uniforms", "Uniforms", "Pooja Verma", {
    openOrders: 1,
    lastMessage: "Please share the final sizes for the winter blazers.",
    lastMessageAt: stamp(-2, 15),
  }),
  vendor(3, "Pen & Paper Co.", "Stationery", "Imran Khan", {
    account: "invited",
  }),
];

const order = (
  id: number,
  by: Vendor,
  title: string,
  forClass: string,
  status: OrderStatus,
  total: number,
  expected: number,
): VendorOrder => ({
  id: "demo-order-" + id,
  number: "PO-" + String(id).padStart(4, "0"),
  vendor: by.id,
  company: by.company,
  title,
  category: by.category,
  forClass,
  expectedOn: day(expected),
  late: false,
  status,
  statusAt: stamp(-1),
  closed: status === "Received",
  total,
  unseen: false,
  createdAt: stamp(-id),
});

const orders = [
  order(4, vendors[0], "Books for Class 1", "Class 1", "Packed", 10800, 2),
  order(3, vendors[0], "Library story books", "", "Placed", 24500, 9),
  order(
    2,
    vendors[1],
    "Winter blazers",
    "Class 6 to 8",
    "Out for delivery",
    84000,
    0,
  ),
  order(1, vendors[2], "Exam answer sheets", "", "Received", 6200, -6),
];

export function sampleVendorsView(role: DemoRole): VendorsView {
  const own = role === "vendor" ? vendors[0] : null;
  return {
    side: own ? "vendor" : "school",
    canManage: !own,
    canMessage: true,
    today: day(0),
    categories: ["Books", "Uniforms", "Stationery", "Furniture"],
    statuses: orderStatuses,
    vendors: own ? [] : vendors,
    me: own && {
      ...own,
      lastMessageMine: true,
    },
    orders: own ? orders.filter((item) => item.vendor === own.id) : orders,
  };
}

export function sampleOrder(id: string, role: DemoRole): VendorOrderDetail {
  const row = orders.find((item) => item.id === id) ?? orders[0];
  const path: OrderStatus[] = [
    "Placed",
    "Accepted",
    "Packed",
    "Dispatched",
    "Out for delivery",
    "Delivered",
    "Received",
  ];
  const step = path.indexOf(row.status);
  const each = Math.round(row.total / 2 / 40);
  return {
    ...row,
    notes: "Please deliver to the store room between 9 am and 1 pm.",
    createdBy: "Anita Sharma",
    items: ["First lot", "Second lot"].map((name, index) => ({
      id: "item-" + index,
      name,
      quantity: 40,
      unit: "pcs",
      unitPrice: each,
    })),
    events: path.slice(0, step + 1).map((status, index) => ({
      id: "event-" + index,
      status,
      note: "",
      byVendor: status !== "Placed" && status !== "Received",
      by:
        status === "Placed" || status === "Received"
          ? "Anita Sharma"
          : (vendors.find((item) => item.id === row.vendor)?.name ?? ""),
      at: stamp(index - step - 1, 11),
    })),
    next: row.closed
      ? role === "vendor"
        ? []
        : ["Refunded"]
      : role === "vendor"
        ? path.slice(step + 1, 6)
        : ["Received", "Cancelled"],
  };
}

export function sampleMessages(vendor: string): ChatMessage[] {
  const by = vendors.find((item) => item.id === vendor);
  if (!by?.lastMessage) return [];
  const about = orders.find((item) => item.vendor === vendor);
  const line = (
    seq: number,
    fromVendor: boolean,
    body: string,
    createdAt: string,
  ): ChatMessage => ({
    id: vendor + "-" + seq,
    seq,
    vendor,
    fromVendor,
    sender: fromVendor ? by.name : "Anita Sharma",
    body,
    order:
      seq === 1 && about
        ? { id: about.id, number: about.number, title: about.title }
        : null,
    createdAt,
    readAt: createdAt,
  });
  return [
    line(1, false, "Hello, how is this order coming along?", stamp(-2, 11)),
    line(2, true, by.lastMessage, by.lastMessageAt),
  ];
}
