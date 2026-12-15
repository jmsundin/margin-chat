import DOMPurify from "dompurify";
import {
  Marked,
  type RendererObject,
  type TokenizerAndRendererExtension,
  type Tokens,
} from "marked";
import hljs from "highlight.js/lib/core";
import { runnableLanguage } from "./codeRunner/languages";
import bash from "highlight.js/lib/languages/bash";
import css from "highlight.js/lib/languages/css";
import javascript from "highlight.js/lib/languages/javascript";
import json from "highlight.js/lib/languages/json";
import markdownLanguage from "highlight.js/lib/languages/markdown";
import python from "highlight.js/lib/languages/python";
import sql from "highlight.js/lib/languages/sql";
import typescript from "highlight.js/lib/languages/typescript";
import xml from "highlight.js/lib/languages/xml";
import yaml from "highlight.js/lib/languages/yaml";
import { getObsidianCalloutFamily } from "./obsidianMarkdown";
import { latexMarkedExtensions } from "./latex";
import { installStageControls, parseDiagramStages, type DiagramStage } from "./mermaidDiagrams";
import { isStepGridLanguage, renderStepGridFence } from "./stepGrid";
import { svgElementEnd } from "./svgElement";

function escapeHtml(value: string) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function escapeAttribute(value: string) {
  return escapeHtml(value);
}

function extractLanguageId(language: string | undefined) {
  return language?.trim().toLowerCase().split(/\s+/, 1)[0] ?? "";
}

function isMermaidLanguage(language: string | undefined) {
  const normalized = extractLanguageId(language);

  return normalized === "mermaid" || normalized === "mmd";
}

function normalizeLanguage(language: string | undefined) {
  const normalized = extractLanguageId(language);

  if (!normalized || !hljs.getLanguage(normalized)) {
    return null;
  }

  return normalized;
}

hljs.registerLanguage("bash", bash);
hljs.registerLanguage("css", css);
hljs.registerLanguage("javascript", javascript);
hljs.registerLanguage("json", json);
hljs.registerLanguage("markdown", markdownLanguage);
hljs.registerLanguage("python", python);
hljs.registerLanguage("sql", sql);
hljs.registerLanguage("typescript", typescript);
hljs.registerLanguage("xml", xml);
hljs.registerLanguage("yaml", yaml);

hljs.registerAliases(["sh", "shell", "zsh"], { languageName: "bash" });
hljs.registerAliases(["js", "jsx"], { languageName: "javascript" });
hljs.registerAliases(["ts", "tsx"], { languageName: "typescript" });
hljs.registerAliases(["md"], { languageName: "markdown" });
hljs.registerAliases(["html", "svg"], { languageName: "xml" });
hljs.registerAliases(["yml"], { languageName: "yaml" });

/** The stepper over a staged diagram: ‹ Stage 1/4 › with the stage's title, and a chip per stage. */
function stagedDiagramControls(stages: DiagramStage[]) {
  return [
    '<div class="diagram-stages" role="group" aria-label="Diagram stages">',
    '<div class="diagram-stage-head">',
    '<button type="button" class="diagram-stage-step" data-step="-1" aria-label="Previous stage" disabled>‹</button>',
    `<span class="diagram-stage-count">Stage <span class="diagram-stage-number">1</span>/${stages.length}</span>`,
    '<button type="button" class="diagram-stage-step" data-step="1" aria-label="Next stage">›</button>',
    `<span class="diagram-stage-caption">${escapeHtml(stages[0].title)}</span>`,
    '<button type="button" class="diagram-stage-step diagram-stage-enlarge" data-enlarge="true" aria-label="Show this stage full screen" title="Enlarge">⤢</button>',
    "</div>",
    '<div class="diagram-stage-chips">',
    ...stages.map((stage, index) => `<button type="button" class="diagram-stage-chip" data-stage-index="${index}" data-title="${escapeAttribute(stage.title)}" aria-pressed="${index === 0}">${index + 1}. ${escapeHtml(stage.title)}</button>`),
    "</div>",
    "</div>",
  ].join("");
}

/**
 * An `<svg>` element written into a document (AI apps draw diagrams this way) shows
 * as a picture. It becomes an `<img>` of itself: there its scripts never run, its
 * styles can't reach the page and nothing outside it loads, so it needs no cleaning.
 */
