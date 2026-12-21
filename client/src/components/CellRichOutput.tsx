import { useEffect, useMemo, useRef, useState } from "react";
import { renderMarkdownToHtml } from "../lib/markdown";

/**
 * One rich output of a code cell, from a Jupyter mime bundle: a picture or plot,
 * a table or other HTML (pandas, plotting libraries), Markdown, or plain text.
 * HTML from a cell runs in a sandboxed frame with no origin of its own, so it
 * can't reach the app, its data or its cookies.
 */

const MAX_HTML_HEIGHT = 600;

/** The frame reports its page's height, since the app can't measure a frame without an origin. */
const SIZE_SCRIPT = `<script>(function(){var last=0;function send(){var h=Math.ceil(document.documentElement.scrollHeight);if(h!==last){last=h;parent.postMessage({cellOutputHeight:h},"*");}}addEventListener("load",send);new ResizeObserver(send).observe(document.documentElement);setInterval(send,1000);})();<\/script>`;

function htmlDocument(html: string, dark: boolean) {
  const ink = dark ? "#e6ece9" : "#1d2420", line = dark ? "rgba(230,236,233,0.14)" : "rgba(29,36,32,0.14)", stripe = dark ? "rgba(255,255,255,0.03)" : "rgba(0,0,0,0.025)";
  return `<!doctype html><html><head><meta charset="utf-8"><style>
html,body{margin:0;padding:0;background:transparent;color:${ink};font:13px/1.45 system-ui,-apple-system,"Segoe UI",sans-serif;}
body{padding:2px 1px;overflow-x:auto;}
table{border:0;border-collapse:collapse;font:12.5px/1.4 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;}
th,td{padding:4px 10px;border:0;border-bottom:1px solid ${line};text-align:right;white-space:nowrap;}
thead th{font-weight:600;}
thead th{position:sticky;top:0;}
tbody tr:nth-child(odd){background:${stripe};}
img,svg,canvas{max-width:100%;height:auto;}
a{color:inherit;}
</style></head><body>${html}${SIZE_SCRIPT}</body></html>`;
}

function HtmlOutput({ html, dark }: { html: string; dark: boolean }) {
  const frame = useRef<HTMLIFrameElement>(null);
  const [height, setHeight] = useState(40);
  const doc = useMemo(() => htmlDocument(html, dark), [html, dark]);
  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (event.source !== frame.current?.contentWindow) return;
      const value = (event.data as { cellOutputHeight?: unknown })?.cellOutputHeight;
      if (typeof value === "number" && Number.isFinite(value)) setHeight(Math.min(MAX_HTML_HEIGHT, Math.max(20, value)));
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, []);
  return <iframe ref={frame} className="code-cell-html" title="Cell output" sandbox="allow-scripts" srcDoc={doc} style={{ height }} />;
}

export default function CellRichOutput({ data, dark }: { data: Record<string, string>; dark: boolean }) {
  const image = ["image/png", "image/jpeg", "image/gif"].find((mime) => data[mime]);
  if (image) return <img className="code-cell-image" alt={data["text/plain"] ?? "Cell output"} src={`data:${image};base64,${data[image]}`} />;
  // An SVG shown as a picture can't run scripts.
  if (data["image/svg+xml"]) return <img className="code-cell-image" alt={data["text/plain"] ?? "Cell output"} src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(data["image/svg+xml"])}`} />;
  if (data["text/html"]) return <HtmlOutput html={data["text/html"]} dark={dark} />;
  if (data["text/markdown"]) return <div className="code-cell-markdown" dangerouslySetInnerHTML={{ __html: renderMarkdownToHtml(data["text/markdown"]) }} />;
  const text = data["text/latex"] ?? data["text/plain"] ?? "";
  return <pre className="code-cell-stream is-stdout">{text}</pre>;
}
