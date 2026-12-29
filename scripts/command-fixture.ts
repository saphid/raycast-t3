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

export const environment = { launchType: "background" };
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
  SubmitForm: "SubmitForm",
});
export const ActionPanel = Object.assign(container(), { Section: "Group", Submenu: "Submenu" });
export const List = Object.assign(container(), {
  Item: Object.assign(
    ({ actions, detail }: { actions: ReactNode; detail: ReactNode }) => createElement(Fragment, null, actions, detail),
    {
      Detail: Object.assign(({ metadata }: { metadata: ReactNode }) => metadata, {
        Metadata: Object.assign(container(), { Label: "Label", Separator: "Separator" }),
      }),
    },
  ),
  EmptyView: "EmptyView",
  Section: "Section",
  Dropdown: Object.assign(() => null, { Item: "Item" }),
});
export const Form = Object.assign(container(), {
  TextArea: "TextArea",
  TextField: "TextField",
  Dropdown: Object.assign(container(), { Item: "Option" }),
  TagPicker: Object.assign(container(), { Item: "Day" }),
});

export const origin = () => "fixture";
export const LocalStorage = {
  getItem: async (key: string) => cache.get(key),
  setItem: async (key: string, value: string) => void cache.set(key, value),
};
export const Detail = Object.assign(({ actions }: { actions: ReactNode }) => actions, {
  Metadata: Object.assign(container(), { Label: "Label", Link: "Link" }),
});
