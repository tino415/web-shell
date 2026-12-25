export function oneAtATime<Query, Result>(
  fetch: (query: Query) => Promise<Result>,
): (query: Query) => Promise<Result> {
  let running: Promise<unknown> = Promise.resolve();
  let newest = 0;
  return async (query) => {
    const turn = ++newest;
    await running;
    if (turn !== newest) throw new Error("a newer query took this one's turn");
    const answer = fetch(query);
    running = answer.catch(() => undefined);
    return answer;
  };
}
