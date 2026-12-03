import { describe, expect, it } from "vitest";
import { compare } from "./scenario";

const edit = { productId: "p1", name: "Nasi Lemak (changed)", price: 860 };
const device = (overrides: object = {}) => ({
  deviceId: "d",
  events: ["e1", "e2", "e3"],
  closedOrders: ["o1", "o2"],
  catalogRevision: 3,
  products: { p1: { name: "Nasi Lemak (changed)", price: 860 } },
  status: { state: "idle", rejected: [] },
  ...overrides,
});
const hub = { events: ["e1", "e2", "e3"], catalogRevision: 3 };

describe("whether the devices and the hub agree", () => {
  it("compares stock when the devices report it (ADR 0040)", () => {
    const stock = { p1: 7000, p2: -1000, p3: 0 };
    expect(
      compare({
        sold: ["o1", "o2"],
        edit,
        devices: { a: device({ stock }), b: device({ stock: { p2: -1000, p1: 7000 } }) },
        hub,
        stock,
      }),
    ).toEqual([]);
    expect(
      compare({
        sold: ["o1", "o2"],
        edit,
        devices: { a: device({ stock: { p1: 6000 } }) },
        hub,
        stock,
      }),
    ).toEqual(['a: stock [["p1",6000]], expected [["p1",7000],["p2",-1000]]']);
  });

  it("passes when both devices hold what the hub holds", () => {
    expect(
      compare({ sold: ["o1", "o2"], edit, devices: { a: device(), b: device() }, hub }),
    ).toEqual([]);
  });

  it("names every difference", () => {
    const problems = compare({
      sold: ["o1", "o2"],
      edit,
      devices: {
        a: device({ closedOrders: ["o1"], events: ["e1", "e2", "e9"] }),
        b: device({
          catalogRevision: 2,
          products: { p1: { name: "Nasi Lemak", price: 850 } },
          status: { state: "error", error: "Sync stopped", rejected: [{ id: "e2", reason: "x" }] },
        }),
      },
      hub,
    });
    expect(problems).toEqual([
      "a: 1 sold orders missing",
      "a: 1 hub events missing, 1 events not on the hub",
      "b: catalog revision 2, the hub's 3",
      'b: the changed product reads {"name":"Nasi Lemak","price":850}',
      'b: sync error "Sync stopped"',
      "b: the hub refused event e2: x",
    ]);
  });
});
