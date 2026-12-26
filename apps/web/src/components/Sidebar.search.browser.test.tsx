import { ProjectId } from "@t3tools/contracts/baseSchemas";
import type * as Context from "effect/Context";
import { expect, it, vi } from "vite-plus/test";
import { cdp, page, userEvent } from "vite-plus/test/browser";

import "~/index.css";

import * as primaryAuth from "~/environments/primary/auth";
import { useSearchQueryHistoryStore } from "~/searchQueryHistoryStore";
import {
  ENVIRONMENT_ID,
  installFakeEnvironment,
  threadWithHistory,
  type FakeDriver,
} from "../../test/fakeEnvironment";
import { openApp } from "../../test/openApp";

vi.mock("~/environments/primary/auth", { spy: true });
vi.mock("~/components/ThreadRouteView", () => ({ ThreadRouteView: () => null }));

vi.mock("../../../../packages/client-runtime/src/connection/driver.ts", async (importOriginal) => {
  const [actual, { fakeDriver }, Layer] = await Promise.all([
    importOriginal<{ readonly ConnectionDriver: Context.Key<unknown, FakeDriver> }>(),
    import("../../test/fakeEnvironment"),
    import("effect/Layer"),
  ]);
  return { ...actual, layer: Layer.succeed(actual.ConnectionDriver, fakeDriver) };
});

const first = threadWithHistory("search-first", 1);
const second = threadWithHistory("search-second", 1);
const storageKey = "t3code:thread-search-history:v1";

// Mounts the whole app on the second thread with `history` as the saved recent searches.
// Each test mounts its own app: one long flow overran the per-test timeout on slow CI runners.
async function openSearchApp(
  history: ReadonlyArray<string> = [],
  options?: Parameters<typeof installFakeEnvironment>[1],
) {
  await using stack = new AsyncDisposableStack();
  const searchHistory = useSearchQueryHistoryStore.getState();
  searchHistory.clear();
  for (const query of history) searchHistory.remember(query);
  stack.use(installFakeEnvironment([first, second], options));
  stack.use(
    vi
      .spyOn(primaryAuth, "resolveInitialServerAuthGateState")
      .mockResolvedValue({ status: "authenticated" }),
  );
  await page.viewport(1400, 900);
  const screen = stack.use(await openApp(`/${ENVIRONMENT_ID}/${second.id}`));
  await vi.waitFor(() => {
    expect(screen.router.state.location.pathname).toBe(`/${ENVIRONMENT_ID}/${second.id}`);
  });
  return {
    app: stack.move(),
    router: screen.router,
    search: screen.getByRole("combobox", { name: "Search threads" }),
    results: screen.getByRole("listbox", { name: "Thread search results" }),
    recent: screen.getByRole("listbox", { name: "Recent searches" }),
    clearHistory: screen.getByRole("button", { name: "Clear search history" }),
    removeRecent: (query: string) => screen.getByRole("button", { name: `Remove ${query}` }),
    clearSearch: screen.getByRole("button", { name: "Clear thread search" }),
  };
}

it("keeps the search query and results after opening a result", async () => {
  const { app, router, search, results } = await openSearchApp();
  await using _app = app;
  await userEvent.fill(search, "search-");
  await expect.element(results.getByRole("option")).toHaveLength(2);

  await results.getByRole("option", { name: new RegExp(first.title) }).click();
  await vi.waitFor(() => {
    expect(router.state.location.pathname).toBe(`/${ENVIRONMENT_ID}/${first.id}`);
  });
  await expect.element(search).toHaveValue("search-");
  await expect.element(results.getByRole("option")).toHaveLength(2);

  // The mounted second row moves up, and a click on it must use its new place and query.
  await userEvent.fill(search, "search-second");
  await expect.element(results.getByRole("option")).toHaveLength(1);
  await results.getByRole("option", { name: new RegExp(second.title) }).click();
  await vi.waitFor(() => {
    expect(router.state.location.pathname).toBe(`/${ENVIRONMENT_ID}/${second.id}`);
  });
  expect(useSearchQueryHistoryStore.getState().queries[0]).toBe("search-second");
});

