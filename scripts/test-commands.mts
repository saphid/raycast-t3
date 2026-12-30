import assert from "node:assert/strict";
import { createRequire, registerHooks } from "node:module";
import test, { after, afterEach, before, beforeEach } from "node:test";
import { act, createElement } from "react";
import { create } from "react-test-renderer";

const require = createRequire(import.meta.url);
const fixture = new URL("./command-fixture.ts", import.meta.url).href;
const clientUrl = new URL("../src/lib/t3.ts", import.meta.url).href;
registerHooks({
  resolve(specifier, context, next) {
    if (specifier === "@raycast/api") return { url: fixture, shortCircuit: true };
    const resolved = next(specifier, context);
    return resolved.url === clientUrl ? { url: fixture, shortCircuit: true } : resolved;
  },
});
assert.equal(require.resolve("../src/lib/t3.ts"), require.resolve("./command-fixture.ts"));
const { calls, replies, cache, List, Form, toastTitles } = require("./command-fixture.ts");
const { StartThreadForm } = require("../src/components/StartThreadForm.tsx");
const { ConnectionEmptyView } = require("../src/components/ConnectionEmptyView.tsx");
const { ProjectList } = require("../src/components/ProjectList.tsx");
const { WorkflowList } = require("../src/components/WorkflowList.tsx");
const { ScheduledTaskList } = require("../src/components/ScheduledTaskList.tsx");
const { ThreadList } = require("../src/components/ThreadList.tsx");
const { default: Environments } = require("../src/environments.tsx");

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
let view;
before(async () => {
  await act(() => {
    view = create(null);
  });
});
after(async () => {
  await act(() => view.unmount());
});
afterEach(async () => {
  await act(() => view.update(null));
  assert.deepEqual(
    calls.filter(({ tool }) => !replies.has(tool)),
    [],
    "unexpected tool calls",
  );
});

const show = async (element) => {
  await act(async () => view.update(element));
};
const rows = () => view.root.findAllByType(List.Item);
const titles = () => rows().map((row) => row.props.title);
const requests = (tool: string) => calls.filter((call) => call.tool === tool).map((call) => call.args);

beforeEach(() => {
  toastTitles.length = 0;
  calls.length = 0;
  cache.clear();
  replies.clear();
  replies.set("t3_environment_read", () => ({ environmentId: "local", label: "Studio" }));
  replies.set("t3_environment_links", () => ({ links: [] }));
});

function startChoices() {
  replies.set("t3_project_list", ({ environmentId = "local" }) => ({
    projects: [{ id: environmentId, title: "Docs", workspaceRoot: "/fixture" }],
    nextCursor: null,
  }));
  replies.set("orchestrator_capabilities", ({ environmentId = "local" }) => ({
    providers: [
      {
        providerInstanceId: "codex",
        displayName: "Codex",
        constraints: [],
        models: [{ id: environmentId, label: "Synthetic" }],
      },
    ],
  }));
}

function checkChoices(...machines: string[]) {
  const targets = machines.map((id) => (id === "local" ? {} : { environmentId: id }));
  assert.deepEqual(
    requests("t3_project_list"),
    targets.map((target) => ({ ...target, limit: 100 })),
  );
  assert.deepEqual(requests("orchestrator_capabilities"), targets);
  const options = (id: string) =>
    view.root
      .findByProps({ id })
      .findAllByType("Option")
      .map((item) => item.props.value);
  const selected = machines.at(-1);
  assert.deepEqual(options("project"), selected ? ["", selected] : [""]);
  assert.deepEqual(options("model"), selected ? ["codex\t" + selected] : []);
  assert.deepEqual(requests("t3_thread_launch"), []);
}

async function checkBlocked(message: string) {
  const actions = view.root
    .findByType(Form)
    .props.actions.props.children.filter((action) => action.type === "SubmitForm");
  assert.equal(actions.length, 2);
  for (const action of actions) await act(async () => action.props.onSubmit());
  assert.deepEqual(toastTitles, [message, message]);
  assert.deepEqual(requests("t3_thread_launch"), []);
}

