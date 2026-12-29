// Renders the topic Tree explorer alone, so its node menu can be looked at in a browser.
import { createRoot } from "react-dom/client";
import TopicExplorer from "../../client/src/components/TopicExplorer";
import "../../client/src/styles.css";

createRoot(document.getElementById("root")!).render(<div style={{ height: "100vh", display: "flex", flexDirection: "column" }}>
  <TopicExplorer workspaceKey="preview" savedTopics={{}} mapTitles={[]} onKeep={() => ({})} onOpenDocument={() => undefined}
    onClose={() => undefined} startTitle="Deep learning" account={{ canAsk: true } as never} />
</div>);
