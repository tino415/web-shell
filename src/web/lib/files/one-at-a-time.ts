export interface OneAtATime<Query, Result> {
  ask(query: Query): Promise<Result>;
  dropWaiting(): void;
}

export function oneAtATime<Query, Result>(
  fetch: (query: Query) => Promise<Result>,
): OneAtATime<Query, Result> {
  let running: Promise<unknown> = Promise.resolve();
  let newest = 0;
  return {
    async ask(query) {
      const turn = ++newest;
      await running;
      if (turn !== newest) throw new Error("the query lost its turn");
      const answer = fetch(query);
      running = answer.catch(() => undefined);
      return answer;
    },
    dropWaiting() {
      newest++;
    },
  };
}
