import { useEffect, useState } from "react";

import { getCardsAddedToday, subscribeToCollectionChanges } from "../lib/anki";

export function DailyAnkiCount() {
  const [count, setCount] = useState<number | null>(null);

  useEffect(() => {
    let latestRequest = 0;

    async function refresh() {
      if (document.visibilityState === "hidden") return;
      const request = ++latestRequest;
      const count = await getCardsAddedToday().catch(() => null);
      if (request === latestRequest) setCount(count);
    }

    const unsubscribe = subscribeToCollectionChanges(refresh);
    document.addEventListener("visibilitychange", refresh);
    // Pick up Anki's day rollover and changes made outside this tab.
    const timer = setInterval(refresh, 60_000);
    void refresh();

    return () => {
      latestRequest++;
      unsubscribe();
      document.removeEventListener("visibilitychange", refresh);
      clearInterval(timer);
    };
  }, []);

  return (
    <span role="status">
      {count !== null ? (
        <span
          className="block rounded-full bg-base-200 px-2 py-1 text-center text-xs leading-tight text-base-content/80"
          title="Cards added today across all Anki decks"
        >
          <span className="font-semibold tabular-nums">{count.toLocaleString()}</span>{" "}
          {count === 1 ? "card" : "cards"}
          <span className="sr-only"> added in Anki</span> today
        </span>
      ) : null}
    </span>
  );
}
