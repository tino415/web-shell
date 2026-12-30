import { describe, expect, it } from "vitest";
import { placesOf } from "./places";

describe("placesOf", () => {
  it("lists the session's folder, home and root before the visited ones", () => {
    const visited = ["/etc/nginx", "/home/dev", "/", "/srv", "/home/dev/exports"];
    expect(placesOf({ sessionDirectory: "/srv", home: "/home/dev", visited })).toEqual([
      { label: "This session's folder", path: "/srv" },
      { label: "Home", path: "/home/dev" },
      { label: "Root", path: "/" },
      { label: "nginx", path: "/etc/nginx" },
      { label: "exports", path: "/home/dev/exports" },
    ]);
  });

  it("has no home while the machine's home is not known", () => {
    const places = placesOf({ sessionDirectory: "/srv", home: undefined, visited: [] });
    expect(places.map((place) => place.label)).toEqual(["This session's folder", "Root"]);
  });

  it("has no session's folder without a session on the machine", () => {
    const places = placesOf({ sessionDirectory: undefined, home: "/home/dev", visited: ["/srv"] });
    expect(places.map((place) => place.label)).toEqual(["Home", "Root", "srv"]);
  });
});