test("Start Thread shows local choices while links hang but blocks both submit actions", async () => {
  startChoices();
  const local = Promise.withResolvers();
  const links = Promise.withResolvers();
  replies.set("t3_environment_read", () => local.promise);
  replies.set("t3_environment_links", () => links.promise);
  await show(createElement(StartThreadForm));
  checkChoices();
  await act(async () => local.resolve({ environmentId: "local", label: "Studio" }));
  checkChoices("local");
  assert.equal(view.root.findByType(Form).props.isLoading, true);
  await checkBlocked("Still connecting to T3 Code");
  await act(async () => links.resolve({ links: [{ environmentId: "linked", label: "Build box" }] }));
  checkChoices("local");
  assert.equal(view.root.findByType(Form).props.isLoading, false);
  await act(async () => view.root.findByProps({ id: "environment" }).props.onChange("linked"));
  checkChoices("local", "linked");
  await act(async () => view.root.findByProps({ id: "environment" }).props.onChange("local"));
  checkChoices("local", "linked", "local");
});

test("Start Thread retries late discovery failure and submits a local preset only on request", async () => {
  startChoices();
  const links = Promise.withResolvers();
  replies.set("t3_environment_links", () => links.promise);
  replies.set("t3_thread_launch", () => ({ threadId: "synthetic", projectId: "local" }));
  await show(createElement(StartThreadForm, { preset: { environmentId: "local", projectId: "local" } }));
  checkChoices("local");
  await act(async () => view.root.findByProps({ id: "prompt" }).props.onChange("Synthetic prompt"));
  await checkBlocked("Still connecting to T3 Code");
  await act(async () => links.reject(new Error("Offline")));
  const retry = view.root
    .findByType("Detail")
    .props.actions.props.children.find((item) => item?.props?.title === "Retry");
  replies.set("t3_environment_links", () => ({ links: [{ environmentId: "linked", label: "Build box" }] }));
  await act(async () => retry.props.onAction());
  assert.equal(view.root.findByProps({ id: "prompt" }).props.value, "Synthetic prompt");
  assert.deepEqual(requests("t3_thread_launch"), []);
  const submit = view.root
    .findByType(Form)
    .props.actions.props.children.find((item) => item.props.title === "Start Thread");
  await act(async () => submit.props.onSubmit());
  const launches = requests("t3_thread_launch");
  assert.equal(launches.length, 1);
  assert.equal(launches[0].environmentId, undefined);
  assert.equal(launches[0].projectId, "local");
  assert.equal(launches[0].message, "Synthetic prompt");
});

for (const linked of [true, false]) {
  test(`Start Thread waits for a ${linked ? "linked" : "missing"} preset without reading local choices`, async () => {
    startChoices();
    const links = Promise.withResolvers();
    replies.set("t3_environment_links", () => links.promise);
    await show(createElement(StartThreadForm, { preset: { environmentId: "linked" } }));
    checkChoices();
    await act(async () => links.resolve({ links: linked ? [{ environmentId: "linked", label: "Build box" }] : [] }));
    if (linked) checkChoices("linked");
    else {
      checkChoices();
      await checkBlocked("That machine is not linked. Pick an environment.");
    }
  });
}

for (const early of [true, false]) {
  test(`Start Thread preserves link errors ${early ? "before" : "after"} local discovery`, async () => {
    startChoices();
    const local = Promise.withResolvers();
    const links = Promise.withResolvers();
    replies.set("t3_environment_read", () => local.promise);
    replies.set("t3_environment_links", () => links.promise);
    await show(createElement(StartThreadForm));
    const fail = () => links.reject(new Error("Offline"));
    if (early) await act(async () => fail());
    await act(async () => local.resolve({ environmentId: "local", label: "Studio" }));
    if (!early) {
      checkChoices("local");
      await act(async () => fail());
    }
    assert.match(view.root.findByType("Detail").props.markdown, /Offline/);
    assert.equal(requests("t3_project_list").length, early ? 0 : 1);
    assert.equal(requests("orchestrator_capabilities").length, early ? 0 : 1);
  });
}

