import "./styles.css";
import "./paper.css";
import "katex/dist/katex.min.css";
import "./components/MathEquation.css";
import { installStaleBuildRecovery, isStaleBuildError, recoverFromStaleBuild } from "./lib/staleBuildRecovery";

// A page from an older build that asks for a file the site no longer has loads the latest version instead.
installStaleBuildRecovery();

// The page draws an outline or the saved picture of the workspace before this runs (client/build/boot-snapshot.mjs).
// The app's code takes a second or more to start on a phone, and starting it here at once would keep the screen
// blank until it finished, so it starts once that picture is on screen. A hidden page draws no frames: the timer
// starts it then.
let started = false;
function start() {
  if (started) return;
  started = true;
  import("./start").catch((error: unknown) => {
    if (!isStaleBuildError(error) || !recoverFromStaleBuild()) throw error;
  });
}
requestAnimationFrame(() => setTimeout(start, 0));
setTimeout(start, 100);
