import { type Receipt, sen } from "@openkedai/core";
import { createTranslator } from "@openkedai/i18n";
import { expect, describe as group, it } from "vitest";
import { describe } from "../describe";
import { PROFILE_58MM, PROFILE_80MM } from "../profile";
import { kitchenTicket, kitchenTicketJob, testPageJob } from "./kitchen";
import { receiptJob } from "./receipt";

const t = createTranslator("en");
const currency = { symbol: "RM", minorUnits: 2 };
const hex = (bytes: Uint8Array) =>
  [...bytes]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join(" ")
    .replace(/(.{96})/g, "$1\n");

/** V1 from the test vectors: dine-in, card 10.00 then cash, 5-sen rounding on the cash. */
const v1: Receipt = {
  outletName: "Kedai Kopi Aminah",
  outletAddress: "12 Jalan Bunga Raya, 50250 Kuala Lumpur",
  outletPhone: "03-1234 5678",
  header: "",
  footer: "Terima kasih! Sila datang lagi.",
  taxRegistrationNumber: "W10-1808-32000123",
  receiptNumber: "K1-T1-0001",
  issuedAt: "2026-10-27T12:30:00+08:00",
  staffName: "Aminah",
  channel: "dine_in",
  tableNumber: "12",
  lines: [
    {
      lineId: "l1",
      name: "Nasi Lemak",
      quantity: 1,
      modifiers: ["Telur mata"],
      amount: sen(1290),
      discount: sen(0),
    },
    {
      lineId: "l2",
      name: "Teh Tarik",
      quantity: 1,
      modifiers: ["Panas", "Kurang manis"],
      note: "extra hot",
      amount: sen(320),
      discount: sen(0),
    },
  ],
  subtotal: sen(1610),
  discountTotal: sen(0),
  serviceCharge: { rateBasisPoints: 1000, amount: sen(161) },
  taxes: [{ code: "SR6", rateBasisPoints: 600, taxableAmount: sen(1610), tax: sen(97) }],
  pricesIncludeTax: false,
  total: sen(1868),
  rounding: sen(2),
  totalPaid: sen(1870),
  tenders: [
    { paymentId: "p1", method: "card", amount: sen(1000), reference: "AUTH 123" },
    { paymentId: "p2", method: "cash", amount: sen(870), tendered: sen(1000) },
  ],
  change: sen(130),
  eInvoiceQr: null,
};

