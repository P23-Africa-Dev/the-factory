import { describe, expect, it } from "vitest";
import { buildFieldTripStopPopupHtml } from "@/lib/tracking/field-trip-popups";
import { stopMapsUrl, stopPlaceLine } from "@/lib/tracking/stop-place";

describe("stop place on the web", () => {
  it("shows the plus code and a landmark as context, not as the address", () => {
    expect(
      stopPlaceLine("Ilogbo Road, Ojo, Lagos", {
        precision: "street",
        plus_code: "F587+PFJ",
        landmark: { name: "Redeem Medical Center Annex", distance_m: 504 },
      }),
    ).toBe("Plus code F587+PFJ · near Redeem Medical Center Annex (500 m)");
    expect(stopPlaceLine("Plus code F587+PFJ, Ojo", { plus_code: "F587+PFJ" })).toBeNull();
    expect(stopPlaceLine("Anywhere", null)).toBeNull();
  });

  it("links to the exact spot", () => {
    expect(stopMapsUrl(6.4668414, 3.1636506)).toBe("https://www.google.com/maps/search/?api=1&query=6.466841,3.163651");
  });

  it("the live-map popup carries the place line and a Maps link, escaped", () => {
    const html = buildFieldTripStopPopupHtml({
      kind: "stop",
      label: "Ilogbo Road",
      placeLine: "Plus code F587+PFJ · near <Clinic>",
      latitude: 6.4668414,
      longitude: 3.1636506,
    });
    expect(html).toContain("near &lt;Clinic&gt;");
    expect(html).toContain("query=6.466841,3.163651");
    expect(html).toContain("Open in Google Maps");
  });
});
