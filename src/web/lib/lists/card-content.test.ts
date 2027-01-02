import { describe, expect, it } from "vitest";
import { CardContent, type CardFact } from "./card-content.svelte";

const named = (value: string): CardFact[] => [{ name: "Ahead", value }];

async function cardOf(facts: () => CardFact[] | Promise<CardFact[]>): Promise<CardContent> {
  const card = new CardContent("main");
  await card.replaceUnlessOvertaken({ title: "main", facts });
  return card;
}

describe("CardContent", () => {
  it("reads its facts again on a refresh", async () => {
    let ahead = 3;
    const card = await cardOf(() => named(String(ahead)));
    expect(card.facts).toEqual(named("3"));
    ahead = 4;
    expect(card.facts).toEqual(named("3"));
    await card.refresh();
    expect(card.facts).toEqual(named("4"));
  });

  it("reads its facts again after an action, also after one that fails", async () => {
    let ahead = 0;
    const card = await cardOf(() => named(String(ahead)));
    await card.runAction({ label: "Commit", run: () => (ahead += 1) });
    expect(card.facts).toEqual(named("1"));
    const failing = card.runAction({
      label: "Commit",
      run: () => {
        ahead += 1;
        throw new Error("The hook failed");
      },
    });
    await expect(failing).rejects.toThrow("The hook failed");
    expect(card.facts).toEqual(named("2"));
  });

  it("keeps the facts of the newest refresh when an older one ends later", async () => {
    const answers: ((facts: CardFact[]) => void)[] = [];
    let isOpen = false;
    const card = await cardOf(() =>
      isOpen ? new Promise((resolve) => answers.push(resolve)) : named("0"),
    );
    isOpen = true;
    const older = card.refresh();
    const newer = card.refresh();
    answers[1]!(named("2"));
    await newer;
    answers[0]!(named("1"));
    await older;
    expect(card.facts).toEqual(named("2"));
  });

  it("shows the newest thing when an older one reads its facts longer", async () => {
    let endOlder: (facts: CardFact[]) => void = () => undefined;
    const card = new CardContent("main");
    const older = card.replaceUnlessOvertaken({
      title: "older",
      facts: () => new Promise((resolve) => (endOlder = resolve)),
    });
    await card.replaceUnlessOvertaken({ title: "newer", facts: () => named("2") });
    endOlder(named("1"));
    await older;
    expect(card.title).toBe("newer");
    expect(card.facts).toEqual(named("2"));
  });

  it("shows another thing although the facts of the shown one are read again meanwhile", async () => {
    let endNext: (facts: CardFact[]) => void = () => undefined;
    const card = await cardOf(() => named("1"));
    const next = card.replaceUnlessOvertaken({
      title: "next",
      facts: () => new Promise((resolve) => (endNext = resolve)),
    });
    await card.refresh();
    endNext(named("2"));
    await next;
    expect(card.title).toBe("next");
    expect(card.facts).toEqual(named("2"));
  });
});
