import { Action, ActionPanel, Detail, Icon, type LaunchProps, openExtensionPreferences } from "@raycast/api";
import { usePromise } from "@raycast/utils";
import { useState } from "react";

import { ThreadConversation } from "./components/ThreadConversation";
import { launchThread, newNonce, rememberQuickAskProject } from "./lib/launch";
import { reconnect, t3, threadUrl } from "./lib/t3";
import type { EnvironmentInfo } from "./lib/types";

type Props = LaunchProps<{ arguments: Arguments.QuickAsk }>;

/**
 * Asks in a new "No project" thread and shows the answer here. The model, reasoning and permission
 * mode are that project's defaults in T3 Code, so they are set in one place. Raycast confirms every
 * deeplink launch, so a link cannot start one without the user seeing it.
 */
export default function Command(props: Props) {
  const question = props.arguments.question.trim();
  // One nonce per launch: a retry of the same request returns the first thread.
  const [nonce] = useState(newNonce);
  const asked = usePromise(
    async () => {
      const local = await t3<EnvironmentInfo>("t3_environment_read");
      const thread = await launchThread({
        preset: {},
        localEnvironmentId: local.environmentId,
        prompt: question,
        nonce,
      });
      await rememberQuickAskProject(thread.projectId);
      return { threadId: thread.threadId, url: threadUrl(thread, local.environmentId) };
    },
    [],
    { execute: question.length > 0, failureToastOptions: { title: "Could not ask T3 Code" } },
  );
  if (!question) return <Detail navigationTitle="Quick Ask" markdown="# Type a question after **Quick Ask**." />;

  if (asked.data) {
    const { threadId, url } = asked.data;
    return (
      <ThreadConversation
        env={{}}
        threadId={threadId}
        url={url}
        live
        // Answered asks leave the sidebar's Active list but stay in history and search.
        onFinished={() => void t3("t3_thread_organize", { threadId, action: "settle" }).catch(() => undefined)}
      />
    );
  }
  return (
    <Detail
      isLoading={asked.isLoading}
      navigationTitle="Quick Ask"
      markdown={`# ${question}\n\n${asked.error ? `Could not ask T3 Code: ${asked.error.message}` : "*Asking…*"}`}
      actions={
        asked.error ? (
          <ActionPanel>
            <Action title="Try Again" icon={Icon.ArrowClockwise} onAction={asked.revalidate} />
            <Action
              title="Reconnect to Local T3 Code"
              icon={Icon.Plug}
              onAction={async () => {
                await reconnect();
                asked.revalidate();
              }}
            />
            <Action title="Open Extension Preferences" icon={Icon.Gear} onAction={openExtensionPreferences} />
          </ActionPanel>
        ) : undefined
      }
    />
  );
}