test("Workflows loads runs and questions when linked machines are unavailable", async () => {
  const local = Promise.withResolvers();
  replies.set("t3_environment_read", () => local.promise);
  replies.set("t3_environment_links", () => {
    throw new Error("Offline");
  });
  replies.set("t3_workflow", ({ action }) =>
    action === "list"
      ? { runs: [{ runId: "run", workflow: "Check docs", status: "running" }] }
      : { questions: [{ runId: "run", name: "Continue?" }] },
  );
  await show(createElement(WorkflowList));
  assert.deepEqual(requests("t3_workflow"), []);
  await act(async () => local.resolve({ environmentId: "local", label: "Studio" }));
  assert.deepEqual(titles(), ["Continue?", "Check docs"]);
  assert.equal(view.root.findByProps({ title: "Show Run" }).props.target.props.environmentId, "local");
  assert.deepEqual(requests("t3_environment_links"), []);
  assert.deepEqual(
    requests("t3_workflow")
      .map(({ action }) => action)
      .sort(),
    ["list", "questions"],
  );
});

test("Projects shows local rows before link discovery and switches machines when links arrive", async () => {
  const local = Promise.withResolvers();
  const links = Promise.withResolvers();
  replies.set("t3_environment_read", () => local.promise);
  replies.set("t3_environment_links", () => links.promise);
  replies.set("t3_project_list", ({ environmentId }) => ({
    projects: [{ id: "docs", title: environmentId === "linked" ? "Remote docs" : "Local docs" }],
    nextCursor: null,
  }));

  await show(createElement(ProjectList));
  assert.deepEqual(requests("t3_project_list"), []);
  await act(async () => local.resolve({ environmentId: "local", label: "Studio" }));
  assert.deepEqual(titles(), ["Local docs"]);
  assert.deepEqual(requests("t3_project_list"), [{ limit: 100 }]);
  await act(async () => links.resolve({ links: [{ environmentId: "linked", label: "Build box" }] }));
  assert.deepEqual(titles(), ["Local docs"]);
  await act(async () => rows()[0].findByProps({ title: "Build box" }).props.onAction());
  assert.deepEqual(titles(), ["Remote docs"]);
  assert.deepEqual(requests("t3_project_list"), [{ limit: 100 }, { environmentId: "linked", limit: 100 }]);
});

test("Projects can retry a local failure while link discovery is still pending", async () => {
  const links = Promise.withResolvers();
  replies.set("t3_environment_links", () => links.promise);
  replies.set("t3_environment_read", () => {
    throw new Error("Offline");
  });
  replies.set("t3_project_list", () => ({ projects: [{ id: "docs", title: "Docs" }], nextCursor: null }));
  await show(createElement(ProjectList));
  assert.equal(view.root.findByType(List.EmptyView).props.description, "Offline");
  assert.deepEqual(requests("t3_project_list"), []);
  replies.set("t3_environment_read", () => ({ environmentId: "local", label: "Studio" }));
  await act(async () => {
    view.root.findByType(ConnectionEmptyView).props.onRetry();
  });
  assert.deepEqual(titles(), ["Docs"]);
  await act(async () => links.resolve({ links: [] }));
  assert.deepEqual(requests("t3_project_list"), [{ limit: 100 }]);
});

test("Environments reads local details once per open and refresh alongside an offline machine", async () => {
  let version = "1";
  replies.set("t3_environment_links", () => ({
    links: [{ environmentId: "linked", label: "Build box", status: "unreachable" }],
  }));
  replies.set("t3_environment_read", ({ environmentId }) => {
    if (environmentId) throw new Error("Offline");
    return { environmentId: "local", label: "Studio", serverVersion: version };
  });
  function checkDetails(expected: string, start = 0) {
    assert.deepEqual(titles(), ["Studio", "Build box"]);
    assert.equal(view.root.findByProps({ title: "Version" }).props.text, expected);
    assert.equal(view.root.findByProps({ title: "Unreachable" }).props.text, "Offline");
    const reads = requests("t3_environment_read")
      .slice(start)
      .map(({ environmentId }) => environmentId ?? "local");
    assert.deepEqual(reads.sort(), ["linked", "local"]);
  }
  await show(createElement(Environments));
  checkDetails("1");
  const beforeRefresh = requests("t3_environment_read").length;
  version = "2";
  await act(async () => rows()[0].findByProps({ title: "Refresh" }).props.onAction());
  checkDetails("2", beforeRefresh);

  const beforeLinkFailure = requests("t3_environment_read").length;
  version = "3";
  replies.set("t3_environment_links", () => {
    throw new Error("Link discovery failed");
  });
  await act(async () => rows()[0].findByProps({ title: "Refresh" }).props.onAction());
  checkDetails("3", beforeLinkFailure);
});