export function renderSvgPicture(markup: string) {
  const text = markup.trim();
  const named = /^<svg\b[^>]*\sxmlns\s*=/iu.test(text) ? text : text.replace(/^<svg\b/iu, '<svg xmlns="http://www.w3.org/2000/svg"');
  const open = /^<svg\b[^>]*>/iu.exec(text)?.[0] ?? "";
  const label = /<title\b[^>]*>([^<]{1,200})<\/title>/iu.exec(text)?.[1] ?? /\baria-label\s*=\s*"([^"]{1,200})"/iu.exec(open)?.[1] ?? "Drawing";
  // Without its own width a drawing fills the column, as it would inline.
  const sized = /\swidth\s*=\s*["']?\d/iu.test(open);
  return `<p class="markdown-svg-picture${sized ? "" : " markdown-svg-picture-fill"}"><img src="data:image/svg+xml;charset=utf-8,${encodeURIComponent(named)}" alt="${escapeAttribute(label.trim())}" loading="lazy"></p>\n`;
}

const svgPictureExtension: TokenizerAndRendererExtension = {
  name: "svgPicture",
  level: "block",
  start(source: string) {
    return /^ {0,3}<svg\b/imu.exec(source)?.index;
  },
  tokenizer(source: string) {
    const opening = /^ {0,3}<svg\b/iu.exec(source);
    if (!opening) return undefined;
    const end = svgElementEnd(source, opening[0].length - 4);
    if (end < 0) return undefined;
    // The element must end its line, as an HTML block would.
    const rest = /^[ \t]*(?:\n|$)/u.exec(source.slice(end));
    if (!rest) return undefined;
    const raw = source.slice(0, end + rest[0].length);
    return { type: "svgPicture", raw, text: source.slice(opening[0].length - 4, end) };
  },
  renderer(token) {
    return renderSvgPicture(String(token.text ?? ""));
  },
};

const renderer: RendererObject = {
  code(token: Tokens.Code) {
    if (isStepGridLanguage(token.lang)) {
      // The stepper's buttons work through one listener on the page, set up the first time a grid shows.
      if (typeof document !== "undefined") installStageControls();
      return renderStepGridFence(token.text);
    }

    if (isMermaidLanguage(token.lang)) {
      const stages = parseDiagramStages(token.text);
      return [
        `<div class="message-mermaid-block${stages ? " is-staged" : ""}" data-language="mermaid"${stages ? ' data-stage="0"' : ""}>`,
        ...(stages ? [stagedDiagramControls(stages)] : []),
        '<pre class="message-code-block is-mermaid-source" data-language="mermaid">',
        `<code class="language-mermaid">${escapeHtml(token.text)}</code>`,
        "</pre>",
        '<div class="message-mermaid-diagram"></div>',
        "</div>",
      ].join("");
    }

    const language = normalizeLanguage(token.lang);
    const highlighted = language
      ? hljs.highlight(token.text, { language }).value
      : escapeHtml(token.text);
    const languageClass = language ? ` language-${language}` : "";
    const languageAttribute = language
      ? ` data-language="${escapeAttribute(language)}"`
      : "";
    // Code a document can run (SQL, Python, JS, TS, Java, C, C++, Rust, HTML, CSS) is marked for MarkdownMessage to turn into a code cell.
    const runnable = runnableLanguage(token.lang);
    const runnableAttribute = runnable ? ` data-runnable="${runnable}"` : "";

    return [
      `<pre class="message-code-block"${languageAttribute}${runnableAttribute}>`,
      `<code class="hljs${languageClass}">${highlighted}</code>`,
      "</pre>",
    ].join("");
  },
  html(token: Tokens.HTML | Tokens.Tag) {
    return escapeHtml(token.text);
  },
  image(token: Tokens.Image) {
    const altText = escapeHtml(token.text || "Image");
    const href = escapeAttribute(token.href);
    const title = token.title
      ? ` title="${escapeAttribute(token.title)}"`
      : "";

    return `<a href="${href}" target="_blank" rel="noreferrer noopener"${title}>${altText}</a>`;
  },
  link(token: Tokens.Link) {
    const label = this.parser.parseInline(token.tokens);
    const href = escapeAttribute(token.href);
    const title = token.title
      ? ` title="${escapeAttribute(token.title)}"`
      : "";

    return `<a href="${href}" target="_blank" rel="noreferrer noopener"${title}>${label}</a>`;
  },
};

