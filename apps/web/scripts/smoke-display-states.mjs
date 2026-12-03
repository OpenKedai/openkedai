/**
 * The display states the smoke test posts as a till would (`POST /api/display/state`), each with
 * the screen it should bring up and something to wait for on it. Amounts are integer sen and
 * made up for the test, as a till would send them; the page computes nothing from them.
 */

/** The longest name a line may carry (100 characters), to see it wrap. */
export const LONG_NAME =
  "Nasi Kandar Istimewa dengan Ayam Goreng Berempah, Telur Masin, Sotong, Bendi dan Kuah Campur Banjir";

const line = (id, name, quantity, amount, extra = {}) => ({
  id,
  name,
  quantity,
  options: [],
  amount,
  ...extra,
});

/** A café's order: tax and service charge on top, a line discount. */
function cafe(lines) {
  const subtotal = lines.reduce((sum, item) => sum + item.amount, 0);
  const discountTotal = lines.reduce((sum, item) => sum + (item.discount ?? 0), 0);
  const base = subtotal - discountTotal;
  const service = Math.round(base / 10);
  const tax = Math.round((base * 6) / 100);
  return {
    lines,
    subtotal,
    discountTotal,
    serviceCharge: { rateBasisPoints: 1000, amount: service },
    taxes: [{ code: "SR6", rateBasisPoints: 600, tax }],
    pricesIncludeTax: false,
    total: base + service + tax,
  };
}

const FIRST = [
  line("l1", "Nasi Lemak Ayam Berempah", 2, 2580, { options: ["Telur mata", "Sambal lebih"] }),
  line("l2", "Teh Tarik", 1, 320, { options: ["Kurang manis", "Ais"] }),
  line("l3", "炒粿条 Char Kuey Teow", 1, 1100, { discount: 110 }),
];

const MORE_NAMES = [
  ["Roti Canai", 150],
  ["海南鸡饭 Hainanese Chicken Rice", 1050],
  ["Mee Goreng Mamak", 900],
  ["Kopi O Kosong", 250],
  [LONG_NAME, 2290],
  ["肉骨茶", 1880],
  ["Cendol Durian", 750],
  ["Milo Dinosaur", 680],
  ["Roti Bakar Kaya Mentega", 420],
  ["Air Sirap Bandung", 380],
  ["叉烧包 Char Siu Bao", 480],
  ["Laksa Penang", 950],
  ["Teh O Ais Limau", 330],
  ["Kuih Lapis", 200],
  ["Rojak Buah", 650],
  ["Nasi Goreng Kampung", 1000],
  ["Sirap Selasih", 300],
];

export function displayStates() {
  const order = cafe(FIRST);
  const orderMore = cafe([...FIRST, line("l4", "Kopi O Kosong", 2, 500)]);
  const long = cafe([
    ...FIRST,
    ...MORE_NAMES.map(([name, amount], index) =>
      line(`m${index}`, name, index % 4 === 0 ? 2 : 1, index % 4 === 0 ? amount * 2 : amount),
    ),
  ]);
  const shop = {
    lines: [
      line("s1", "Milo Tin 1kg", 1, 1890),
      line("s2", "Beras Wangi Jasmine 5kg", 2, 5380, { discount: 500 }),
      line("s3", "Udang Harimau", 0.345, 1028, { unit: "kg" }),
      line("s4", "老抽 Dark Soy Sauce 640ml", 1, 690),
    ],
    subtotal: 8988,
    discountTotal: 500,
    serviceCharge: { rateBasisPoints: 0, amount: 0 },
    taxes: [{ code: "SR6", rateBasisPoints: 600, tax: 480 }],
    pricesIncludeTax: true,
    total: 8488,
  };
  const text = (value) => (display) => display.getByText(value, { exact: false }).first().waitFor();
  return {
    idle: { state: { phase: "idle" }, screen: "idle", ready: text("Kedai Kopi Aminah") },
    order: { state: { phase: "order", order }, screen: "order", ready: text("Char Kuey Teow") },
    orderMore: {
      state: { phase: "order", order: orderMore },
      screen: "order",
      ready: text("Kopi O Kosong"),
    },
    orderLong: {
      state: { phase: "order", order: long },
      screen: "order",
      ready: text("Sirap Selasih"),
    },
    orderShop: { state: { phase: "order", order: shop }, screen: "order", ready: text("0.345 kg") },
    payCash: {
      state: {
        phase: "payment",
        order: long,
        payment: { due: 4510, method: "cash", tendered: 5000, change: 490 },
      },
      screen: "payment",
      ready: text("RM4.90"),
    },
    payCard: {
      state: {
        phase: "payment",
        order: long,
        payment: { due: 1504, method: "card", part: { number: 2, count: 3 } },
      },
      screen: "payment",
      ready: text("RM15.04"),
    },
    payQrStatic: {
      state: {
        phase: "payment",
        order,
        payment: { due: 4510, method: "qr", qr: { kind: "static" } },
      },
      screen: "payment",
      ready: (display) => display.locator("[data-testid=display-qr] img").waitFor(),
    },
    payQrPayment: {
      state: {
        phase: "payment",
        order,
        payment: {
          due: 4512,
          method: "qr",
          qr: {
            kind: "payment",
            data: "00020101021226580014A0000006150001010689000402DUITNOW-SMOKE-TEST5204581253034585405451.125802MY5917KEDAI KOPI AMINAH6012KUALA LUMPUR6304ABCD",
          },
        },
      },
      screen: "payment",
      ready: (display) => display.locator("[data-testid=display-qr] svg").waitFor(),
    },
    thanks: {
      state: { phase: "thanks", thanks: { paid: 4510, change: 490 } },
      screen: "thanks",
      ready: (display) => display.getByTestId("display-thanks-change").waitFor(),
    },
  };
}
