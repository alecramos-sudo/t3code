import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { threadSearchMatchKey } from "@t3tools/client-runtime/state/thread-search";
import { useGT } from "gt-react";
import { ArrowUpLeftIcon, XIcon } from "lucide-react";
import { useLayoutEffect, useRef, type ComponentProps, type RefObject } from "react";
import { createStore, useStore } from "zustand";

import { cn } from "~/lib/utils";
import { textDirection } from "../../textDirection";
import { createSidebarListMotion } from "../Sidebar.motion";
import { Button } from "../ui/button";
import { SidebarMenuButton } from "../ui/sidebar";
import { SidebarSearchResultRow } from "./SidebarThreadRow";

type RowProps = ComponentProps<typeof SidebarSearchResultRow>;

/** Kept outside React state so moving the highlight renders the results, not the whole sidebar. */
export const createSearchHighlight = () =>
  createStore(() => ({
    /** The highlighted result, by key so rows that arrive late do not move it under Enter. */
    key: null as string | null,
    isKeyboard: false,
    scrollIntoView: true,
  }));

export type SearchHighlight = ReturnType<typeof createSearchHighlight>;

/** The first thread result stands in for a missing highlight; recent searches have none. */
export const activeSearchResultIndex = (
  keys: ReadonlyArray<string>,
  key: string | null,
  isRecent: boolean,
) => {
  const index = key === null ? -1 : keys.indexOf(key);
  return isRecent ? index : Math.max(0, index);
};

export const searchResultElementId = (index: number) => `sidebar-thread-search-result-${index}`;

/** Fades in a list that takes the place of another one in the sidebar. */
export const SIDEBAR_LIST_SWAP_CLASS =
  "transition-opacity duration-150 ease-out starting:opacity-0 motion-reduce:transition-none";

const scrollRecentSearchIntoView = (node: HTMLElement | null) => {
  node?.scrollIntoView({ block: "nearest" });
};

export function SidebarRecentSearches(props: {
  queries: ReadonlyArray<string>;
  highlight: SearchHighlight;
  onHighlight: (index: number) => void;
  onSelect: (query: string) => void;
  onRemove: (query: string) => void;
}) {
  const gt = useGT();
  const activeIndex = useStore(props.highlight, ({ key }) =>
    activeSearchResultIndex(props.queries, key, true),
  );
  const isKeyboard = useStore(props.highlight, (state) => state.isKeyboard);
  const listMotionRef = useRef<ReturnType<typeof createSidebarListMotion> | null>(null);
  const attachListMotionRef = (node: HTMLUListElement) => {
    const motion = createSidebarListMotion(node);
    listMotionRef.current = motion;
    return () => {
      motion.dispose();
      listMotionRef.current = null;
    };
  };
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- measures the committed rows so the ones below a removed search slide up
  useLayoutEffect(() => {
    listMotionRef.current?.update(true);
  });
  return (
    <ul
      ref={attachListMotionRef}
      id="sidebar-thread-search-results"
      role="listbox"
      aria-label={gt`Recent searches`}
      className="relative flex flex-col gap-px"
    >
      {props.queries.map((query, index) => (
        <li
          key={query}
          role="presentation"
          className="group/recent-search relative"
          ref={index === 0 ? scrollRecentSearchIntoView : undefined}
          onMouseMove={() => props.onHighlight(index)}
        >
          <SidebarMenuButton
            type="button"
            role="option"
            tabIndex={-1}
            id={searchResultElementId(index)}
            aria-selected={activeIndex === index}
            isActive={activeIndex === index}
            ref={activeIndex === index && isKeyboard ? scrollRecentSearchIntoView : undefined}
            onPointerDown={(event) => event.preventDefault()}
            onClick={() => props.onSelect(query)}
          >
            <span className="min-w-0 flex-1 truncate" dir={textDirection(query) ?? "auto"}>
              {query}
            </span>
            <ArrowUpLeftIcon
              aria-hidden
              className={cn(
                "size-3.5 any-pointer-coarse:me-6 rtl:-scale-x-100",
                // The remove button takes its place, or sits beside it where nothing hovers.
                activeIndex === index
                  ? "not-any-pointer-coarse:opacity-0"
                  : "opacity-60 not-any-pointer-coarse:group-focus-within/recent-search:opacity-0 not-any-pointer-coarse:group-hover/recent-search:opacity-0",
              )}
            />
          </SidebarMenuButton>
          <span
            className={cn(
              // Clips the button's 44px touch target, which would cover the rows above and below.
              "pointer-events-none absolute inset-y-0 end-0 flex items-center overflow-clip ps-2 pe-1 any-pointer-coarse:opacity-100",
              activeIndex !== index &&
                "opacity-0 group-focus-within/recent-search:opacity-100 group-hover/recent-search:opacity-100",
            )}
          >
            <Button
              type="button"
              size="icon-xs"
              variant="ghost-muted"
              tabIndex={-1}
              className="pointer-events-auto"
              aria-label={gt`Remove ${{ name: query }}`}
              // Keeps focus in the search field, which holds this list open.
              onPointerDown={(event) => event.preventDefault()}
              onClick={() => props.onRemove(query)}
            >
              <XIcon />
            </Button>
          </span>
        </li>
      ))}
    </ul>
  );
}