test("Environments shows each linked reply immediately and ignores late replies after Refresh", async () => {
  const first = Promise.withResolvers();
  const second = Promise.withResolvers();
  let pending = first;
  replies.set("t3_environment_links", () => ({
    links: [
      { environmentId: "slow", label: "Docs" },
      { environmentId: "fast", label: "Build" },
    ],
  }));
  replies.set("t3_environment_read", ({ environmentId }) => {
    if (environmentId === "slow") return pending.promise;
    if (environmentId === "fast") return { serverVersion: pending === first ? "1" : "2" };
    return { environmentId: "local", label: "Studio" };
  });

  await show(createElement(Environments));
  assert.deepEqual(titles(), ["Studio", "Docs", "Build"]);
  assert.equal(rows()[2].findByProps({ title: "Version" }).props.text, "1");
  assert.equal(view.root.findByType(List).props.isLoading, true);

  pending = second;
  await act(async () => rows()[2].findByProps({ title: "Refresh" }).props.onAction());
  assert.equal(rows()[2].findByProps({ title: "Version" }).props.text, "2");
  assert.equal(view.root.findByType(List).props.isLoading, true);
  await act(async () => second.reject(new Error("Offline")));
  assert.equal(rows()[1].findByProps({ title: "Unreachable" }).props.text, "Offline");
  assert.equal(view.root.findByType(List).props.isLoading, false);
  await act(async () => first.resolve({ serverVersion: "stale" }));
  assert.equal(rows()[1].findByProps({ title: "Unreachable" }).props.text, "Offline");
  assert.deepEqual(
    requests("t3_environment_read")
      .map((args) => args.environmentId ?? "local")
      .sort(),
    ["fast", "fast", "local", "local", "slow", "slow"],
  );
});

for (const Component of [ThreadList, ScheduledTaskList]) {
  test(`${Component.name} uses the first delayed title and clears it when the next catalog fails`, async () => {
    const pending = Promise.withResolvers();
    replies.set("t3_environment_links", () => ({ links: [{ environmentId: "linked", label: "Build box" }] }));
    replies.set("t3_project_list", ({ environmentId }) => {
      if (environmentId === "linked") throw new Error("Offline");
      return pending.promise;
    });
    const ids = ["docs", "missing"];
    replies.set("t3_thread_list", () => ({
      threads: ids.map((projectId) => ({ threadId: projectId, projectId, title: projectId, status: null })),
      nextCursor: null,
    }));
    replies.set("list_scheduled_tasks", () => ({
      tasks: ids.map((projectId) => ({
        scheduledTaskId: projectId,
        projectId,
        title: projectId,
        schedule: { type: "interval", everyMs: 60000 },
      })),
    }));
    const subtitles = () => rows().map((row) => row.props.subtitle);
    await show(createElement(Component));
    assert.deepEqual(subtitles(), ["", ""]);
    await act(async () =>
      pending.resolve({
        projects: [
          { id: "docs", title: "First" },
          { id: "docs", title: "Second" },
        ],
        nextCursor: null,
      }),
    );
    assert.deepEqual(subtitles(), ["First", ""]);
    await act(async () => rows()[0].findByProps({ title: "Build box" }).props.onAction());
    assert.deepEqual(subtitles(), ["", ""]);
    assert.deepEqual(requests("t3_project_list"), [{ limit: 100 }, { environmentId: "linked", limit: 100 }]);
  });
}

