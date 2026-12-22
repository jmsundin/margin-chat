import { describe, expect, test } from "bun:test";
import { clusterHistory, forgottenPages, isPrivatePage, packCircles, readHistoryPages } from "../src/history-clusters";

const NOW = Date.parse("2026-12-22T01:30:00Z");
const DAY = 86_400_000;
let order = 0;
const visit = (url: string, title: string, visitCount = 1, daysAgo = 1) => ({ url, title, visitCount, lastVisitTime: NOW - daysAgo * DAY - order++ });
const history = () => [
  visit("https://www.acquisition.com/training/scaling", "$100M Scaling Roadmap: Free Course | Acquisition.com", 5, 4),
  visit("https://www.acquisition.com/training/sales", "Start Here: Sales Strategy | Acquisition.com", 3, 4),
  visit("https://www.youtube.com/watch?v=a1", "Alex Hormozi: Sales Training for Beginners - YouTube", 2),
  visit("https://www.youtube.com/watch?v=a2", "How to build a sales team - YouTube"),
  visit("https://blog.close.com/sales-strategy", "Sales Strategy Guide for Startups"),
  visit("https://pubmed.ncbi.nlm.nih.gov/1", "Rapamycin extends lifespan in mice - PubMed", 2),
  visit("https://pubmed.ncbi.nlm.nih.gov/2", "Intermittent rapamycin dosing and mTORC1 - PubMed"),
  visit("https://en.wikipedia.org/wiki/Rapamycin", "Rapamycin - Wikipedia", 4),
  visit("https://www.youtube.com/watch?v=b1", "Rapamycin dosing explained - YouTube"),
  visit("https://www.google.com/search?q=claude+code+cli", "how can I use claude code cli - Google Search"),
  visit("https://docs.claude.com/en/docs/claude-code/cli", "Claude Code CLI reference", 6),
  visit("https://github.com/anthropics/claude-code", "anthropics/claude-code: Claude Code CLI - GitHub", 3),
  visit("https://weather.com/today", "Forecast"),
];

describe("history topics", () => {
  test("pages about the same thing meet across sites, and a site alone doesn't make a topic", () => {
    const topics = clusterHistory(readHistoryPages(history()), NOW);
    const topicOf = (part: string) => topics.find((topic) => topic.pages.some((page) => page.url.includes(part)))!;
    expect(topicOf("pubmed.ncbi.nlm.nih.gov/1")).toBe(topicOf("wiki/Rapamycin"));
    expect(topicOf("watch?v=b1")).toBe(topicOf("wiki/Rapamycin"));
    expect(topicOf("watch?v=b1")).not.toBe(topicOf("watch?v=a1"));
    expect(topicOf("google.com/search")).toBe(topicOf("docs.claude.com"));
    expect(topicOf("wiki/Rapamycin").label).toContain("Rapamycin");
    expect(topicOf("docs.claude.com").label).toContain("Claude");
    expect(topicOf("weather.com").kind).toBe("rest");
    expect(topics.flatMap((topic) => topic.pages)).toHaveLength(history().length);
    expect(clusterHistory(readHistoryPages(history().reverse()), NOW).map((topic) => topic.pages.length).sort()).toEqual(topics.map((topic) => topic.pages.length).sort());
  });
  test("one page reached through campaign links or many addresses is listed once", () => {
    const pages = readHistoryPages([visit("https://a.test/x?utm_source=mail", "X", 2), visit("https://a.test/x#part", "X", 3), visit("https://app.test/1", "Inbox"), visit("https://app.test/2", "Inbox"), visit("chrome://history/", "History")]);
    expect(pages.map((page) => [page.url, page.visits])).toEqual([["https://a.test/x", 5], ["https://app.test/1", 2]]);
  });
  test("three months of history groups quickly", () => {
    const nouns = ["mitochondria", "electron", "postgres", "sourdough", "violin", "glacier", "telescope", "marathon", "origami", "espresso"];
    const many = Array.from({ length: 6000 }, (_, index) => visit(`https://site${index % 140}.test/p/${index}`, `${nouns[index % 10]} ${nouns[(index * 7) % 10]} guide part ${index} for ${nouns[(index * 3) % 10]}`, index % 9));
    const start = performance.now();
    const topics = clusterHistory(readHistoryPages(many), NOW);
    expect(performance.now() - start).toBeLessThan(6000);
    expect(topics.length).toBeGreaterThan(1);
  });
  test("circles never overlap", () => {
    const circles = packCircles([90, 60, 60, 45, 45, 40, 40, 40, 40]);
    circles.forEach((a, i) => circles.slice(i + 1).forEach((b) => expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThanOrEqual(a.r + b.r)));
  });
});

test("sign-in, payment, keyed and local pages are private; ordinary reading isn't", () => {
  for (const url of ["https://a.test/login", "https://accounts.a.test/oauth2/start", "https://a.test/reset?token=1", "https://shop.test/checkout/2", "https://a.test/cb#access_token=1", "http://localhost:5173/x", "http://192.168.1.4/x", "https://nas.local/x"]) expect(isPrivatePage(url)).toBe(true);
  for (const url of ["https://www.acquisition.com/training/scaling", "https://a.test/blog/signing-bonuses", "https://youtube.com/watch?v=abc", "https://a.test/keyboards?color=red"]) expect(isPrivatePage(url)).toBe(false);
});

test("forgotten pages were read several times and then left; front pages and searches don't count", () => {
  const pages = readHistoryPages([
    visit("https://a.test/course", "Course", 6, 12), visit("https://a.test/", "Home", 90, 12), visit("https://a.test/once", "Once", 1, 12),
    visit("https://a.test/now", "Now", 9, 1), visit("https://www.google.com/search?q=x", "x - Google Search", 8, 12), visit("https://a.test/account/login", "Log in", 8, 12),
  ]);
  expect(forgottenPages(pages, NOW).map((page) => page.title)).toEqual(["Course"]);
});
