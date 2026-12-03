/**
 * The café for the docs screenshots: Kedai Kopi Aminah, a made-up kopitiam with the sample menu
 * and a few more dishes, three staff, twelve tables in two areas, two payment types, two kitchen
 * stations, a morning of sales and, at a quarter to twelve, tables in every state with kitchen
 * tickets of every age. Every sale is written by a paired device running the POS app's own logic
 * (device.ts), at the time of day it happened.
 */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Order } from "@openkedai/core";
import { repeatableRandom } from "./clock.ts";
import { HeadlessDevice, type Line } from "./device.ts";
import { type Office, officeClient, pairingCode } from "./office.ts";
import { SETUP_CODE } from "./stage.ts";

export const OWNER = { email: "aminah@example.my", password: "kopi-o-kosong", pin: "1234" };
const STAFF = { Aminah: "1234", Ali: "5678", "Mei Ling": "2468" } as const;
type Who = keyof typeof STAFF;

type Menu = {
  categories: { id: string; name: string }[];
  modifierGroups: { id: string; name: string }[];
};

/** Sets this process's clock and the hub's to `time` (HH:MM on the screenshots' day). */
export type SetTime = (time: string, options?: { ticking?: boolean }) => Promise<void>;

export async function stageCafe(hubUrl: string, setTime: SetTime): Promise<Office> {
  await setTime("07:20");
  const office = officeClient(hubUrl);
  await office("POST", "/api/setup", {
    setupCode: SETUP_CODE,
    shop: {
      name: "Kedai Kopi Aminah",
      address: "12 Jalan Bunga Raya, 50250 Kuala Lumpur",
      phone: "03-1234 5678",
      taxRegistrationNumber: "W10-1808-32000123",
      pricing: "exclusive",
      serviceChargeBasisPoints: 1000,
    },
    owner: { name: "Aminah", pin: OWNER.pin, email: OWNER.email, password: OWNER.password },
    sampleMenu: true,
  });
  await office("PATCH", "/api/admin/outlet", { receiptFooter: "Terima kasih! Jumpa lagi." });
  const menu = await office<Menu>("GET", "/api/admin/menu");
  const category = (name: string) => menu.categories.find((c) => c.name === name)?.id;
  const group = (name: string) => menu.modifierGroups.find((g) => g.name === name)?.id;
  const extra: [string, string, number, string[]][] = [
    ["Makanan", "Char Kuey Teow", 1100, ["Add-ons"]],
    ["Makanan", "Laksa Penang", 950, []],
    ["Makanan", "Roti Telur", 350, ["Add-ons"]],
    ["Makanan", "Kaya Toast", 450, []],
    ["Makanan", "Half-boiled eggs", 380, []],
    ["Minuman", "Kopi", 250, ["Hot or iced", "Sugar"]],
    ["Minuman", "Teh O Ais Limau", 350, ["Sugar"]],
    ["Minuman", "Sirap Bandung", 380, ["Hot or iced"]],
    ["Lain-lain", "Cendol", 550, []],
  ];
  for (const [index, [cat, name, price, groups]] of extra.entries()) {
    await office("POST", "/api/admin/products", {
      sortOrder: 20 + index,
      categoryId: category(cat),
      name,
      price,
      taxCode: "SR6",
      modifierGroupIds: groups.map(group),
    });
  }
  await office("POST", "/api/admin/staff", { name: "Ali", role: "cashier", pin: STAFF.Ali });
  await office("POST", "/api/admin/staff", {
    name: "Mei Ling",
    role: "manager",
    pin: STAFF["Mei Ling"],
  });
  for (const [area, tables] of [
    ["Indoor", ["1:2", "2:4", "3:4", "4:2", "5:6", "6:4", "7:4", "8:2"]],
    ["Patio", ["P1:4", "P2:4", "P3:6", "P4:2"]],
  ] as const) {
    const { id } = await office<{ id: string }>("POST", "/api/admin/areas", { name: area });
    for (const [index, table] of tables.entries()) {
      const [name, seats] = table.split(":");
      await office("POST", "/api/admin/tables", {
        areaId: id,
        name,
        seats: Number(seats),
        sortOrder: index,
      });
    }
  }
  await office("POST", "/api/admin/tenders", {
    name: "Maybank card",
    method: "card",
    reference: "optional",
    last4: "required",
  });
  await office("POST", "/api/admin/tenders", { name: "DuitNow (Maybank QR)", method: "qr" });
  // Paid orders leave the screens by themselves: guests here pay after eating.
  await office("POST", "/api/admin/stations", {
    name: "Kitchen",
    categoryIds: [category("Makanan"), category("Lain-lain")],
    clearWhenPaid: true,
  });
  await office("POST", "/api/admin/stations", {
    name: "Drinks",
    categoryIds: [category("Minuman")],
    clearWhenPaid: true,
  });
  await office("POST", "/api/admin/guest", { enabled: true });
  // The business details e-invoices name as the supplier (made up, in MyInvois's formats).
  await office("PUT", "/api/admin/business", {
    legalName: "Kedai Kopi Aminah Sdn. Bhd.",
    tin: "C12345678900",
    idType: "BRN",
    idNumber: "202001234567",
    activityCode: "56302",
    activity: "Coffee shops",
    email: "",
    address: {
      lines: ["12 Jalan Bunga Raya"],
      city: "Kuala Lumpur",
      postcode: "50250",
      state: "14",
      country: "MYS",
    },
    taxTypes: {},
  });

  const dir = mkdtempSync(join(tmpdir(), "openkedai-docs-device-"));
  const device = await HeadlessDevice.join(dir, hubUrl, await pairingCode(office), "Front counter");
  const realRandom = repeatableRandom(2026);
  try {
    await sellTheDay(device, setTime);
    realRandom();
    await setTime("11:44");
    await device.sync();
  } finally {
    realRandom();
    device.close();
    rmSync(dir, { recursive: true, force: true });
  }
  return office;
}