test("Scheduled Tasks skips the project catalog for a scoped list and edit but loads it for creation", async () => {
  const projects = Array.from({ length: 201 }, (_, i) => ({
    id: String(i),
    title: `Project ${i}`,
    archivedAt: i === 0 ? "2026-01-01" : null,
  }));
  replies.set("t3_project_list", ({ cursor = 0, limit }) => ({
    projects: projects.slice(cursor, cursor + limit),
    nextCursor: cursor + limit < projects.length ? cursor + limit : null,
  }));
  replies.set("list_scheduled_tasks", () => ({
    tasks: [
      {
        scheduledTaskId: "task",
        title: "Check docs",
        projectId: "200",
        prompt: "Check links",
        schedule: { type: "interval", everyMs: 60000 },
      },
    ],
  }));
  await show(createElement(ScheduledTaskList, { projectId: "200" }));
  assert.deepEqual(titles(), ["Check docs"]);
  assert.deepEqual(requests("list_scheduled_tasks"), [{ projectId: "200" }]);
  const newTask = view.root.findByProps({ title: "New Scheduled Task" }).props.target;
  await show(view.root.findByProps({ title: "Edit" }).props.target);
  assert.equal(view.root.findByProps({ id: "prompt" }).props.defaultValue, "Check links");
  assert.equal(requests("t3_project_list").length, 0);
  await show(null);
  await show(newTask);
  const picker = view.root.findByProps({ id: "projectId" });
  assert.equal(picker.props.defaultValue, "200");
  assert.deepEqual(
    picker.findAllByType(Form.Dropdown.Item).map((option) => option.props.value),
    projects.slice(1).map((p) => p.id),
  );
  await show(null);
  cache.clear();
  await show(createElement(ScheduledTaskList));
  assert.equal(rows()[0].props.subtitle, "Project 200");
});

test("Show Threads keeps lists and searches on the selected project and machine", async () => {
  replies.set("t3_environment_links", () => ({ links: [{ environmentId: "linked", label: "Build box" }] }));
  replies.set("t3_project_list", ({ environmentId }) => ({
    projects: [{ id: "p", title: environmentId === "linked" ? "Remote docs" : "Local docs" }],
    nextCursor: null,
  }));
  replies.set("t3_thread_list", () => ({
    threads: [{ threadId: "one", projectId: "p", title: "Check links", model: "model", status: null }],
    nextCursor: null,
  }));
  replies.set("t3_thread_search", ({ environmentId }) => {
    const title = environmentId === "linked" ? "Old remote links" : "Old links";
    return { matches: [{ threadId: "older", projectId: "p", title, source: "title" }] };
  });
  await show(createElement(ProjectList));
  const beforeOpen = requests("t3_project_list").length;
  await show(rows()[0].findByProps({ title: "Show Threads" }).props.target);
  const list = { projectId: "p", settled: false, snoozed: false, limit: 100 };
  assert.deepEqual(requests("t3_thread_list"), [list]);
  assert.deepEqual(rows()[0].props.keywords, ["model", "Local docs"]);
  await act(async () => rows()[0].findByProps({ title: "Toggle Details" }).props.onAction());
  assert.equal(view.root.findByProps({ title: "Project" }).props.text, "Local docs");
  await act(async () => view.root.findByType(List).props.onSearchTextChange("old"));
  const search = { projectId: "p", query: "old", limit: 50 };
  assert.deepEqual(requests("t3_thread_search"), [search]);
  assert.deepEqual(titles(), ["Old links"]);
  assert.equal(rows()[0].props.subtitle, "Local docs");
  assert.equal(requests("t3_project_list").length, beforeOpen);

  await act(async () => rows()[0].findByProps({ title: "Build box" }).props.onAction());
  assert.deepEqual(requests("t3_thread_list"), [list, { ...list, environmentId: "linked" }]);
  await act(async () => rows()[0].findByProps({ title: "Toggle Details" }).props.onAction());
  assert.equal(view.root.findByProps({ title: "Project" }).props.text, "Remote docs");
  assert.equal(view.root.findByType(List).props.navigationTitle, "Threads · Remote docs · Build box");
  await act(async () => view.root.findByType(List).props.onSearchTextChange("old"));
  assert.deepEqual(requests("t3_thread_search"), [search, { ...search, environmentId: "linked" }]);
  assert.deepEqual(titles(), ["Old remote links"]);
  assert.equal(rows()[0].props.subtitle, "Remote docs");
  assert.deepEqual(requests("t3_project_list").slice(beforeOpen), [{ environmentId: "linked", limit: 100 }]);

  await show(null);
  cache.clear();
  await show(createElement(ThreadList));
  assert.equal(rows()[0].props.subtitle, "Local docs");
});

