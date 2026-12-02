"use client";

import React, { useState, useRef, useEffect } from "react";
import Link from "next/link";
import {
  Sparkles,
  Send,
  Loader2,
  ArrowLeft,
  Copy,
  Check,
  RefreshCw,
  Plus,
  MessageSquare,
  Trash2,
  PanelLeftOpen,
  PanelLeftClose,
  X,
  Square,
} from "lucide-react";

const STORAGE_KEY = "lily_estudio_mentor_threads_v1";

const STARTER_PROMPTS = [
  "Explain a complex concept clearly with real-world examples",
  "Break down a formula or derivation step-by-step",
  "Help me solve a problem and check my approach",
  "Summarize a topic into key notes and practice questions",
];

interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  meta?: string;
  isError?: boolean;
}

interface ChatThread {
  id: string;
  title: string;
  updatedAt: number;
  messages: ChatMessage[];
}

function createWelcomeMessage(customText?: string): ChatMessage {
  return {
    id: "welcome",
    role: "assistant",
    content:
      customText ||
      "Hello! I'm **Lily AI**. Ask anything—concepts, step-by-step problem solving, code, exam prep, or general ideas.",
  };
}

function createNewThread(): ChatThread {
  return {
    id: `thread-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    title: "New Chat",
    updatedAt: Date.now(),
    messages: [createWelcomeMessage()],
  };
}

function loadInitialThreads(): ChatThread[] {
  if (typeof window === "undefined") return [createNewThread()];
  try {
    const saved = window.localStorage.getItem(STORAGE_KEY);
    if (saved) {
      const parsed = JSON.parse(saved) as ChatThread[];
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    }
  } catch {
    // Ignore storage errors
  }
  return [createNewThread()];
}

function normalizeHref(rawUrl: string): string {
  const cleaned = rawUrl.trim().replace(/[),.;:!?]+$/, "");
  if (/^https?:\/\//i.test(cleaned)) return cleaned;
  return `https://${cleaned}`;
}

function prettifyMathExpression(raw: string): string {
  return raw
    .replace(/\\displaystyle\s*/g, "")
    .replace(/\\left\(/g, "(")
    .replace(/\\right\)/g, ")")
    .replace(/\\left\[/g, "[")
    .replace(/\\right\]/g, "]")
    .replace(/\\neq/g, "≠")
    .replace(/\\leq/g, "≤")
    .replace(/\\geq/g, "≥")
    .replace(/\\approx/g, "≈")
    .replace(/\\pm/g, "±")
    .replace(/\\times/g, "×")
    .replace(/\\cdot/g, "·")
    .replace(/\\frac\{([^{}]+)\}\{([^{}]+)\}/g, "($1 / $2)")
    .replace(/\\sqrt\{([^{}]+)\}/g, "√($1)")
    .replace(/\\!/g, "")
    .trim();
}

function renderMathAndTextTokens(text: string): React.ReactNode[] {
  const normalized = text
    .replace(/\\\[/g, " ")
    .replace(/\\\]/g, " ")
    .replace(/\\\(/g, " ")
    .replace(/\\\)/g, " ");

  const formatted = prettifyMathExpression(normalized);

  const pattern =
    /(\*\*[^*]+\*\*|`[^`]+`|\^\{[^}]+\}|_\{[^}]+\}|https?:\/\/[^\s<]+|(?:www\.)?[a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)+(?:\/[^\s<]*)?)/g;
  const tokens = formatted.split(pattern);

  return tokens.map((token, idx) => {
    if (!token) return null;

    if (token.startsWith("**") && token.endsWith("**") && token.length > 4) {
      return (
        <strong key={idx} className="font-semibold text-slate-950">
          {renderMathAndTextTokens(token.slice(2, -2))}
        </strong>
      );
    }

    if (token.startsWith("`") && token.endsWith("`") && token.length > 2) {
      return (
        <code
          key={idx}
          className="rounded-md bg-slate-200/75 px-1.5 py-0.5 font-mono text-[12.5px] sm:text-[13px] text-slate-900 wrap-break-word"
        >
          {token.slice(1, -1)}
        </code>
      );
    }

    if (token.startsWith("^{") && token.endsWith("}")) {
      return (
        <sup key={idx} className="text-[0.75em] font-semibold leading-none">
          {token.slice(2, -1)}
        </sup>
      );
    }

    if (token.startsWith("_{") && token.endsWith("}")) {
      return (
        <sub key={idx} className="text-[0.75em] font-semibold leading-none">
          {token.slice(2, -1)}
        </sub>
      );
    }

    if (
      /^https?:\/\//i.test(token) ||
      /^(?:www\.)?[a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)+(?:\/[^\s<]*)?$/.test(token)
    ) {
      const trailingMatch = token.match(/([),.;:!?]+)$/);
      const trailingPunct = trailingMatch ? trailingMatch[1] : "";
      const linkLabel = trailingPunct
        ? token.slice(0, -trailingPunct.length)
        : token;
      const href = normalizeHref(linkLabel);

      return (
        <React.Fragment key={idx}>
          <a
            href={href}
            target="_blank"
            rel="noopener noreferrer"
            className="font-medium text-[#5C899D] underline decoration-[#5C899D]/50 underline-offset-2 hover:text-[#3f687a] hover:decoration-[#5C899D] break-all"
          >
            {linkLabel}
          </a>
          {trailingPunct}
        </React.Fragment>
      );
    }

    return <React.Fragment key={idx}>{token}</React.Fragment>;
  });
}

function FormattedMarkdown({ content }: { content: string }) {
  const cleanedLines = content
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l !== "\\[" && l !== "\\]");

  const elements: React.ReactNode[] = [];
  let i = 0;
  let stepCounter = 1;

  while (i < cleanedLines.length) {
    const trimmed = cleanedLines[i];

    if (!trimmed) {
      i++;
      continue;
    }

    if (trimmed.startsWith("```")) {
      const codeLines: string[] = [];
      i++;
      while (i < cleanedLines.length && !cleanedLines[i].startsWith("```")) {
        codeLines.push(cleanedLines[i]);
        i++;
      }
      elements.push(
        <pre
          key={`code-${i}`}
          className="my-3 max-w-full overflow-x-auto rounded-xl bg-slate-900 p-3 sm:p-3.5 font-mono text-xs sm:text-[13px] leading-relaxed text-slate-100"
        >
          <code>{codeLines.join("\n")}</code>
        </pre>
      );
      i++;
      continue;
    }

    const headingMatch = trimmed.match(/^(#{1,3})\s+(.+)$/);
    if (headingMatch) {
      stepCounter = 1;
      const level = headingMatch[1].length;
      const headingText = headingMatch[2];
      const headingClass =
        level === 1
          ? "mt-4 mb-2 first:mt-0 text-base sm:text-lg font-bold tracking-tight text-slate-900"
          : level === 2
          ? "mt-4 mb-1.5 first:mt-0 text-[15px] sm:text-base font-bold tracking-tight text-slate-900"
          : "mt-3 mb-1 first:mt-0 text-sm sm:text-[15px] font-bold text-slate-900";
      elements.push(
        <h3 key={`h-${i}`} className={headingClass}>
          {renderMathAndTextTokens(headingText)}
        </h3>
      );
      i++;
      continue;
    }

    if (/^\*\*[^*]+\*\*:?$/.test(trimmed)) {
      stepCounter = 1;
      elements.push(
        <p
          key={`bh-${i}`}
          className="mt-3.5 mb-1.5 first:mt-0 text-sm sm:text-[15px] font-bold text-slate-900"
        >
          {renderMathAndTextTokens(trimmed.replace(/\*\*/g, ""))}
        </p>
      );
      i++;
      continue;
    }

    if (/^[-*]\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < cleanedLines.length && /^[-*]\s+/.test(cleanedLines[i])) {
        items.push(cleanedLines[i].replace(/^[-*]\s+/, ""));
        i++;
      }
      elements.push(
        <ul
          key={`ul-${i}`}
          className="my-2.5 list-disc space-y-1.5 pl-5 text-slate-800"
        >
          {items.map((item, idx) => (
            <li key={idx} className="leading-[1.65]">
              {renderMathAndTextTokens(item)}
            </li>
          ))}
        </ul>
      );
      continue;
    }

    if (/^\d+\.\s+/.test(trimmed)) {
      const currentNum = stepCounter++;
      const stepTitle = trimmed.replace(/^\d+\.\s+/, "");
      const mathSubLines: string[] = [];
      i++;

      while (
        i < cleanedLines.length &&
        !/^\d+\.\s+/.test(cleanedLines[i]) &&
        !/^[-*]\s+/.test(cleanedLines[i]) &&
        !/^(#{1,3})\s+/.test(cleanedLines[i]) &&
        !cleanedLines[i].startsWith("```")
      ) {
        mathSubLines.push(cleanedLines[i]);
        i++;
      }

      elements.push(
        <div key={`step-${i}-${currentNum}`} className="my-3 space-y-1.5">
          <div className="flex items-baseline gap-2 text-slate-900 font-semibold">
            <span className="text-sm font-bold text-[#5C899D]">{currentNum}.</span>
            <span className="leading-[1.6]">{renderMathAndTextTokens(stepTitle)}</span>
          </div>
          {mathSubLines.length > 0 && (
            <div className="ml-5 rounded-xl bg-white/90 border border-slate-200/80 px-3.5 py-2 font-mono text-[13.5px] text-slate-900 space-y-1 overflow-x-auto">
              {mathSubLines.map((sub, sIdx) => (
                <div key={sIdx}>{renderMathAndTextTokens(sub)}</div>
              ))}
            </div>
          )}
        </div>
      );
      continue;
    }

    const isEquationLine =
      /=/.test(trimmed) && trimmed.length < 90 && !/[.!?]$/.test(trimmed);

    if (isEquationLine) {
      elements.push(
        <div
          key={`eq-${i}`}
          className="my-2.5 rounded-xl bg-white/90 border border-slate-200/80 px-3.5 py-2 font-mono text-[13.5px] text-slate-900 overflow-x-auto"
        >
          {renderMathAndTextTokens(trimmed)}
        </div>
      );
    } else {
      elements.push(
        <p key={`p-${i}`} className="mb-2.5 last:mb-0 leading-[1.7] text-slate-800">
          {renderMathAndTextTokens(trimmed)}
        </p>
      );
    }
    i++;
  }

  return <div className="space-y-0.5 wrap-break-word">{elements}</div>;
}

export default function MentorAiPage() {
  const [threads, setThreads] = useState<ChatThread[]>(loadInitialThreads);
  const [activeThreadId, setActiveThreadId] = useState<string>(
    () => loadInitialThreads()[0]?.id || ""
  );

  const currentThread =
    threads.find((t) => t.id === activeThreadId) || threads[0];
  const effectiveThreadId = currentThread?.id || "";
  const messages = currentThread?.messages || [createWelcomeMessage()];

  const [input, setInput] = useState("");
  const [selectedModel, setSelectedModel] = useState("auto");
  const [loading, setLoading] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [desktopSidebarOpen, setDesktopSidebarOpen] = useState(true);
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);

  const idCounterRef = useRef(1);
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(threads.slice(0, 25)));
    } catch {
      // Ignore quota errors
    }
  }, [threads]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages.length, loading, effectiveThreadId]);

  const nextId = (prefix: string) => {
    idCounterRef.current += 1;
    return `${prefix}-${idCounterRef.current}`;
  };

  const updateThreadMessages = (
    threadId: string,
    updater: (prevMsgs: ChatMessage[]) => ChatMessage[],
    firstUserPrompt?: string
  ) => {
    setThreads((prev) =>
      prev.map((t) => {
        if (t.id !== threadId) return t;
        const nextMsgs = updater(t.messages);
        const derivedTitle =
          t.title === "New Chat" && firstUserPrompt
            ? firstUserPrompt.slice(0, 38) + (firstUserPrompt.length > 38 ? "..." : "")
            : t.title;
        return {
          ...t,
          title: derivedTitle,
          updatedAt: Date.now(),
          messages: nextMsgs,
        };
      })
    );
  };

  const handleStopResponse = () => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
  };

  const handleNewChat = () => {
    if (loading) handleStopResponse();
    const fresh = createNewThread();
    setThreads((prev) => [fresh, ...prev]);
    setActiveThreadId(fresh.id);
    setInput("");
    setMobileDrawerOpen(false);
  };

  const handleSelectThread = (threadId: string) => {
    if (loading) handleStopResponse();
    setActiveThreadId(threadId);
    setMobileDrawerOpen(false);
  };

  const handleDeleteThread = (threadId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    if (loading && effectiveThreadId === threadId) {
      handleStopResponse();
    }

    const remaining = threads.filter((t) => t.id !== threadId);
    if (remaining.length === 0) {
      const replacement = createNewThread();
      setThreads([replacement]);
      setActiveThreadId(replacement.id);
      return;
    }

    setThreads(remaining);
    if (effectiveThreadId === threadId) {
      setActiveThreadId(remaining[0].id);
    }
  };

  const sendMessage = async (rawPrompt: string, baseMessages?: ChatMessage[]) => {
    const prompt = rawPrompt.trim();
    if (!prompt || loading || !effectiveThreadId) return;

    const targetThreadId = effectiveThreadId;
    const currentList = baseMessages ?? messages;

    const userMsg: ChatMessage = {
      id: nextId("u"),
      role: "user",
      content: prompt,
    };

    const nextHistory = [...currentList, userMsg];
    updateThreadMessages(targetThreadId, () => nextHistory, prompt);
    setInput("");
    setLoading(true);

    const controller = new AbortController();
    abortControllerRef.current = controller;

    try {
      const res = await fetch("/api/mentor", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify({
          message: prompt,
          selectedModel,
          history: nextHistory
            .filter((m) => m.id !== "welcome" && !m.isError)
            .map(({ role, content }) => ({ role, content })),
        }),
      });

      const responseText = await res.text();
      const trimmed = responseText.trim();

      if (trimmed.startsWith("<!DOCTYPE") || trimmed.startsWith("<html")) {
        throw new Error(
          "Received HTML instead of JSON from /api/mentor. Verify src/app/api/mentor/route.ts exists."
        );
      }

      let payload: {
        reply?: string;
        provider?: string;
        model?: string;
        error?: string;
      };

      try {
        payload = JSON.parse(trimmed) as {
          reply?: string;
          provider?: string;
          model?: string;
          error?: string;
        };
      } catch {
        throw new Error(trimmed || "Invalid response format from /api/mentor.");
      }

      if (!res.ok || !payload.reply) {
        throw new Error(payload.error || "Unable to reach Lily AI right now.");
      }

      const engineLabel = payload.provider?.startsWith("lily-ai")
        ? `Lily AI (${payload.model || "local"})`
        : payload.model
        ? `${payload.provider} · ${payload.model}`
        : undefined;

      const replyId = nextId("a");
      updateThreadMessages(targetThreadId, (prev) => [
        ...prev,
        {
          id: replyId,
          role: "assistant",
          content: payload.reply!,
          meta: engineLabel,
        },
      ]);
    } catch (err: unknown) {
      if (err instanceof DOMException && err.name === "AbortError") {
        const stoppedId = nextId("stopped");
        updateThreadMessages(targetThreadId, (prev) => [
          ...prev,
          {
            id: stoppedId,
            role: "assistant",
            content: "_Response stopped._",
            meta: "Stopped by user",
          },
        ]);
      } else {
        const errMsg =
          err instanceof Error ? err.message : "Failed to connect to Lily AI.";
        const errId = nextId("err");
        updateThreadMessages(targetThreadId, (prev) => [
          ...prev,
          {
            id: errId,
            role: "assistant",
            content: errMsg,
            isError: true,
          },
        ]);
      }
    } finally {
      abortControllerRef.current = null;
      setLoading(false);
    }
  };

  const handleCopy = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId(null), 1600);
    } catch {
      // Clipboard unavailable
    }
  };

  const handleRegenerate = (assistantIdx: number) => {
    if (loading || !effectiveThreadId) return;
    for (let i = assistantIdx - 1; i >= 0; i--) {
      if (messages[i].role === "user") {
        const promptToRetry = messages[i].content;
        const priorMessages = messages.slice(0, i);
        updateThreadMessages(effectiveThreadId, () => priorMessages);
        void sendMessage(promptToRetry, priorMessages);
        break;
      }
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      if (!loading) {
        void sendMessage(input);
      }
    }
  };

  const sidebarContent = (isMobile: boolean) => (
    <div className="flex flex-col h-full bg-slate-50/95">
      <div className="p-3.5 border-b border-slate-200/80 flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={handleNewChat}
          className="flex-1 min-h-10 inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#74B49B] hover:bg-[#5f9c85] text-white text-xs sm:text-sm font-bold transition cursor-pointer"
        >
          <Plus className="w-4 h-4"/> New Chat
        </button>
        <button
          type="button"
          onClick={() =>
            isMobile ? setMobileDrawerOpen(false) : setDesktopSidebarOpen(false)
          }
          title={isMobile ? "Close menu" : "Hide sidebar"}
          className="min-h-10 min-w-10 inline-flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-200/70 transition cursor-pointer"
        >
          {isMobile ? (
            <X className="w-4 h-4"/>
          ) : (
            <PanelLeftClose className="w-4 h-4"/>
          )}
        </button>
      </div>

      <div className="flex-1 overflow-y-auto p-2.5 space-y-1">
        {threads.map((thread) => {
          const isActive = thread.id === effectiveThreadId;
          return (
            <div
              key={thread.id}
              onClick={() => handleSelectThread(thread.id)}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === "Enter") handleSelectThread(thread.id);
              }}
              className={`group flex items-center justify-between gap-2 px-3 py-2.5 min-h-10 rounded-xl text-xs sm:text-[13px] font-medium transition cursor-pointer ${
                isActive
                  ? "bg-white text-slate-900 shadow-2xs border border-slate-200/80"
                  : "text-slate-600 hover:bg-slate-200/50"
              }`}
            >
              <div className="flex items-center gap-2 min-w-0">
                <MessageSquare className="w-3.5 h-3.5 text-[#5C899D] shrink-0"/>
                <span className="truncate">{thread.title}</span>
              </div>
              {threads.length > 1 && (
                <button
                  type="button"
                  onClick={(e) => handleDeleteThread(thread.id, e)}
                  title="Delete chat"
                  className="opacity-100 md:opacity-0 md:group-hover:opacity-100 p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5"/>
                </button>
              )}
            </div>
          );
        })}
      </div>

      <div className="p-3.5 border-t border-slate-200/80">
        <Link className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#5C899D] hover:underline" href="/">
          <ArrowLeft className="w-3.5 h-3.5"/> Back to Lily Estudio
        </Link>
      </div>
    </div>
  );

  return (
    <div className="w-full max-w-7xl mx-auto px-0 sm:px-4 md:px-6 lg:px-8 py-0 sm:py-3 md:py-4 flex-1 flex flex-col">
      <div className="relative bg-white sm:rounded-3xl border-y sm:border border-slate-200/80 shadow-xs overflow-hidden flex flex-1 h-[calc(100dvh-4.25rem)] sm:h-[calc(100dvh-5.5rem)]">
        {mobileDrawerOpen && (
          <div className="fixed inset-0 z-50 flex md:hidden">
            <div
              className="fixed inset-0 bg-slate-900/40 backdrop-blur-[1px]"
              onClick={() => setMobileDrawerOpen(false)}
            />
            <aside className="relative z-10 w-72 max-w-[82vw] h-full shadow-xl border-r border-slate-200">
              {sidebarContent(true)}
            </aside>
          </div>
        )}

        {desktopSidebarOpen && (
          <aside className="hidden md:flex w-64 lg:w-72 shrink-0 border-r border-slate-200/80 flex-col">
            {sidebarContent(false)}
          </aside>
        )}

        <section className="flex-1 flex flex-col min-w-0 bg-white">
          <header className="px-3 sm:px-6 py-2.5 sm:py-3.5 border-b border-slate-200/80 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <button
                type="button"
                onClick={() => setMobileDrawerOpen(true)}
                title="Open chats"
                className="md:hidden min-h-9.5 min-w-9.5 inline-flex items-center justify-center rounded-xl border border-slate-200 text-slate-600 hover:bg-slate-100 transition cursor-pointer"
              >
                <PanelLeftOpen className="w-4 h-4"/>
              </button>

              {!desktopSidebarOpen && (
                <button
                  type="button"
                  onClick={() => setDesktopSidebarOpen(true)}
                  title="Show chats"
                  className="hidden md:inline-flex min-h-9.5 min-w-9.5 items-center justify-center rounded-xl border border-slate-200 text-slate-600 hover:bg-slate-100 transition cursor-pointer"
                >
                  <PanelLeftOpen className="w-4 h-4"/>
                </button>
              )}

              <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
                <Sparkles className="w-4 h-4 sm:w-5 sm:h-5 text-[#74B49B] shrink-0"/>
                <h1 className="text-sm sm:text-lg font-extrabold tracking-tight text-slate-800 truncate">
                  Lily AI
                </h1>
              </div>
            </div>

            <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
              <button
                type="button"
                onClick={handleNewChat}
                title="New chat"
                className="md:hidden min-h-9 min-w-9 inline-flex items-center justify-center rounded-xl border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 transition cursor-pointer"
              >
                <Plus className="w-4 h-4"/>
              </button>

              <select
                value={selectedModel}
                onChange={(e) => setSelectedModel(e.target.value)}
                aria-label="Select AI Engine"
                className="max-w-36 sm:max-w-none px-2.5 sm:px-3 py-1.5 min-h-9 rounded-xl border border-slate-200 bg-slate-50/80 text-[11px] sm:text-xs font-semibold text-slate-700 focus:outline-none focus:border-[#5C899D] truncate"
              >
                <option value="auto">Auto (Local First)</option>
                <option value="local:lily-ai">Local · Lily AI</option>
                <option value="local:llama3.1:8b">Local · llama3.1:8b</option>
              </select>
            </div>
          </header>

          <div className="flex-1 overflow-y-auto px-3 sm:px-6 md:px-8 py-4 sm:py-6 space-y-5 sm:space-y-6">
            {messages.length <= 1 && (
              <div className="max-w-3xl mx-auto pt-1 sm:pt-2 pb-3 sm:pb-4 space-y-3 sm:space-y-4">
                <div className="text-center space-y-1 px-2">
                  <h2 className="text-lg sm:text-2xl font-extrabold tracking-tight text-slate-900">
                    What can I help you with today?
                  </h2>
                  <p className="text-xs sm:text-sm text-slate-500">
                    Ask questions, solve problems step-by-step, write code, or brainstorm ideas.
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 sm:gap-2.5">
                  {STARTER_PROMPTS.map((prompt) => (
                    <button
                      key={prompt}
                      type="button"
                      onClick={() => void sendMessage(prompt)}
                      className="text-left p-3 sm:p-3.5 rounded-2xl bg-slate-50/80 hover:bg-[#74B49B]/10 border border-slate-200/80 hover:border-[#74B49B]/50 text-xs sm:text-[13px] font-medium text-slate-700 transition cursor-pointer"
                    >
                      {prompt}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="max-w-4xl mx-auto space-y-5 sm:space-y-6">
              {messages.map((msg, idx) => (
                <div
                  key={`${msg.id}-${idx}`}
                  className={`space-y-1.5 ${
                    msg.role === "user" ? "text-right" : "text-left"
                  }`}
                >
                  <div
                    className={`inline-block text-left px-3.5 py-3 sm:px-5 sm:py-4 rounded-2xl text-sm sm:text-[15px] leading-[1.68] sm:leading-[1.7] ${
                      msg.role === "user"
                        ? "max-w-[90%] sm:max-w-[80%] md:max-w-xl bg-[#74B49B] text-white font-medium shadow-2xs whitespace-pre-wrap wrap-break-word"
                        : msg.isError
                        ? "max-w-full sm:max-w-3xl bg-amber-50 border border-amber-200 text-amber-900 font-medium"
                        : "max-w-full sm:max-w-[72ch] bg-slate-50/90 border border-slate-200/80 text-slate-800"
                    }`}
                  >
                    {msg.role === "user" ? (
                      msg.content
                    ) : msg.isError ? (
                      <span>⚠️ {msg.content}</span>
                    ) : msg.content === "_Response stopped._" ? (
                      <span className="italic text-slate-500">Response stopped.</span>
                    ) : (
                      <FormattedMarkdown content={msg.content}/>
                    )}
                  </div>

                  {msg.role === "assistant" && !msg.isError && (
                    <div className="flex flex-wrap items-center gap-3 px-1 text-[11px] font-medium text-slate-400">
                      {msg.meta && <span>{msg.meta}</span>}
                      {msg.content !== "_Response stopped._" && (
                        <button
                          type="button"
                          onClick={() => void handleCopy(msg.id, msg.content)}
                          className="inline-flex items-center gap-1 py-0.5 hover:text-slate-700 transition cursor-pointer"
                        >
                          {copiedId === msg.id ? (
                            <>
                              <Check className="w-3 h-3 text-[#74B49B]"/> Copied
                            </>
                          ) : (
                            <>
                              <Copy className="w-3 h-3"/> Copy
                            </>
                          )}
                        </button>
                      )}
                      {msg.id !== "welcome" && (
                        <button
                          type="button"
                          onClick={() => handleRegenerate(idx)}
                          className="inline-flex items-center gap-1 py-0.5 hover:text-slate-700 transition cursor-pointer"
                        >
                          <RefreshCw className="w-3 h-3"/> Regenerate
                        </button>
                      )}
                    </div>
                  )}
                </div>
              ))}

              {loading && (
                <div className="text-left">
                  <div className="inline-flex items-center gap-2.5 px-4 py-3 rounded-2xl bg-slate-50 border border-slate-200/80 text-slate-500 text-xs sm:text-sm">
                    <Loader2 className="w-4 h-4 animate-spin text-[#5C899D]"/>
                    <span>Lily AI is thinking...</span>
                  </div>
                </div>
              )}
              <div ref={bottomRef} />
            </div>
          </div>

          <div className="p-2.5 sm:p-4 border-t border-slate-200/80 bg-white">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (loading) {
                  handleStopResponse();
                } else {
                  void sendMessage(input);
                }
              }}
              className="max-w-4xl mx-auto flex items-end gap-2 sm:gap-2.5"
            >
              <textarea
                rows={1}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={handleKeyDown}
                placeholder={
                  loading
                    ? "Lily AI is generating... click Stop to pause"
                    : "Ask anything..."
                }
                disabled={loading}
                className="flex-1 px-3.5 sm:px-4 py-2.5 sm:py-3 text-base sm:text-sm rounded-2xl border border-slate-200 bg-slate-50/70 focus:bg-white focus:outline-none focus:border-[#5C899D] disabled:bg-slate-50 resize-y min-h-11 max-h-36 leading-snug"
              />
              {loading ? (
                <button
                  type="button"
                  onClick={handleStopResponse}
                  aria-label="Stop response"
                  className="h-11 inline-flex items-center justify-center gap-1.5 px-3.5 sm:px-5 rounded-2xl bg-slate-800 hover:bg-slate-900 text-white text-sm font-bold transition cursor-pointer shrink-0"
                >
                  <Square className="w-3.5 h-3.5 fill-current"/>
                  <span className="hidden sm:inline">Stop</span>
                </button>
              ) : (
                <button
                  type="submit"
                  disabled={!input.trim()}
                  aria-label="Send message"
                  className="h-11 inline-flex items-center justify-center gap-1.5 px-3.5 sm:px-5 rounded-2xl bg-[#74B49B] hover:bg-[#5f9c85] text-white text-sm font-bold transition cursor-pointer disabled:opacity-50 shrink-0"
                >
                  <Send className="w-4 h-4"/>
                  <span className="hidden sm:inline">Ask</span>
                </button>
              )}
            </form>
          </div>
        </section>
      </div>
    </div>
  );
}
