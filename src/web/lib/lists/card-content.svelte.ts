import type { CalledFrom } from "./called-from";
import type { Tone } from "./list-content.svelte";

export interface CardFact {
  name: string;
  value: string;
  tone?: Tone;
  isCode?: boolean;
  run?: () => unknown;
}

export interface CardAction {
  label: string;
  losesWork?: boolean;
  run: () => unknown;
}

type FactSource = () => readonly CardFact[] | Promise<readonly CardFact[]>;

export interface CardSpec {
  title: string;
  kind?: string;
  facts: FactSource;
  actions?: readonly CardAction[];
  from?: CalledFrom;
}

const noActions: readonly CardAction[] = [];

export class CardContent {
  facts = $state.raw<readonly CardFact[]>([]);
  private spec = $state.raw<CardSpec>();
  private latestReplace = 0;
  private replacesUnderWay = 0;
  private latestRefresh = 0;

  constructor(readonly openedAs: string) {}

  get hasNothingToShow(): boolean {
    return this.spec === undefined && this.replacesUnderWay === 0;
  }

  get title(): string {
    return this.spec?.title ?? "";
  }

  get kind(): string | undefined {
    return this.spec?.kind;
  }

  get actions(): readonly CardAction[] {
    return this.spec?.actions ?? noActions;
  }

  get from(): CalledFrom | undefined {
    return this.spec?.from;
  }

  async replaceUnlessOvertaken(spec: CardSpec): Promise<"replaced" | "overtaken"> {
    this.latestReplace += 1;
    const replace = this.latestReplace;
    const facts = await this.factsToReplaceWith(spec);
    if (replace !== this.latestReplace) return "overtaken";
    this.latestRefresh += 1;
    this.spec = spec;
    this.facts = facts;
    return "replaced";
  }

  async refresh(): Promise<void> {
    this.latestRefresh += 1;
    const refresh = this.latestRefresh;
    const facts = (await this.spec?.facts()) ?? [];
    if (refresh === this.latestRefresh) this.facts = facts;
  }

  async runAction(action: CardAction): Promise<void> {
    try {
      await action.run();
    } catch (error) {
      await this.refresh().catch(() => undefined);
      throw error;
    }
    await this.refresh();
  }

  private async factsToReplaceWith(spec: CardSpec): Promise<readonly CardFact[]> {
    this.replacesUnderWay += 1;
    try {
      return await spec.facts();
    } finally {
      this.replacesUnderWay -= 1;
    }
  }
}