it("finds threads by the project group's name their rows show", async () => {
  const repositoryIdentity = {
    canonicalKey: "github.com/acme/render",
    locator: {
      source: "git-remote" as const,
      remoteName: "origin",
      remoteUrl: "https://github.com/acme/render.git",
    },
    name: "render",
    displayName: "acme/render",
  };
  // A group takes the repository's name only once it holds a second copy.
  const { app, search, results } = await openSearchApp([], {
    repositoryIdentity,
    extraProjects: [
      { id: ProjectId.make("project-render-copy"), title: "render-copy", repositoryIdentity },
    ],
  });
  await using _app = app;
  await userEvent.fill(search, "acme");
  await expect.element(results.getByRole("option")).toHaveLength(2);
});

it("reopens and clears recent searches", async () => {
  const { app, search, results, recent, clearSearch, clearHistory } = await openSearchApp([
    "search-",
  ]);
  await using _app = app;
  await expect.element(recent).not.toBeInTheDocument();
  await search.click();
  const saved = recent.getByRole("option", { name: "search-", exact: true });
  await expect.element(saved).toBeVisible();
  await userEvent.fill(search, "no matching thread");
  await userEvent.keyboard("{Escape}");
  await expect.element(search).toHaveValue("");
  await expect.element(search).not.toHaveFocus();
  await expect.element(recent).not.toBeInTheDocument();
  await search.click();
  await expect.element(recent.getByRole("option", { name: "no matching thread" })).toBeVisible();
  await saved.click();
  await expect.element(search).toHaveValue("search-");
  await expect.element(search).toHaveFocus();
  await expect.element(results.getByRole("option")).toHaveLength(2);
  await clearSearch.click();
  await expect.element(search).not.toHaveFocus();
  await expect.element(recent).not.toBeInTheDocument();
  await search.click();
  await expect.element(saved).toHaveLength(1);
  await userEvent.keyboard("{ArrowDown}{Enter}");
  await expect.element(search).toHaveValue("search-");
  await userEvent.keyboard("{Escape}");
  await expect.element(recent).not.toBeInTheDocument();
  await search.click();
  await clearHistory.click();
  await expect.element(search).toHaveFocus();
  await expect.element(search).toHaveValue("");
  await expect.element(recent).not.toBeInTheDocument();
});

it("leaves search from the clear button by mouse and keyboard", async () => {
  const { app, search, recent, clearSearch } = await openSearchApp(["search-"]);
  await using _app = app;
  const threadRow = document.querySelector("[data-thread-item]") as HTMLElement;
  await search.click();
  await expect.element(recent).toBeVisible();
  await expect.element(threadRow).not.toBeVisible();
  await clearSearch.click();
  await expect.element(recent).not.toBeInTheDocument();
  // Mounting every row again here made leaving search wait on the length of the list.
  await expect.element(threadRow).toBeVisible();
  await expect.element(clearSearch).not.toBeInTheDocument();
  for (const key of ["{Enter}", "{Escape}"]) {
    await userEvent.fill(search, "search-");
    await userEvent.keyboard("{Tab}");
    await expect.element(clearSearch).toHaveFocus();
    await userEvent.keyboard(key);
    await expect.element(search).toHaveFocus();
    await expect.element(search).toHaveValue("");
    await expect.element(recent).not.toBeInTheDocument();
    // The field never lost focus, so nothing but the click can open the list again.
    await search.click();
    await expect.element(recent).toBeVisible();
    await userEvent.keyboard("{Tab}{Enter}");
    await expect.element(search).toHaveFocus();
    await expect.element(recent).not.toBeInTheDocument();
    await userEvent.keyboard("{ArrowDown}");
    await expect
      .element(recent.getByRole("option", { name: "search-" }))
      .toHaveAttribute("aria-selected", "true");
  }
});

