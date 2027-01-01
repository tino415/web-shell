import { describe, expect, it } from "vitest";
import { describeDefinition } from "./definitions";
import { projectSource } from "./project-source";

function parametersOf(source: string) {
  const { diagram } = projectSource(source, () => undefined);
  return describeDefinition(diagram.definitions[0]!).parameters;
}

describe("a parameter that offers choices", () => {
  it("keeps them when it is read from the text", () => {
    const source = '(defcommand paint ((color choice "Color: " "red" "blue"))\n  (say color))';
    expect(parametersOf(source)).toEqual([
      { name: "color", kind: "choice", prompt: "Color: ", choices: ["red", "blue"] },
    ]);
  });

  it("is the only one that has any", () => {
    const source = '(defcommand paint ((color string "Color: " "red"))\n  (say color))';
    expect(parametersOf(source)).toEqual([{ name: "color", kind: "string", prompt: "Color: " }]);
  });
});
