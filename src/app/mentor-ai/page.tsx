"use client";

import React, { useState, useRef, useEffect } from "react";
import Link from "next/link";
import {
  Sparkles,
  Send,
  Loader2,
  RotateCcw,
  ArrowLeft,
  BookOpen,
  Lightbulb,
  HelpCircle,
} from "lucide-react";

interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  meta?: string;
}

const STARTER_PROMPTS = [
  "Explain a core concept step-by-step with a worked example",
  "Break down a formula and tell me when to apply it",
  "Quiz me with 3 practice questions on my current topic",
  "Help me structure a study plan for my upcoming exams",
];

export default function MentorAiPage() {
  const [input, setInput] = useState("");
  const [courseTitle, setCourseTitle] = useState("");
  const [selectedModel, setSelectedModel] = useState("auto");
  const [loading, setLoading] = useState(false);
  const idCounterRef = useRef(1);
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: "welcome",
      role: "assistant",
      content:
        "Welcome to Lily AI! Ask any academic question, paste a problem for a step-by-step breakdown, or chat about your study goals.",
    },
  ]);

  const bottomRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, loading]);

  const nextId = (prefix: string) => {
    idCounterRef.current += 1;
    return `${prefix}-${idCounterRef.current}`;
  };

  const sendMessage = async (rawText: string) => {
    const prompt = rawText.trim();
    if (!prompt || loading) return;

    const userMsg: ChatMessage = {
      id: nextId("u"),
      role: "user",
      content: prompt,
    };

    const nextHistory = [...messages, userMsg];
    setMessages(nextHistory);
    setInput("");
    setLoading(true);

    try {
      const res = await fetch("/api/mentor", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          message: prompt,
          selectedModel,
          history: nextHistory
            .filter((m) => m.id !== "welcome")
            .map(({ role, content }) => ({ role, content })),
          courseContext: courseTitle.trim()
            ? { title: courseTitle.trim() }
            : undefined,
        }),
      });

      const rawText = await res.text();
      const trimmed = rawText.trim();

      if (trimmed.startsWith("<!DOCTYPE") || trimmed.startsWith("<html")) {
        throw new Error(
          "Received HTML instead of JSON from /api/mentor. Verify src/app/api/mentor/route.ts exists and restart npm run dev."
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
      setMessages((prev) => [
        ...prev,
        {
          id: replyId,
          role: "assistant",
          content: payload.reply!,
          meta: engineLabel,
        },
      ]);
    } catch (err: unknown) {
      const errMsg =
        err instanceof Error ? err.message : "Failed to connect to Lily AI.";
      const errId = nextId("err");
      setMessages((prev) => [
        ...prev,
        {
          id: errId,
          role: "assistant",
          content: `⚠️ ${errMsg}`,
        },
      ]);
    } finally {
      setLoading(false);
    }
  };

  const handleReset = () => {
    setMessages([
      {
        id: nextId("welcome"),
        role: "assistant",
        content: "Chat cleared. What would you like to work on next?",
      },
    ]);
  };

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6">
      <div className="bg-white rounded-3xl border border-slate-200/80 p-5 sm:p-6 shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="space-y-1">
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#5C899D] hover:underline"
          >
            <ArrowLeft className="w-3.5 h-3.5" /> Back to Home
          </Link>
          <h1 className="text-2xl font-extrabold text-slate-800 flex items-center gap-2">
            <Sparkles className="w-6 h-6 text-[#74B49B]" /> Lily Mentor AI
          </h1>
          <p className="text-xs text-slate-500">
            Step-by-step academic guidance, problem breakdowns, and private study mentoring.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 text-xs">
          <input
            type="text"
            value={courseTitle}
            onChange={(e) => setCourseTitle(e.target.value)}
            placeholder="Optional subject/course..."
            className="px-3 py-2 rounded-xl border border-slate-200 bg-slate-50/70 focus:bg-white focus:outline-none focus:border-[#5C899D]"
          />

          <select
            value={selectedModel}
            onChange={(e) => setSelectedModel(e.target.value)}
            aria-label="Select AI Engine"
            className="px-3 py-2 rounded-xl border border-slate-200 bg-white font-semibold text-slate-700"
          >
            <option value="auto">Auto (Local Lily AI First)</option>
            <option value="local:lily-ai">Local · Lily AI (Open WebUI)</option>
            <option value="local:llama3.1:8b">Local · Ollama llama3.1:8b</option>
          </select>

          <button
            type="button"
            onClick={handleReset}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold transition cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" /> Clear
          </button>
        </div>
      </div>

      <div className="bg-white rounded-3xl border border-slate-200/80 shadow-xs overflow-hidden flex flex-col min-h-136 max-h-168">
        {messages.length <= 1 && (
          <div className="p-4 sm:p-5 bg-slate-50/70 border-b border-slate-200/70 space-y-2.5">
            <span className="text-[11px] font-extrabold uppercase tracking-wider text-slate-500 inline-flex items-center gap-1.5">
              <Lightbulb className="w-3.5 h-3.5 text-[#74B49B]" /> Quick Starters
            </span>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {STARTER_PROMPTS.map((prompt) => (
                <button
                  key={prompt}
                  type="button"
                  onClick={() => void sendMessage(prompt)}
                  className="text-left p-3 rounded-2xl bg-white hover:bg-[#74B49B]/10 border border-slate-200/80 hover:border-[#74B49B]/50 text-xs font-medium text-slate-700 transition cursor-pointer flex items-start gap-2"
                >
                  <HelpCircle className="w-3.5 h-3.5 text-[#5C899D] shrink-0 mt-0.5" />
                  <span>{prompt}</span>
                </button>
              ))}
            </div>
          </div>
        )}

        <div className="p-5 sm:p-6 space-y-4 overflow-y-auto flex-1 text-xs sm:text-sm">
          {messages.map((msg) => (
            <div
              key={msg.id}
              className={`space-y-1 ${
                msg.role === "user" ? "ml-10 sm:ml-20 text-right" : "mr-6 sm:mr-16 text-left"
              }`}
            >
              <div
                className={`inline-block text-left px-4 py-3 rounded-2xl whitespace-pre-wrap leading-relaxed ${
                  msg.role === "user"
                    ? "bg-[#74B49B] text-white font-medium shadow-2xs"
                    : "bg-slate-50 border border-slate-200/80 text-slate-800"
                }`}
              >
                {msg.content}
              </div>
              {msg.meta && (
                <span className="block text-[10px] font-semibold text-slate-400 px-1">
                  {msg.meta}
                </span>
              )}
            </div>
          ))}

          {loading && (
            <div className="mr-16">
              <div className="inline-flex items-center gap-2 px-4 py-3 rounded-2xl bg-slate-50 border border-slate-200/80 text-slate-500 text-xs">
                <Loader2 className="w-4 h-4 animate-spin text-[#5C899D]" />
                <span>Lily AI is thinking...</span>
              </div>
            </div>
          )}
          <div ref={bottomRef} />
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void sendMessage(input);
          }}
          className="p-3.5 sm:p-4 bg-white border-t border-slate-200/80 flex items-center gap-2.5"
        >
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Ask a question, paste a problem, or request a study breakdown..."
            disabled={loading}
            className="flex-1 px-4 py-3 text-xs sm:text-sm rounded-2xl border border-slate-200 focus:outline-none focus:border-[#5C899D] disabled:bg-slate-50"
          />
          <button
            type="submit"
            disabled={loading || !input.trim()}
            className="inline-flex items-center gap-1.5 px-5 py-3 rounded-2xl bg-[#74B49B] hover:bg-[#5f9c85] text-white text-xs sm:text-sm font-bold transition cursor-pointer disabled:opacity-50 shrink-0"
          >
            <Send className="w-4 h-4" />
            <span>Ask</span>
          </button>
        </form>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 px-1">
        <span className="inline-flex items-center gap-1.5">
          <BookOpen className="w-3.5 h-3.5 text-[#5C899D]" />
          Tip: Add a subject name above to tailor explanations to your syllabus.
        </span>
        <Link href="/courses" className="font-bold text-[#5C899D] hover:underline">
          Browse Course Library →
        </Link>
      </div>
    </div>
  );
}