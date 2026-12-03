import { describe, expect, it } from "vitest";
import { createDisplayPairing, displayAddress, tillDisplays } from "./display-pairing";
import type { ClientFactory, HubConnection, ShopDevice } from "./hub";

const device = (fields: Partial<ShopDevice>): ShopDevice =>
  ({
    id: "d",
    code: "T1",
    name: "Till",
    createdAt: "2026-12-02T00:00:00.000Z",
    lastSeenAt: null,
    removedAt: null,
    ...fields,
  }) as ShopDevice;

describe("Settings → Customer display", () => {
  it("lists only the displays that follow this till and aren't removed", () => {
    const devices = [
      device({ id: "t1", code: "T1" }),
      device({ id: "d1", code: "D1", kind: "display", registerId: "t1" }),
      device({ id: "d2", code: "D2", kind: "display", registerId: "t2" }),
      device({ id: "d3", code: "D3", kind: "display", registerId: "t1", removedAt: "2026-12-02" }),
    ];
    expect(tillDisplays(devices, "t1").map((entry) => entry.code)).toEqual(["D1"]);
  });

  it("gives the address to open without the code in its fragment", () => {
    expect(displayAddress({ link: "http://192.168.1.10:8080/display#code=ABCD-EFGH" })).toBe(
      "http://192.168.1.10:8080/display",
    );
  });
});

describe("a display's pairing code", () => {
  it("links to the address this till reaches the hub at", async () => {
    const connection = { url: "http://192.168.1.10:8080/", token: "t" } as HubConnection;
    const makeClient = (() => ({
      createDisplayPairingCode: async () => ({
        code: "ABCD-EFGH",
        expiresAt: "2026-12-02T10:10:00.000Z",
        addresses: ["http://10.0.0.5:8080", "http://192.168.1.10:8080"],
        link: "http://10.0.0.5:8080/display#code=ABCD-EFGH",
      }),
    })) as unknown as ClientFactory;
    const pairing = await createDisplayPairing(connection, makeClient);
    expect(pairing.link).toBe("http://192.168.1.10:8080/display#code=ABCD-EFGH");
    expect(pairing.addresses).toEqual(["http://192.168.1.10:8080", "http://10.0.0.5:8080"]);
  });
});
