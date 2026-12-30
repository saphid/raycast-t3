import { createElement, Fragment, type ReactNode } from "react";
export { envArg, LocalDisconnectedError, LocalServerNotRunningError } from "../src/lib/client";

export const calls: { tool: string; args: Record<string, unknown> }[] = [];
export const replies = new Map<string, (args: Record<string, unknown>) => unknown>();
export const cache = new Map<string, string>();
export const cacheScope = () => "fixture";
export const isLocalMode = () => true;
export const serverDisplayOrigin = () => "studio-mac";

export async function t3(tool: string, args = {}) {
  calls.push({ tool, args });
  const reply = replies.get(tool);
  if (!reply) throw new Error(`Unexpected tool: ${tool}`);
  return reply(args);
}

export class Cache {
  listeners = new Set<() => void>();
  subscribe = (notify: () => void) => {
    this.listeners.add(notify);
    return () => this.listeners.delete(notify);
  };
  get(key: string) {
    return cache.get(key);
  }
  set(key: string, value: string) {
    cache.set(key, value);
    for (const notify of this.listeners) notify();
  }
}

export const environment = {
  launchType: "background",
  extensionName: "fixture",
  ownerOrAuthorName: "fixture",
  commandName: "start-thread",
  assetsPath: process.cwd() + "/assets",
};
export const origin = () => "https://studio.invalid";
export const getPreferenceValues = () => ({ openAfterStart: false });
export const Detail = "Detail";
export const Toast = { Style: { Failure: "failure" } };
export const toastTitles: string[] = [];
export async function showToast({ title }: { title: string }) {
  toastTitles.push(title);
  return { hide: async () => {} };
}
export const LaunchType = { Background: "background" };
export const useNavigation = () => ({});
export const Icon = {};
export const Color = {};
export const Keyboard = { Shortcut: { Common: {} } };
export const threadUrl = () => "t3code://fixture";
const container = () => (props: { children?: ReactNode }) => props.children;
export const Action = Object.assign(() => null, {
  Push: "Push",
  Open: "Open",
  CopyToClipboard: "Copy",
  Style: {},
  CreateQuicklink: "Quicklink",
  SubmitForm: "SubmitForm",
});
export const ActionPanel = Object.assign(container(), { Section: "Group", Submenu: "Submenu" });
export const List = Object.assign(container(), {
  Item: Object.assign(
    ({ actions, detail }: { actions: ReactNode; detail: ReactNode }) => createElement(Fragment, null, actions, detail),
    {
      Detail: Object.assign(({ metadata }: { metadata: ReactNode }) => metadata, {
        Metadata: Object.assign(container(), { Label: "Label", Link: "Link", Separator: "Separator" }),
      }),
    },
  ),
  EmptyView: "EmptyView",
  Section: "Section",
  Dropdown: Object.assign(() => null, { Item: "Item" }),
});
export const Form = Object.assign(container(), {
  Checkbox: "Checkbox",
  TextArea: "TextArea",
  TextField: "TextField",
  Dropdown: Object.assign(container(), { Item: "Option", Section: "Section" }),
  TagPicker: Object.assign(container(), { Item: "Day" }),
});

export const LocalStorage = { setItem: async () => undefined };
export const popToRoot = async () => undefined;