group("receipt layout", () => {
  it("prints V1 on 80 mm paper (byte snapshot)", async () => {
    const bytes = receiptJob(v1, { profile: PROFILE_80MM, t, currency });
    await expect(describe(bytes)).toMatchFileSnapshot("./__snapshots__/v1-80mm.txt");
    await expect(hex(bytes)).toMatchFileSnapshot("./__snapshots__/v1-80mm.hex");
  });

  it("prints V1 on 58 mm paper, never wider than 32 columns", async () => {
    const bytes = receiptJob(v1, { profile: PROFILE_58MM, t, currency });
    const text = describe(bytes);
    await expect(text).toMatchFileSnapshot("./__snapshots__/v1-58mm.txt");
    for (const line of text.replace(/\[[^\]]*\]/g, "").split("\n"))
      expect(line.length).toBeLessThanOrEqual(32);
  });

  it("prints a card payment's approval code and last 4 digits within 32 columns (M12)", () => {
    const card = (cardBrand?: string) =>
      describe(
        receiptJob(
          {
            ...v1,
            tenders: [
              {
                paymentId: "p1",
                method: "card",
                name: "Card reader",
                amount: sen(1870),
                authCode: "A1B2C3",
                last4: "4242",
                ...(cardBrand && { cardBrand }),
              },
            ],
          },
          { profile: PROFILE_58MM, t: createTranslator("ms"), currency },
        ),
      );
    expect(card("visa")).toContain("  Kod lulus A1B2C3\n  VISA **** 4242");
    expect(card()).toContain("  Kad **** 4242");
    for (const line of card("mastercard")
      .replace(/\[[^\]]*\]/g, "")
      .split("\n"))
      expect(line.length).toBeLessThanOrEqual(32);
  });

  it("prints a retail sale without a channel line, and keeps one for retail at a table", async () => {
    const retail: Receipt = {
      ...v1,
      channel: "retail",
      tableNumber: undefined as never,
      serviceCharge: { rateBasisPoints: 0, amount: sen(0) },
      lines: [
        {
          lineId: "l1",
          name: "Milo 1kg",
          quantity: 2,
          modifiers: [],
          amount: sen(3780),
          discount: sen(0),
        },
        {
          lineId: "l2",
          name: "Custom amount",
          quantity: 1,
          modifiers: [],
          amount: sen(1000),
          discount: sen(0),
        },
      ],
      subtotal: sen(4780),
      taxes: [{ code: "NT", rateBasisPoints: 0, taxableAmount: sen(4780), tax: sen(0) }],
      pricesIncludeTax: true,
      total: sen(4780),
      rounding: sen(0),
      totalPaid: sen(4780),
      tenders: [{ paymentId: "p1", method: "cash", amount: sen(4780), tendered: sen(5000) }],
      change: sen(220),
    };
    const text = describe(receiptJob(retail, { profile: PROFILE_58MM, t, currency }));
    await expect(text).toMatchFileSnapshot("./__snapshots__/retail-58mm.txt");
    expect(text).not.toContain("Retail");
    expect(text).toContain("Served by Aminah\n--------");
    for (const line of text.replace(/\[[^\]]*\]/g, "").split("\n"))
      expect(line.length).toBeLessThanOrEqual(32);
    // A table number is still printed with its channel (none is expected on retail, but never lose it).
    const atTable = describe(
      receiptJob({ ...retail, tableNumber: "4" }, { profile: PROFILE_58MM, t, currency }),
    );
    expect(atTable).toContain("Retail - Table 4");
  });

  it("covers discounts, inclusive prices, QR, no table, and the drawer", () => {
    const bytes = receiptJob(
      {
        ...v1,
        receiptNumber: undefined as never,
        tableNumber: undefined as never,
        staffName: "",
        header: "Halal",
        footer: "",
        discountTotal: sen(161),
        pricesIncludeTax: true,
        rounding: sen(0),
        change: sen(0),
        eInvoiceQr: "https://myinvois.example/e/123",
      },
      {
        profile: { ...PROFILE_80MM, openDrawer: true, codePage: 16, cut: "full", qr: "image" },
        t,
        currency,
      },
    );
    const text = describe(bytes);
    expect(text).toContain("Discount");
    expect(text).not.toContain("SST SR6 6%  ");
    expect(text).toMatch(/\[ALIGN center\]\[IMAGE 576x\d+\]/);
    expect(text).toContain("Thank you!");
    expect(text).toContain("[CODEPAGE 16]");
    expect(text).toMatch(/\[CUT full\]\[DRAWER 0 25 250\]$/);
  });

  it("prints plugin payment names, order fields and receipt blocks (ADR 0018)", () => {
    const bytes = receiptJob(
      {
        ...v1,
        tenders: [{ paymentId: "p", method: "ewallet", name: "GrabPay", amount: sen(1868) }],
        fields: [{ label: "Car plate", value: "WXY 1234" }],
        blocks: [
          { id: "s:survey", text: "Rate us", qr: "https://x.my/r/K1-T1-0001" },
          { id: "s:note", text: "Follow us @kedai" },
          { id: "s:qr", qr: "https://x.my" },
        ],
      },
      { profile: { ...PROFILE_80MM, qr: "native" }, t, currency },
    );
    const text = describe(bytes);
    expect(text).toMatch(/GrabPay\s+18\.68/);
    expect(text).not.toContain("E-wallet");
    expect(text).toContain("Car plate: WXY 1234");
    const footer = text.indexOf("Terima kasih!");
    expect(text.indexOf("Rate us")).toBeGreaterThan(footer);
    expect(text).toContain("https://x.my/r/K1-T1-0001");
    expect(text).toContain("Follow us @kedai");
    expect(text.match(/\[QR PRINT\]/g)).toHaveLength(2);
  });

  it("leaves out the QR, the cut and the drawer when the printer can't do them", () => {
    const bytes = receiptJob(
      {
        ...v1,
        eInvoiceQr: "x",
        taxes: [],
        tenders: [{ paymentId: "p", method: "card", amount: sen(1868) }],
      },
      { profile: { ...PROFILE_58MM, qr: "none", openDrawer: true }, t, currency },
    );
    const text = describe(bytes);
    expect(text).not.toContain("[QR");
    expect(text).not.toContain("[IMAGE");
    expect(text).not.toContain("[CUT");
    expect(text).not.toContain("[DRAWER");
    expect(text).not.toContain("SST summary");
  });
});