const EMPTY_PROVIDER_ENTRIES: RowProps["providerEntryByInstanceId"] = new Map();

export function SidebarThreadSearchResults({
  listRef,
  ...props
}: {
  listRef: RefObject<HTMLUListElement | null>;
  results: ReadonlyArray<EnvironmentThreadShell>;
  resultKeys: ReadonlyArray<string>;
  highlight: SearchHighlight;
  /** A highlight that left the results, which scrolls into view if it comes back. */
  lostHighlightKey: string | null;
  routeThreadKey: string | null;
  settledThreadKeys: ReadonlySet<string>;
  projectByKey: ReadonlyMap<string, NonNullable<RowProps["project"]>>;
  projectIconFallbacksByKey: ReadonlyMap<string, NonNullable<RowProps["projectIconFallbacks"]>>;
  projectDisplayNameByKey: ReadonlyMap<string, string>;
  environmentLabelById: ReadonlyMap<string, string>;
  environmentMachineById: ReadonlyMap<string, RowProps["environmentMachine"]>;
  providerEntriesByEnvironment: ReadonlyMap<string, RowProps["providerEntryByInstanceId"]>;
  matchByKey: ReadonlyMap<string, NonNullable<RowProps["searchMatch"]>>;
  searchQuery: string;
  searchMatchQuery: string;
  onHighlight: RowProps["onHighlight"];
  onSelect: RowProps["onSelect"];
  onContextMenu: RowProps["onContextMenu"];
  onFileDropThreads: RowProps["onFileDropThreads"];
}) {
  const gt = useGT();
  const highlight = useStore(props.highlight);
  const activeIndex = activeSearchResultIndex(props.resultKeys, highlight.key, false);
  const scrollIntoView = highlight.scrollIntoView || highlight.key === props.lostHighlightKey;
  return (
    <ul
      ref={listRef}
      id="sidebar-thread-search-results"
      role="listbox"
      aria-label={gt`Thread search results`}
      className={cn("flex flex-col gap-px", SIDEBAR_LIST_SWAP_CLASS)}
    >
      {props.results.map((thread, index) => {
        const threadKey = scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id));
        const projectKey = `${thread.environmentId}:${thread.projectId}`;
        const isHighlighted = activeIndex === index;
        const searchMatch =
          props.matchByKey.get(
            threadSearchMatchKey({ environmentId: thread.environmentId, threadId: thread.id }),
          ) ?? null;
        const hasPullRequest =
          thread.linkedPullRequest != null ||
          thread.branchPullRequest != null ||
          (thread.pullRequests?.length ?? 0) > 0;
        return (
          <SidebarSearchResultRow
            key={threadKey}
            isSettled={props.settledThreadKeys.has(threadKey)}
            thread={thread}
            project={props.projectByKey.get(projectKey) ?? null}
            projectIconFallbacks={props.projectIconFallbacksByKey.get(projectKey)}
            projectDisplayName={props.projectDisplayNameByKey.get(projectKey) ?? null}
            environmentLabel={props.environmentLabelById.get(thread.environmentId) ?? null}
            environmentMachine={props.environmentMachineById.get(thread.environmentId) ?? "server"}
            providerEntryByInstanceId={
              props.providerEntriesByEnvironment.get(thread.environmentId) ?? EMPTY_PROVIDER_ENTRIES
            }
            isHighlighted={isHighlighted}
            isKeyboardHighlighted={isHighlighted && highlight.isKeyboard}
            scrollIntoView={isHighlighted && scrollIntoView}
            isRouteActive={props.routeThreadKey === threadKey}
            resultId={searchResultElementId(index)}
            resultIndex={index}
            searchMatch={searchMatch}
            // Rows get only the queries they show, so typing does not render the others.
            searchQuery={hasPullRequest ? props.searchQuery : ""}
            searchMatchQuery={searchMatch ? props.searchMatchQuery : ""}
            onHighlight={props.onHighlight}
            onSelect={props.onSelect}
            onContextMenu={props.onContextMenu}
            onFileDropThreads={props.onFileDropThreads}
          />
        );
      })}
    </ul>
  );
}
