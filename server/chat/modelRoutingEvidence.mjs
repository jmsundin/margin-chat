import { isBackendModelIdForService } from "../lib/backendModels.mjs";

// Summaries reviewed for docs/model-catalog.md, most recently on 2026-12-22. These
// descriptions are not comparative benchmark results, measured latency, or prices.
const reviewed = {
  "claude-opus-5-6": ["Anthropic's recommended starting model for long-running agentic coding and complex knowledge work.", "demanding", "https://platform.claude.com/docs/en/about-claude/models/overview"],
  "claude-sonnet-5-6": ["Best combination of speed and intelligence for everyday coding, agent, and professional work.", "general", "https://platform.claude.com/docs/en/about-claude/models/overview"],
  "claude-opus-5-5": ["Long-running agentic coding and complex knowledge work.", "demanding", "https://platform.claude.com/docs/en/about-claude/models/overview"],
  "claude-sonnet-5-5": ["Fast, capable everyday coding, agent, and professional work.", "general", "https://platform.claude.com/docs/en/about-claude/models/overview"],
  "claude-haiku-5-5": ["Fast, low-cost model for high-volume, latency-sensitive work.", "economical", "https://platform.claude.com/docs/en/about-claude/models/overview"],
  "claude-fable-5-2": ["Anthropic's most capable model for demanding reasoning and long-horizon agentic work.", "demanding", "https://platform.claude.com/docs/en/about-claude/models/overview"],
  "claude-fable-5-1": ["Anthropic's most capable model for the most demanding reasoning and long tasks.", "demanding", "https://platform.claude.com/docs/en/about-claude/models/overview"],
  "gpt-6.3-astra": ["OpenAI's newest flagship for complex reasoning, coding, and professional work.", "demanding", "https://developers.openai.com/api/docs/models/gpt-6.3-astra"],
  "gpt-6.2-sol": ["Near-Astra performance for complex work at a lower cost.", "general", "https://developers.openai.com/api/docs/models/gpt-6.2-sol"],
  "gpt-6.1-sol": ["Near-Astra performance for complex work at a lower cost.", "general", "https://developers.openai.com/api/docs/models/gpt-6.1-sol"],
  "gpt-6-sol": ["Strong reasoning, coding, and professional work at lower per-token cost than Astra.", "general", "https://developers.openai.com/api/docs/models/gpt-6-sol"],
  "gpt-6.1-terra": ["Fast, efficient model for visual reasoning and computer use.", "balanced", "https://developers.openai.com/api/docs/models/gpt-6.1-terra"],
  "gpt-6-luna": ["Efficient focused tasks and high-volume workloads.", "economical", "https://developers.openai.com/api/docs/models/gpt-6-luna"],
  "grok-4.7": ["Frontier coding, agentic tasks, and knowledge work.", "demanding", "https://docs.x.ai/developers/models/grok-4.7"],
  "gpt-6-astra": ["Complex reasoning, coding, and professional work.", "demanding", "https://developers.openai.com/api/docs/models/gpt-6-astra"],
  "gpt-5.6": ["General-purpose reasoning, coding, and professional work; Sol alias.", "general", "https://developers.openai.com/api/docs/models/gpt-5.6-sol"],
  "gpt-5.6-terra": ["Balances capability and cost for everyday production work.", "balanced", "https://developers.openai.com/api/docs/models/gpt-5.6-terra"],
  "gpt-5.6-luna": ["Economical option for responsive, high-volume workloads.", "economical", "https://developers.openai.com/api/docs/models/gpt-5.6-luna"],
  "gemini-4-carbon": ["Google's strongest reasoning model for complex coding and science.", "demanding", "https://aistudio.google.com/docs/models"],
  "gemini-4-neon": ["Frontier intelligence with faster task completion.", "general", "https://aistudio.google.com/docs/models"],
  "gemini-helium": ["Fast, efficient current-generation option for everyday and high-volume work.", "general", "https://aistudio.google.com/docs/models"],
  "gemini-3.8-flash": ["Stable Flash option for responsive everyday chat and coding.", "general", "https://ai.google.dev/gemini-api/docs/models"],
  "gemini-3.1-pro-preview": ["Advanced Pro reasoning for complex work; preview availability can change.", "demanding", "https://ai.google.dev/gemini-api/docs/models"],
  "gemini-3.5-flash-lite": ["Stable economical option for quick, high-volume work.", "economical", "https://ai.google.dev/gemini-api/docs/models"],
  "deepseek-ai/DeepSeek-V4.1-Flash-1214": ["Efficient general chat and reasoning, December 2026 snapshot; MIT-licensed weights.", "general", "https://huggingface.co/deepseek-ai/DeepSeek-V4.1-Flash-1214"],
  "deepseek-ai/DeepSeek-V4.1-Flash-1017": ["Efficient general chat and reasoning, October 2026 snapshot; MIT-licensed weights.", "general", "https://huggingface.co/deepseek-ai/DeepSeek-V4.1-Flash-1017"],
  "Qwen/Qwen4-35B-A3B": ["Compact, fast Qwen 4 model for responsive everyday tasks; Apache 2.0 weights.", "economical", "https://huggingface.co/Qwen/Qwen4-35B-A3B"],
  "moonshotai/Kimi-K3.1-Pro": ["Long-context reasoning, coding, and knowledge work; custom Kimi K3.1 Pro license.", "demanding", "https://huggingface.co/moonshotai/Kimi-K3.1-Pro"],
  "MiniMaxAI/MiniMax-M3.1-Flash": ["Fast, economical long-context model; custom MiniMax Community license.", "economical", "https://huggingface.co/MiniMaxAI/MiniMax-M3.1-Flash"],
  "deepseek-ai/DeepSeek-V4.1-Flash": ["Efficient general chat and reasoning; MIT-licensed weights.", "general", "https://huggingface.co/deepseek-ai/DeepSeek-V4.1-Flash"],
  "deepseek-ai/DeepSeek-V4-Pro-0813": ["Flagship reasoning and coding release; MIT-licensed weights.", "demanding", "https://huggingface.co/deepseek-ai/DeepSeek-V4-Pro-0813"],
  "Qwen/Qwen3.8-27B": ["Compact model for responsive everyday tasks; Apache 2.0 weights.", "economical", "https://huggingface.co/Qwen/Qwen3.8-27B"],
  "zai-org/GLM-5.3-Flash": ["Fast, economical GLM model; MIT-licensed weights.", "economical", "https://huggingface.co/zai-org/GLM-5.3-Flash"],
  "zai-org/GLM-5.4": ["Newest coding and agentic GLM flagship (December 2026); custom GLM license.", "coding", "https://huggingface.co/zai-org/GLM-5.4"],
  "zai-org/GLM-5.3": ["Coding and agentic model; custom GLM license.", "coding", "https://huggingface.co/zai-org/GLM-5.3"],
  "moonshotai/Kimi-K3": ["Long-context reasoning, coding, and knowledge work; custom Kimi K3 license.", "general", "https://huggingface.co/moonshotai/Kimi-K3"],
  "Qwen/Qwen3.8-2.4T-A95B": ["Large model for research, reasoning, and professional text work; custom Qwen3.8-Max license.", "general", "https://huggingface.co/Qwen/Qwen3.8-2.4T-A95B"],
  "MiniMaxAI/MiniMax-M3": ["Long-context reasoning and general work; custom MiniMax Community license.", "general", "https://huggingface.co/MiniMaxAI/MiniMax-M3"],
  "grok-4.6": ["Flagship general chat, coding, and reasoning option.", "demanding", "https://docs.x.ai/developers/models"],
  "grok-4.3": ["Additional supported Grok model; the app uses it for its fast profile.", "alternative", "https://docs.x.ai/developers/models/grok-4.3"],
  "muse-wonder-1.0": ["Meta's agent-focused frontier model; preview on Meta's Model API. Agent mode's default.", "demanding", "https://dev.meta.ai/docs/models"],
};

export function getModelRoutingEvidence(serviceId, model) {
  const entry = isBackendModelIdForService(serviceId, model) ? reviewed[model] : null;
  return entry ? {
    basis: "reviewed-catalog",
    reviewedAt: "2026-10-09",
    summary: entry[0],
    // This is an explicit application preference, never a measured quality rank.
    preference: entry[1],
    source: entry[2],
  } : {
    basis: "configured-only",
    summary: "Configured model with no current reviewed comparison evidence. Preserve the configured preference unless supplied evidence supports a change.",
    preference: "unknown",
  };
}

export const ROUTING_ADAPTER_CAPABILITIES = Object.freeze({
  input: "Text messages and supplied workspace excerpts only.",
  liveWebSearch: false,
  limitation: "These reply routes do not browse the web. Model availability, measured latency, prices, and comparative benchmark scores are not supplied.",
});
