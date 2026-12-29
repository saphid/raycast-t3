import { Action, ActionPanel, Detail, Icon, Keyboard } from "@raycast/api";
import { useEffect, useRef } from "react";

import { useT3 } from "../lib/hooks";
import type { Thread } from "../lib/types";
import { statusLabel } from "../lib/format";
import { SendMessageForm } from "./ThreadForms";

type Item = { itemId: string; type: string; text?: string | null; title?: string | null; textTruncated?: boolean };
type ReadResult = { thread: Thread & { branch?: string | null; worktreePath?: string | null }; items: Item[] };

const SPEAKER: Record<string, string> = { user_message: "You", assistant_message: "Agent" };

const LIVE_REFRESH_MS = 1000;
// "waiting" is live too: the thread needs an approval or an answer.
const TERMINAL: ReadonlySet<string> = new Set(["completed", "failed", "interrupted", "cancelled", "rolled_back"]);

export function ThreadConversation(props: {
  env: Record<string, unknown>;
  threadId: string;
  url: string;
  /** Re-read while the thread runs, so an answer appears as it is written. */
  live?: boolean;
  /** Once, when a live thread completes. Live mode also makes Copy Answer the primary action. */
  onFinished?: () => void;
}) {
  const { data, error, isLoading, revalidate } = useT3<ReadResult>("t3_thread_read", {
    ...props.env,
    threadId: props.threadId,
    limit: 30,
    maxCharsPerItem: 8000,
  });
  const thread = data?.thread;
  const terminal = TERMINAL.has(thread?.status ?? "");
  const finished = useRef(false);
  useEffect(() => {
    if (!props.live || isLoading || error) return;
    if (!terminal) {
      const timer = setTimeout(revalidate, LIVE_REFRESH_MS);
      return () => clearTimeout(timer);
    }
    if (thread?.status === "completed" && !finished.current) {
      finished.current = true;
      props.onFinished?.();
    }
  }, [props.live, isLoading, error, terminal, data]);
  const answer = [...(data?.items ?? [])].reverse().find((item) => item.type === "assistant_message" && item.text);
  const refresh = (
    <Action
      title="Refresh"
      icon={Icon.ArrowClockwise}
      shortcut={Keyboard.Shortcut.Common.Refresh}
      onAction={revalidate}
    />
  );
  const body = (data?.items ?? [])
    .filter((item) => item.text)
    .map((item) => {
      const cut = item.textTruncated ? "\n\n*…cut off; open the thread for the rest.*" : "";
      return `**${SPEAKER[item.type] ?? item.title ?? item.type}**\n\n${item.text}${cut}`;
    })
    .join("\n\n---\n\n");
  return (
    <Detail
      isLoading={isLoading}
      navigationTitle={thread?.title ?? "Thread"}
      markdown={thread ? `# ${thread.title}\n\n${body || "*No messages yet.*"}` : ""}
      metadata={
        thread ? (
          <Detail.Metadata>
            <Detail.Metadata.Label title="Status" text={statusLabel(thread.status)} />
            <Detail.Metadata.Label title="Model" text={`${thread.model} · ${thread.providerInstanceId}`} />
            <Detail.Metadata.Label title="Permissions" text={thread.runtimeMode} />
            {thread.branch ? <Detail.Metadata.Label title="Branch" text={thread.branch} /> : null}
            {thread.worktreePath ? <Detail.Metadata.Label title="Worktree" text={thread.worktreePath} /> : null}
            {(thread.pullRequests ?? []).map((pr) => (
              <Detail.Metadata.Link
                key={pr.url}
                title={pr.state ? `Pull request (${pr.state})` : "Pull request"}
                target={pr.url}
                text={`${pr.repository ?? ""}#${pr.number}`}
              />
            ))}
          </Detail.Metadata>
        ) : undefined
      }
      actions={
        <ActionPanel>
          {/* Live mode always fills the first slot, so ⌘↵ stays on Open while the answer streams in. */}
          {props.live ? (
            answer?.text ? (
              <Action.CopyToClipboard
                title={answer.textTruncated || thread?.status !== "completed" ? "Copy Partial Answer" : "Copy Answer"}
                content={answer.text}
              />
            ) : (
              refresh
            )
          ) : null}
          <Action.Open title="Open in T3 Code" icon={Icon.Window} target={props.url} />
          {thread ? (
            <Action.Push
              title="Send Message"
              icon={Icon.Message}
              shortcut={{ modifiers: ["cmd"], key: "m" }}
              target={<SendMessageForm env={props.env} thread={thread} onDone={revalidate} />}
            />
          ) : null}
          {props.live && !answer?.text ? null : refresh}
        </ActionPanel>
      }
    />
  );
}
