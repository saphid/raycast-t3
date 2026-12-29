import { Detail } from "@raycast/api";
import { usePromise } from "@raycast/utils";

import { ThreadList } from "./components/ThreadList";
import { quickAskProjectId } from "./lib/launch";

export default function Command() {
  const projectId = usePromise(quickAskProjectId);
  if (projectId.isLoading) return <Detail isLoading />;
  if (!projectId.data) {
    return (
      <Detail
        navigationTitle="Quick Ask History"
        markdown={
          "# No quick asks yet\n\nAsk something with **Quick Ask** first. Its answers are listed here afterwards."
        }
      />
    );
  }
  return <ThreadList projectId={projectId.data} projectTitle="Quick asks" initialView="all" />;
}