type Plan = {
  time: string;
  who: Who;
  table?: string;
  rounds: { lines: Line[]; sent?: string }[];
  bill?: string;
  paid?: { time: string; method: "cash" | "card" | "qr" };
};

const DISHES: Line[][] = [
  [
    { item: "Nasi Lemak", qty: 2, mods: ["Telur mata"] },
    { item: "Teh Tarik", qty: 2, mods: ["Panas"] },
  ],
  [
    { item: "Roti Canai", qty: 3 },
    { item: "Kopi O", mods: ["Panas", "Kosong"] },
    { item: "Milo", mods: ["Ais"] },
  ],
  [{ item: "Mee Goreng Mamak" }, { item: "Teh O Ais Limau" }],
  [
    { item: "Kaya Toast", qty: 2 },
    { item: "Half-boiled eggs", qty: 2 },
    { item: "Kopi", qty: 2, mods: ["Panas"] },
  ],
  [
    { item: "Char Kuey Teow" },
    { item: "Laksa Penang" },
    { item: "Sirap Bandung", qty: 2, mods: ["Ais"] },
  ],
  [
    { item: "Nasi Ayam", qty: 2 },
    { item: "Canned drink", qty: 2 },
  ],
  [
    { item: "Roti Telur", qty: 2, mods: ["Extra sambal"] },
    { item: "Teh Tarik", mods: ["Ais", "Kurang manis"] },
  ],
  [{ item: "Cendol", qty: 3 }],
];

