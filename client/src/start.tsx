import React, { Suspense, lazy } from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import { Analytics } from "@vercel/analytics/react"
import AppUpdateNotice from "./components/AppUpdateNotice";
import AppErrorBoundary from "./components/AppErrorBoundary";
import { startErrorReporting } from "./lib/errorReporting";
import { startDividerDragGuard } from "./lib/dividerDragGuard";
import { publishedTokenFromPath } from "./lib/publishedDocuments";

const PublishedDocumentPage = lazy(() => import("./components/PublishedDocumentPage"));

startErrorReporting();
startDividerDragGuard();

// A Publish to web link opens only the page, not the app around it.
const publishedToken = window.location.protocol === "margin:" ? null : publishedTokenFromPath(window.location.pathname);

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <Analytics />
    <AppErrorBoundary>
      {publishedToken ? <Suspense fallback={null}><PublishedDocumentPage token={publishedToken} /></Suspense> : <App />}
    </AppErrorBoundary>
    {import.meta.env.PROD && <AppUpdateNotice commit={import.meta.env.VITE_APP_COMMIT} />}
  </React.StrictMode>,
);