group("split bills and bills printed before paying (ADR 0025)", () => {
  it("prints a part's own items, with a share of a shared item, and its seat", async () => {
    const part: Receipt = {
      ...v1,
      receiptNumber: "K1-T1-0001/1",
      part: { number: 1, count: 2, by: "items", seat: 2, billTotal: sen(2888) },
      lines: [
        {
          lineId: "l1",
          name: "Nasi Lemak",
          quantity: 1,
          modifiers: [],
          amount: sen(1290),
          discount: sen(0),
        },
        {
          lineId: "l2",
          name: "Satay platter",
          quantity: 1,
          modifiers: [],
          amount: sen(600),
          discount: sen(0),
          portion: { units: 1, of: 2 },
        },
      ],
    };
    const text = describe(receiptJob(part, { profile: PROFILE_58MM, t, currency }));
    await expect(text).toMatchFileSnapshot("./__snapshots__/part-58mm.txt");
    expect(text).toContain("Receipt K1-T1-0001/1");
    expect(text).toContain("Seat 2, part 1 of 2");
    expect(text).toContain("1 x Satay platter (1/2)");
    expect(text).not.toContain("Bill total");
  });

  it("prints the whole bill, then an equal part's share", () => {
    const part: Receipt = {
      ...v1,
      part: { number: 2, count: 3, by: "equal", billTotal: sen(1868) },
      total: sen(622),
    };
    const text = describe(receiptJob(part, { profile: PROFILE_80MM, t, currency }));
    expect(text).toContain("Part 2 of 3");
    expect(text).toMatch(/Bill total\s+18\.68/);
    expect(text.indexOf("Bill total")).toBeLessThan(text.indexOf("Subtotal"));
  });

  it("prints a bill with what is due, says it isn't a receipt, and keeps the drawer shut", () => {
    const bill: Receipt = { ...v1, receiptNumber: undefined, bill: { balance: sen(868) } } as never;
    const bytes = receiptJob(bill, { profile: { ...PROFILE_80MM, openDrawer: true }, t, currency });
    const text = describe(bytes);
    expect(text).toContain("BILL");
    expect(text).toMatch(/Balance due\s+RM8\.68/);
    expect(text).toContain("This is not a receipt");
    expect(text).not.toContain("[DRAWER");
    const paid = describe(
      receiptJob(v1, { profile: { ...PROFILE_80MM, openDrawer: true }, t, currency }),
    );
    expect(paid).toContain("[DRAWER");
  });
});

group("kitchen ticket", () => {
  const order = {
    id: "01JBQ5Z8X9K3M4N5P6Q7R8SABC",
    channel: "dine_in",
    tableNumber: "12",
    lines: [
      {
        lineId: "l1",
        name: "Nasi Lemak",
        quantity: 2,
        modifiers: [{ name: "Telur mata" }],
        note: "no cucumber",
      },
      {
        lineId: "l2",
        name: "Teh Tarik",
        quantity: 1,
        modifiers: [{ name: "Kurang manis" }],
        voided: { reason: "x" },
      },
      { lineId: "l3", name: "Roti Canai", quantity: 1, modifiers: [] },
    ],
  } as never;

  it("prints only the lines sent, large and without prices", async () => {
    const ticket = kitchenTicket(order, ["l1", "l2"], {
      staffName: "Aminah",
      time: "2026-10-27T12:31:00+08:00",
    });
    expect(ticket).toMatchObject({ reference: "SABC", tableNumber: "12", reprint: false });
    const bytes = kitchenTicketJob(ticket, { profile: PROFILE_80MM, t });
    await expect(describe(bytes)).toMatchFileSnapshot("./__snapshots__/kitchen-80mm.txt");
  });

  it("shows order fields marked for the kitchen", () => {
    const withFields = {
      ...(order as object),
      fields: [
        { fieldId: "d:pager", label: "Pager", value: "7", receipt: false, kitchen: true },
        {
          fieldId: "d:plate",
          label: "Car plate",
          value: "WXY 1234",
          receipt: true,
          kitchen: false,
        },
      ],
    } as never;
    const ticket = kitchenTicket(withFields, ["l1"], {
      staffName: "",
      time: "2026-10-27T12:31:00+08:00",
    });
    expect(ticket.fields).toEqual([{ label: "Pager", value: "7" }]);
    const text = describe(kitchenTicketJob(ticket, { profile: PROFILE_80MM, t }));
    expect(text).toContain("Pager: 7");
    expect(text).not.toContain("Car plate");
    expect(
      kitchenTicket(order, ["l1"], { staffName: "", time: "2026-10-27T12:31:00+08:00" }),
    ).not.toHaveProperty("fields");
  });

  it("marks reprints and uses the channel when there is no table", () => {
    const takeaway = { ...(order as object), tableNumber: undefined } as never;
    const ticket = kitchenTicket(takeaway, ["l3"], {
      staffName: "",
      time: "2026-10-27T12:31:00+08:00",
      reprint: true,
    });
    const text = describe(kitchenTicketJob(ticket, { profile: PROFILE_58MM, t }));
    expect(text).toContain("*** REPRINT ***");
    expect(text).toContain("Dine-in");
  });

  it("says where moved items came from", () => {
    const ticket = kitchenTicket(order, ["l1"], {
      staffName: "",
      time: "2026-10-27T12:31:00+08:00",
      movedFrom: "Table 5",
    });
    expect(ticket.movedFrom).toBe("Table 5");
    const text = describe(kitchenTicketJob(ticket, { profile: PROFILE_58MM, t }));
    expect(text).toContain("MOVED FROM Table 5");
    expect(text).toContain("Table 12");
  });
});

group("test page", () => {
  it("shows the column count and a ruler", () => {
    const text = describe(testPageJob({ profile: PROFILE_58MM, t, printerName: "Counter" }));
    expect(text).toContain("32 characters per line");
    expect(text).toContain("12345678901234567890123456789012\n");
    expect(
      describe(testPageJob({ profile: { ...PROFILE_58MM, qr: "none" }, t, printerName: "x" })),
    ).not.toContain("[QR");
  });
});
