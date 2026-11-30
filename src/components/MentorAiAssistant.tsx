"use client";

import React, { useState, useRef, useEffect } from "react";
import { Sparkles, X, Send, Loader2, RotateCcw } from "lucide-react";

interface MentorAiAssistantProps {
  courseTitle?: string;
  courseLevel?: string;
  courseTrack?: string;
}

interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  meta?: string;
}

export default function MentorAiAssistant({
  courseTitle,
  courseLevel,
  courseTrack,
}: MentorAiAssistantProps) {
  const [open, setOpen] = useState(false);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: "welcome",
      role: "assistant",
      content: courseTitle
        ? `Hi! I'm Lily AI. Ask me anything about "${courseTitle}"—concepts, step-by-step derivations, or quick practice checks.`
        : "Hi! I'm Lily AI, your study mentor on Lily Estudio. Ask me any academic question, problem breakdown, or general query.",
    },
  ]);

  const bottomRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, open, loading]);

  const handleReset = () => {
    setMessages([
      {
        id: `welcome-${Date.now()}`,
        role: "assistant",
        content: courseTitle
          ? `Conversation cleared. How can I help with "${courseTitle}"?`
          : "Conversation cleared. What would you like to study or discuss?",
      },
    ]);
  };

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    const prompt = input.trim();
    if (!prompt || loading) return;

    const userMessage: ChatMessage = {
      id: `u-${Date.now()}`,
      role: "user",
      content: prompt,
    };

    const nextHistory = [...messages, userMessage];
    setMessages(nextHistory);
    setInput("");
    setLoading(true);

    try {
      const res = await fetch("/api/mentor", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          message: prompt,
          history: nextHistory
            .filter((m) => m.id !== "welcome")
            .map(({ role, content }) => ({ role, content })),
          courseContext: courseTitle
            ? {
                title: courseTitle,
                level: courseLevel,
                track: courseTrack,
              }
            : undefined,
        }),
      });

      const rawText = await res.text();
      const trimmed = rawText.trim();

      if (trimmed.startsWith("<!DOCTYPE") || trimmed.startsWith("<html")) {
        throw new Error(
          "Received HTML instead of JSON from /api/mentor. Restart npm run dev and verify src/app/api/mentor/route.ts."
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
        throw new Error(
          payload.error || "Unable to get a response from Lily AI right now."
        );
      }

      const engineLabel =
        payload.provider?.startsWith("lily-ai")
          ? `Lily AI (${payload.model || "local"})`
          : payload.model
          ? `${payload.provider} · ${payload.model}`
          : undefined;

      setMessages((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: "assistant",
          content: payload.reply!,
          meta: engineLabel,
        },
      ]);
    } catch (err: unknown) {
      const errMsg =
        err instanceof Error ? err.message : "Failed to connect to Lily AI.";
      setMessages((prev) => [
        ...prev,
        {
          id: `err-${Date.now()}`,
          role: "assistant",
          content: `⚠️ ${errMsg}`,
        },
      ]);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      data-no-print="true"
      className="no-print fixed bottom-5 right-5 z-50 flex flex-col items-end"
    >
      {!open ? (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="inline-flex items-center gap-2 px-4 py-3 rounded-2xl bg-[#5C899D] hover:bg-[#4a7285] text-white text-xs font-bold shadow-lg transition cursor-pointer"
        >
          <Sparkles className="w-4 h-4 text-emerald-200" />
          Mentor AI
        </button>
      ) : (
        <div className="w-88 sm:w-96 bg-white rounded-3xl border border-slate-200 shadow-2xl overflow-hidden flex flex-col max-h-128">
          {/* Header */}
          <div className="px-4 py-3 bg-[#5C899D] text-white flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <Sparkles className="w-4 h-4 text-emerald-200 shrink-0" />
              <div className="min-w-0">
                <span className="text-xs font-extrabold block truncate">
                  {courseTitle ? `Lily AI · ${courseTitle}` : "Lily AI · Mentor"}
                </span>
                <span className="text-[10px] text-white/80 block">
                  Study Guidance &amp; General Chat
                </span>
              </div>
            </div>

            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={handleReset}
                title="Clear chat"
                aria-label="Clear chat"
                className="p-1.5 rounded-lg text-white/80 hover:text-white hover:bg-white/15 transition cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="Close Mentor AI"
                className="p-1.5 rounded-lg text-white/80 hover:text-white hover:bg-white/15 transition cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Messages */}
          <div className="p-4 space-y-3 overflow-y-auto flex-1 text-xs bg-slate-50/70">
            {messages.map((msg) => (
              <div
                key={msg.id}
                className={`space-y-1 ${
                  msg.role === "user" ? "ml-8 text-right" : "mr-6 text-left"
                }`}
              >
                <div
                  className={`inline-block text-left p-3 rounded-2xl whitespace-pre-wrap leading-relaxed ${
                    msg.role === "user"
                      ? "bg-[#74B49B] text-white font-medium"
                      : "bg-white border border-slate-200/80 text-slate-800 shadow-2xs"
                  }`}
                >
                  {msg.content}
                </div>
                {msg.meta && (
                  <span className="block text-[10px] text-slate-400 px-1">
                    {msg.meta}
                  </span>
                )}
              </div>
            ))}

            {loading && (
              <div className="mr-6">
                <div className="inline-flex items-center gap-2 px-3 py-2.5 rounded-2xl bg-white border border-slate-200/80 text-slate-500 text-xs">
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-[#5C899D]" />
                  <span>Lily AI is thinking...</span>
                </div>
              </div>
            )}
            <div ref={bottomRef} />
          </div>

          {/* Input Form */}
          <form
            onSubmit={(e) => void handleSend(e)}
            className="p-2.5 bg-white border-t border-slate-200 flex items-center gap-2"
          >
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Ask a question or topic..."
              disabled={loading}
              className="flex-1 px-3 py-2 text-xs rounded-xl border border-slate-200 focus:outline-none focus:border-[#5C899D] disabled:bg-slate-50"
            />
            <button
              type="submit"
              disabled={loading || !input.trim()}
              aria-label="Send message"
              className="p-2 rounded-xl bg-[#74B49B] hover:bg-[#5f9c85] text-white transition cursor-pointer disabled:opacity-50 shrink-0"
            >
              <Send className="w-4 h-4" />
            </button>
          </form>
        </div>
      )}
    </div>
  );
}