function minutes(time: string, add: number): string {
  const [h = 0, m = 0] = time.split(":").map(Number);
  const total = h * 60 + m + add;
  return `${String(Math.floor(total / 60)).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
}

async function sellTheDay(device: HeadlessDevice, setTime: SetTime) {
  const id = Object.fromEntries(
    await Promise.all(
      Object.entries(STAFF).map(async ([name, pin]) => [name, await device.staffId(pin)]),
    ),
  ) as Record<Who, string>;
  await setTime("07:48", { ticking: true });
  await device.clock(id.Aminah, "in");
  await setTime("07:55", { ticking: true });
  await device.openShift(id.Aminah, 20_000);
  await setTime("08:57", { ticking: true });
  await device.clock(id.Ali, "in");
  await setTime("10:01", { ticking: true });
  await device.clock(id["Mei Ling"], "in");

  const plans: Plan[] = [];
  // The morning: a sale about every 14 minutes from 08:05, paid and gone by 11:20.
  const tables = ["1", "4", undefined, "2", "8", "P3", undefined, "6", "3", "P4", "5", undefined];
  const methods = ["cash", "qr", "cash", "card", "cash", "qr", "card"] as const;
  const people: Who[] = ["Aminah", "Ali", "Mei Ling"];
  for (let i = 0, start = 8 * 60 + 5; start < 10 * 60 + 50; i++, start += 14) {
    const time = minutes("00:00", start);
    const table = tables[i % tables.length];
    plans.push({
      time,
      // Ali starts at nine, Mei Ling at ten.
      who: people[i % (start < 9 * 60 ? 1 : start < 10 * 60 + 5 ? 2 : 3)] ?? "Aminah",
      ...(table && { table }),
      rounds: [{ lines: DISHES[i % DISHES.length] ?? [], sent: minutes(time, 1) }],
      paid: { time: minutes(time, table ? 28 : 6), method: methods[i % methods.length] ?? "cash" },
    });
  }
  // A quarter to twelve: tables in every state, tickets of every age.
  plans.push(
    {
      time: "10:57",
      who: "Aminah",
      table: "5",
      rounds: [
        {
          lines: [
            { item: "Nasi Lemak", qty: 4 },
            { item: "Teh Tarik", qty: 4, mods: ["Panas"] },
            { item: "Cendol", qty: 2 },
          ],
          sent: "10:58",
        },
      ],
      bill: "11:41",
    },
    {
      time: "11:05",
      who: "Mei Ling",
      table: "P1",
      rounds: [
        {
          lines: [
            { item: "Kaya Toast", qty: 2 },
            { item: "Kopi", qty: 2, mods: ["Ais"] },
          ],
          sent: "11:06",
        },
      ],
      paid: { time: "11:38", method: "qr" },
    },
    {
      time: "11:14",
      who: "Aminah",
      table: "2",
      rounds: [
        {
          lines: [
            { item: "Nasi Lemak", qty: 2, mods: ["Ayam goreng"] },
            { item: "Teh Tarik", qty: 2, mods: ["Ais"] },
          ],
          sent: "11:15",
        },
        {
          lines: [
            { item: "Roti Canai", qty: 2 },
            { item: "Half-boiled eggs", qty: 2 },
          ],
          sent: "11:36",
        },
      ],
    },
    {
      time: "11:20",
      who: "Ali",
      table: "6",
      rounds: [
        {
          lines: [
            { item: "Nasi Lemak", seat: 1 },
            { item: "Teh Tarik", seat: 1, mods: ["Panas", "Kurang manis"] },
            { item: "Mee Goreng Mamak", seat: 2 },
            { item: "Kopi O", seat: 2, mods: ["Ais"] },
            { item: "Laksa Penang", seat: 3 },
            { item: "Milo", seat: 3, mods: ["Ais"] },
            { item: "Roti Canai", qty: 2 },
          ],
          sent: "11:27",
        },
      ],
    },
    {
      time: "11:31",
      who: "Ali",
      table: "3",
      rounds: [
        {
          lines: [
            { item: "Mee Goreng Mamak", note: "Kurang pedas" },
            { item: "Char Kuey Teow" },
            { item: "Kopi O", qty: 2, mods: ["Panas"] },
          ],
          sent: "11:37",
        },
      ],
    },
    {
      time: "11:41",
      who: "Mei Ling",
      table: "7",
      rounds: [
        {
          lines: [
            { item: "Laksa Penang", qty: 2 },
            { item: "Sirap Bandung", mods: ["Ais"] },
          ],
          sent: "11:42",
        },
      ],
    },
    {
      time: "11:43",
      who: "Aminah",
      rounds: [{ lines: [{ item: "Nasi Ayam", qty: 3 }, { item: "Roti Telur" }], sent: "11:44" }],
    },
  );

  // Each step at its own time, in order, as the shop's day went.
  const steps: { time: string; run: () => Promise<void> }[] = [];
  for (const plan of plans) {
    let order: Order | undefined;
    const staff = id[plan.who];
    steps.push({
      time: plan.time,
      run: async () => {
        order = await device.open(staff, plan.table);
      },
    });
    plan.rounds.forEach((round, index) => {
      const time = index === 0 ? plan.time : (round.sent ?? plan.time);
      steps.push({
        time,
        run: async () => {
          if (!order) throw new Error("order not open");
          order = await device.add(staff, order.id, round.lines);
        },
      });
      if (round.sent) {
        steps.push({
          time: round.sent,
          run: async () => {
            if (order) order = await device.sendToKitchen(staff, order);
          },
        });
      }
    });
    if (plan.bill) {
      const bill = plan.bill;
      steps.push({ time: bill, run: async () => order && device.printBill(staff, order.id) });
    }
    if (plan.paid) {
      const { time, method } = plan.paid;
      steps.push({ time, run: async () => order && device.pay(staff, order, method) });
      if (plan.table && time < "11:30") {
        steps.push({
          time: minutes(time, 2),
          run: async () => order && device.releaseTable(staff, order.id),
        });
      }
    }
  }
  steps.push({ time: "11:02", run: () => device.clock(id.Ali, "out") });
  steps.push({ time: "11:16", run: () => device.clock(id.Ali, "in") });
  steps.sort((a, b) => (a.time < b.time ? -1 : a.time > b.time ? 1 : 0));
  for (const step of steps) {
    await setTime(step.time, { ticking: true });
    await step.run();
  }
}
