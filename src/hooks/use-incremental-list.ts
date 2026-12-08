import * as React from "react";

/**
 * Renders a long list a page at a time: the first `pageSize` entries, then another page whenever
 * the sentinel (a "Load more" button after the list) scrolls near the viewport. Starts over when
 * the list changes, e.g. on a new search or filter.
 */
export const useIncrementalList = <Entry>(list: Entry[] | undefined, pageSize = 60) => {
  const [state, setState] = React.useState({ list, count: pageSize });
  // Reset during render rather than in an effect, so a new list never renders in full first.
  let count = state.count;
  if (state.list !== list) {
    count = pageSize;
    setState({ list, count });
  }
  const showMore = React.useCallback(() => setState((current) => ({ ...current, count: current.count + pageSize })), [pageSize]);
  const sentinel = React.useRef<HTMLButtonElement>(null);
  const hasMore = list !== undefined && count < list.length;
  React.useEffect(() => {
    if (!hasMore || !sentinel.current) return;
    const observer = new IntersectionObserver(([entry]) => entry.isIntersecting && showMore(), { rootMargin: "400px" });
    observer.observe(sentinel.current);
    return () => observer.disconnect();
  }, [hasMore, count, showMore]);
  return { visible: list?.slice(0, count), hasMore, showMore, sentinel };
};