it("removes one recent search and keeps the rest open", async () => {
  const { app, search, recent, removeRecent } = await openSearchApp([
    "fourth",
    "third",
    "second",
    "first",
  ]);
  await using _app = app;
  await search.click();
  await expect.element(recent.getByRole("option")).toHaveLength(4);
  await recent.getByRole("option", { name: "second" }).hover();
  await removeRecent("second").click();
  await expect.element(recent.getByRole("option", { name: "second" })).not.toBeInTheDocument();
  await expect.element(recent.getByRole("option")).toHaveLength(3);
  await expect.element(search).toHaveFocus();
  await expect.element(search).toHaveValue("");
  // Screen readers can focus the button itself.
  const focusRemoveFirst = async () => {
    const button = removeRecent("first").element() as HTMLElement;
    button.focus();
    // Reopening fades the list in from fully transparent.
    await vi.waitFor(() => {
      expect(button.checkVisibility({ opacityProperty: true })).toBe(true);
    });
  };
  await focusRemoveFirst();
  await userEvent.keyboard("{Escape}");
  await expect.element(search).toHaveFocus();
  await expect.element(recent).not.toBeInTheDocument();
  await search.click();
  await expect.element(recent).toBeVisible();
  await focusRemoveFirst();
  await userEvent.keyboard("{Enter}");
  await expect.element(recent.getByRole("option")).toHaveLength(2);
  await expect.element(search).toHaveFocus();
  await userEvent.keyboard("{ArrowDown}{Delete}");
  await expect.element(recent.getByRole("option")).toHaveLength(1);
  await userEvent.keyboard("{Delete}");
  await expect.element(recent).not.toBeInTheDocument();
  expect(useSearchQueryHistoryStore.getState().queries).toEqual([]);
});

it("shares recent searches across tabs and keeps them for the session when storage is full", async () => {
  const { app, router, search, results, recent, clearHistory } = await openSearchApp();
  await using _app = app;
  localStorage.setItem(
    storageKey,
    JSON.stringify({ state: { queries: ["other tab"] }, version: 0 }),
  );
  await userEvent.fill(search, "current tab");
  await userEvent.keyboard("{Escape}");
  await search.click();
  await expect.element(recent.getByRole("option", { name: "other tab" })).toBeVisible();
  localStorage.removeItem(storageKey);
  window.dispatchEvent(new StorageEvent("storage", { key: storageKey, storageArea: localStorage }));
  await expect.element(recent).not.toBeInTheDocument();

  const setItem = Storage.prototype.setItem;
  using _quota = vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (
    this: Storage,
    key,
    value,
  ) {
    if (key === storageKey) throw new DOMException("Storage is full", "QuotaExceededError");
    setItem.call(this, key, value);
  });
  await userEvent.fill(search, "search-");
  await results.getByRole("option", { name: new RegExp(first.title) }).click();
  await vi.waitFor(() => {
    expect(router.state.location.pathname).toBe(`/${ENVIRONMENT_ID}/${first.id}`);
  });
  await userEvent.fill(search, "session only");
  await userEvent.keyboard("{Escape}");
  await expect.element(search).toHaveValue("");
  await search.click();
  await expect.element(recent.getByRole("option", { name: "search-" })).toBeVisible();
  await expect.element(recent.getByRole("option", { name: "session only" })).toBeVisible();
  await clearHistory.click();
  await expect.element(recent).not.toBeInTheDocument();
});

it("widens the sidebar's touch targets without covering each other", async () => {
  const touch = async (enabled: boolean) => {
    await cdp().send("Emulation.setTouchEmulationEnabled", { enabled, maxTouchPoints: 1 });
  };
  await touch(true);
  await using _touch = { [Symbol.asyncDispose]: () => touch(false) };
  const { app, search, removeRecent } = await openSearchApp(["second", "first"]);
  await using _app = app;
  const projectsLocator = page.getByRole("combobox", { name: "Projects" });
  await expect.element(projectsLocator).toBeVisible();
  const projects = projectsLocator.element();
  const newThread = page.getByRole("button", { name: "New thread" }).element();
  const hit = (x: number, y: number) => document.elementFromPoint(x, y)?.closest("button");
  const box = newThread.getBoundingClientRect();
  expect(hit(box.left + box.width / 2, box.bottom + 8)).toBe(newThread);
  const edge = projects.getBoundingClientRect();
  expect(hit(edge.right - 2, edge.top + edge.height / 2)).toBe(projects);

  await search.click();
  await expect.element(removeRecent("first")).toBeVisible();
  await Promise.all(document.getAnimations().map((animation) => animation.finished));
  const remove = removeRecent("first").element();
  const row = remove.closest("li")!.getBoundingClientRect();
  const x = remove.getBoundingClientRect().left + remove.getBoundingClientRect().width / 2;
  expect(hit(x, row.top + 1)).toBe(remove);
  expect(hit(x, row.bottom - 1)).toBe(remove);
});