test("Thread details follow the toggle during search even if the project catalog fails", async () => {
  const catalog = Promise.withResolvers();
  replies.set("t3_project_list", () => catalog.promise);
  const url = "https://example.invalid/docs/pull/42";
  const thread = {
    threadId: "one",
    projectId: "docs",
    title: "Check links",
    model: "model",
    pinned: true,
    status: "completed",
    openPullRequestCount: 1,
    pullRequests: [{ url, number: 42, repository: "docs", state: "open" }],
  };
  replies.set("t3_thread_list", () => ({ threads: [thread], nextCursor: null }));
  replies.set("t3_thread_search", () => ({ matches: [thread] }));
  await show(createElement(ThreadList));
  const row = () => rows()[0];
  const toggle = () => act(async () => row().findByProps({ title: "Toggle Details" }).props.onAction());
  assert.ok(row().props.detail === undefined);
  assert.equal(row().props.accessories[1].text, "1");
  await act(async () => view.root.findByType(List).props.onSearchTextChange("links"));
  assert.ok(row().props.detail === undefined);
  await toggle();
  await act(async () => catalog.reject(new Error("Offline")));
  assert.equal(view.root.findByType(List).props.isShowingDetail, true);
  assert.equal(row().props.accessories, undefined);
  assert.equal(row().findByProps({ title: "Project" }).props.text, "");
  const link = row().findByProps({ title: "Pull request (open)" });
  assert.equal(link.props.target, url);
  assert.equal(link.props.text, "docs#42");
  await toggle();
  assert.ok(row().props.detail === undefined);
  assert.equal(row().props.accessories[0].tooltip, "Pinned");
  assert.equal(row().findByProps({ title: "Copy Thread ID" }).props.content, "one");
});

test("Pinned reads every page but caches only pins", async () => {
  const threads = Array.from({ length: 301 }, (_, i) => ({
    threadId: `thread-${i}`,
    title: `Row ${i}`,
    pinned: [0, 99, 150, 300].includes(i),
    status: null,
  }));
  replies.set("t3_project_list", () => ({ projects: [], nextCursor: null }));
  const page = ({ cursor = 0, limit }) => ({
    threads: threads.slice(cursor, cursor + limit),
    nextCursor: cursor + limit < threads.length ? cursor + limit : null,
  });
  replies.set("t3_thread_list", page);
  await show(createElement(ThreadList));
  assert.equal(rows().length, 100);
  const activeKeys = new Set(cache.keys());
  const pending = Promise.withResolvers<void>();
  replies.set("t3_thread_list", async (args) => {
    await pending.promise;
    return page(args);
  });
  await act(async () => view.root.findByType(List).props.searchBarAccessory.props.onChange("pinned"));
  assert.deepEqual(titles(), ["Row 0", "Row 99"]);
  await act(async () => pending.resolve());
  assert.deepEqual(titles(), ["Row 0", "Row 99", "Row 150", "Row 300"]);
  const pageArgs = { allProjects: true, limit: 100 };
  assert.deepEqual(requests("t3_thread_list"), [
    { ...pageArgs, settled: false, snoozed: false },
    pageArgs,
    { ...pageArgs, cursor: 100 },
    { ...pageArgs, cursor: 200 },
    { ...pageArgs, cursor: 300 },
  ]);
  const written = [...cache]
    .filter(([key]) => !activeKeys.has(key))
    .map(([, value]) => value)
    .join("");
  assert.deepEqual(written.match(/thread-\d+/g), ["thread-0", "thread-99", "thread-150", "thread-300"]);
});