const obsidianInlineExtensions: TokenizerAndRendererExtension[] = [
  {
    name: "obsidianComment",
    level: "inline",
    start(source) {
      return source.indexOf("%%");
    },
    tokenizer(source) {
      const match = /^%%[\s\S]*?%%/.exec(source);
      if (!match) return undefined;
      return { raw: match[0], type: "obsidianComment" };
    },
    renderer() {
      return "";
    },
  },
  {
    name: "obsidianEmbed",
    level: "inline",
    start(source) {
      return source.indexOf("![[");
    },
    tokenizer(source) {
      const match = /^!\[\[([^\]\n]+)\]\]/.exec(source);
      if (!match) return undefined;
      const separator = match[1].indexOf("|");
      return {
        label: separator === -1 ? match[1] : match[1].slice(separator + 1),
        raw: match[0],
        target: separator === -1 ? match[1] : match[1].slice(0, separator),
        type: "obsidianEmbed",
      };
    },
    renderer(token) {
      return `<span class="obsidian-embed" data-note-target="${escapeAttribute(token.target)}"><span aria-hidden="true">↳</span>${escapeHtml(token.label)}</span>`;
    },
  },
  {
    name: "obsidianWikilink",
    level: "inline",
    start(source) {
      return source.indexOf("[[");
    },
    tokenizer(source) {
      const match = /^\[\[([^\]\n]+)\]\]/.exec(source);
      if (!match) return undefined;
      const separator = match[1].indexOf("|");
      return {
        label: separator === -1 ? match[1] : match[1].slice(separator + 1),
        raw: match[0],
        target: separator === -1 ? match[1] : match[1].slice(0, separator),
        type: "obsidianWikilink",
      };
    },
    renderer(token) {
      return `<span class="obsidian-wikilink" data-note-target="${escapeAttribute(token.target)}">${escapeHtml(token.label)}</span>`;
    },
  },
  {
    name: "obsidianHighlight",
    level: "inline",
    start(source) {
      return source.indexOf("==");
    },
    tokenizer(source) {
      const match = /^==(?=\S)([^\n]*?\S)==/.exec(source);
      if (!match) return undefined;
      return {
        raw: match[0],
        tokens: this.lexer.inlineTokens(match[1]),
        type: "obsidianHighlight",
      };
    },
    renderer(token) {
      return `<mark class="obsidian-highlight">${this.parser.parseInline(token.tokens ?? [])}</mark>`;
    },
  },
];

const obsidianCalloutIcons: Record<string, string> = {
  abstract: "≡",
  bug: "◆",
  danger: "!",
  example: "◇",
  failure: "×",
  info: "i",
  note: "✎",
  question: "?",
  quote: "“",
  success: "✓",
  tip: "⚑",
  todo: "☑",
  warning: "!",
};

function getDefaultCalloutTitle(type: string) {
  return type.charAt(0).toUpperCase() + type.slice(1).replaceAll("-", " ");
}

const obsidianRenderer: RendererObject = {
  ...renderer,
  blockquote(token: Tokens.Blockquote) {
    const callout = /^\[!([a-zA-Z0-9_-]+)\]([+-])?(?:[ \t]+([^\n]*))?(?:\n|$)/.exec(
      token.text,
    );

    if (!callout) {
      return `<blockquote>\n${this.parser.parse(token.tokens)}</blockquote>\n`;
    }

    const type = callout[1].toLowerCase();
    const family = getObsidianCalloutFamily(type);
    const title = callout[3]?.trim() || getDefaultCalloutTitle(type);
    const titleTokens = obsidianMarkdown.lexer(title)[0];
    const titleHtml = titleTokens && "tokens" in titleTokens && titleTokens.tokens
      ? this.parser.parseInline(titleTokens.tokens)
      : escapeHtml(title);
    const bodySource = token.text.slice(callout[0].length);
    const bodyHtml = bodySource
      ? this.parser.parse(obsidianMarkdown.lexer(bodySource))
      : "";
    const fold = callout[2]
      ? `<span class="obsidian-callout-fold" aria-hidden="true">${callout[2] === "-" ? "›" : "⌄"}</span>`
      : "";

    return [
      `<aside class="obsidian-callout obsidian-callout-${family}" data-callout="${escapeAttribute(type)}">`,
      '<div class="obsidian-callout-title">',
      `<span class="obsidian-callout-icon" aria-hidden="true">${obsidianCalloutIcons[family] ?? obsidianCalloutIcons.note}</span>`,
      `<strong>${titleHtml}</strong>`,
      fold,
      "</div>",
      bodyHtml ? `<div class="obsidian-callout-content">${bodyHtml}</div>` : "",
      "</aside>\n",
    ].join("");
  },
};

const markdown = new Marked({
  extensions: [svgPictureExtension, ...latexMarkedExtensions],
  gfm: true,
  renderer,
  silent: true,
});

const obsidianMarkdown = new Marked({
  extensions: [svgPictureExtension, ...obsidianInlineExtensions, ...latexMarkedExtensions],
  gfm: true,
  renderer: obsidianRenderer,
  silent: true,
});

function sanitizeMarkdown(rendered: string) {
  return DOMPurify.sanitize(rendered, {
    ADD_ATTR: ["data-callout", "data-language", "data-runnable", "data-note-target", "rel", "target"],
  });
}

export function renderMarkdownToHtml(content: string) {
  const rendered = markdown.parse(content) as string;

  return sanitizeMarkdown(rendered);
}

export function renderObsidianMarkdownToHtml(content: string) {
  const rendered = obsidianMarkdown.parse(content) as string;

  return sanitizeMarkdown(rendered);
}