test("Leaving Pinned stops paging when its pending read finishes", async () => {
  const pending = Promise.withResolvers<void>();
  replies.set("t3_project_list", () => ({ projects: [], nextCursor: null }));
  replies.set("t3_thread_list", async ({ settled, cursor }) => {
    if (settled === false)
      return { threads: [{ threadId: "active", title: "Active row", status: null }], nextCursor: null };
    await pending.promise;
    return {
      threads: [{ threadId: "pin", title: "Pinned row", pinned: true, status: null }],
      nextCursor: cursor === undefined ? 100 : null,
    };
  });
  await show(createElement(ThreadList));
  const switchView = (name: string) =>
    act(async () => view.root.findByType(List).props.searchBarAccessory.props.onChange(name));
  await switchView("pinned");
  await switchView("active");
  await act(async () => pending.resolve());
  assert.deepEqual(titles(), ["Active row"]);
  assert.deepEqual(
    requests("t3_thread_list").filter((args) => args.settled === undefined),
    [{ allProjects: true, limit: 100 }],
  );
});

test("Projects keeps display and model defaults in cache without scripts, folders or remote URLs", async () => {
  const model = { instanceId: "provider", model: "docs-model", options: [{ id: "level", value: "high" }] };
  replies.set("t3_project_list", () => ({
    projects: [
      { id: "other", title: "Other" },
      {
        id: "docs",
        title: "Docs",
        workspaceRoot: "/fixtures/docs",
        pinnedAt: "2026-01-01",
        repositoryIdentity: { canonicalKey: "team/docs", locator: { remoteUrl: "https://example.invalid/docs" } },
        defaultModelSelection: model,
        scripts: [{ command: "npm test" }],
        trackedFolders: [{ path: "handbook" }],
      },
    ],
    nextCursor: null,
  }));
  await show(createElement(ProjectList));
  const written = [...cache.values()].join("");
  assert.match(written, /docs-model/);
  assert.doesNotMatch(written, /npm test|handbook|example\.invalid/);
  await show(null);
  const pending = Promise.withResolvers();
  replies.set("t3_project_list", () => pending.promise);
  await show(createElement(ProjectList));
  assert.deepEqual(titles(), ["Docs", "Other"]);
  assert.equal(rows()[0].props.subtitle, "team/docs");
  assert.deepEqual(rows()[0].props.keywords, ["/fixtures/docs"]);
  await act(async () => pending.resolve({ projects: [], nextCursor: null }));
  assert.deepEqual(titles(), []);
});

test("Closing Projects during the first page skips the next page", async () => {
  const pending = Promise.withResolvers<void>();
  replies.set("t3_project_list", async ({ cursor }) => {
    await pending.promise;
    return { projects: [{ id: "p", title: "Docs" }], nextCursor: cursor === undefined ? 100 : null };
  });
  await show(createElement(ProjectList));
  await show(null);
  await act(async () => pending.resolve());
  assert.deepEqual(requests("t3_project_list"), [{ limit: 100 }]);
});

test("Projects reuses rows across form edits and replaces them on refresh and machine changes", async () => {
  const { useProjects } = require("../src/lib/hooks.ts");
  let result;
  function Picker({ env }) {
    result = useProjects(env, { keepPreviousData: false });
    return null;
  }

  const remote = Promise.withResolvers();
  let archivedAt = null;
  replies.set("t3_project_list", ({ environmentId }) =>
    environmentId ? remote.promise : { projects: [{ id: "docs", title: "Docs", archivedAt }], nextCursor: null },
  );
  await show(createElement(Picker, { env: {} }));
  // The first rerender can switch from the network result to the deserialized cache entry.
  await show(createElement(Picker, { env: {} }));
  const initial = result.projects;
  assert.equal(initial[0].archived, false);
  await show(createElement(Picker, { env: {} }));
  assert.equal(result.projects, initial);
  assert.equal(requests("t3_project_list").length, 1);

  archivedAt = "2026-01-01";
  await act(async () => {
    await result.revalidate();
  });
  assert.equal(result.projects[0].archived, true);
  await show(createElement(Picker, { env: { environmentId: "linked" } }));
  assert.deepEqual(result.projects, []);
  await act(async () => remote.resolve({ projects: [{ id: "docs", title: "Remote docs" }], nextCursor: null }));
  assert.equal(result.projects[0].title, "Remote docs");
  assert.equal(result.projects[0].archived, false);
});
