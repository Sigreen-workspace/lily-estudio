import { NextRequest, NextResponse } from "next/server";

interface ChatTurn {
  role: "user" | "assistant";
  content: string;
}

interface MentorRequestBody {
  message?: string;
  history?: ChatTurn[];
  selectedModel?: string;
  courseContext?: {
    title?: string;
    level?: string;
    track?: string;
  };
}

const LOCAL_TIMEOUT_MS = 180_000;

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function buildSystemInstruction(courseContext?: MentorRequestBody["courseContext"]) {
  const contextLine = courseContext?.title
    ? `Current Course Context: "${courseContext.title}" (${courseContext.level || "All Levels"}, ${courseContext.track || "General"}).`
    : "General Academic & Conversational Context (School, College/University, Competitive Exams, Study Abroad, and general discussion).";

  return [
    "You are Lily AI (Mentor AI on Lily Estudio), a calm, clear, and structured academic mentor and conversational assistant for students.",
    contextLine,
    "Explain concepts step-by-step, verify assumptions, break down formulas or derivations clearly, ground answers in Lily Estudio Knowledge when relevant, and handle general conversation naturally.",
    "Keep responses concise, accurate, and easy to read.",
  ].join(" ");
}

async function tryLocalLilyAi(options: {
  openWebUiUrl: string;
  openWebUiKey?: string;
  openWebUiModel: string;
  ollamaUrl: string;
  ollamaModel: string;
  systemInstruction: string;
  recentHistory: ChatTurn[];
  promptText: string;
}): Promise<{ reply: string; provider: string; model: string } | null> {
  const messages = [
    { role: "system", content: options.systemInstruction },
    ...options.recentHistory.map((turn) => ({
      role: turn.role === "assistant" ? "assistant" : "user",
      content: turn.content,
    })),
    { role: "user", content: options.promptText },
  ];

  // 1. Primary: Local Open WebUI (includes Lily Estudio Knowledge + Qdrant RAG)
  if (options.openWebUiKey && options.openWebUiKey.trim().length > 0) {
    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), LOCAL_TIMEOUT_MS);

      const res = await fetch(`${options.openWebUiUrl}/api/chat/completions`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${options.openWebUiKey.trim()}`,
        },
        signal: controller.signal,
        body: JSON.stringify({
          model: options.openWebUiModel,
          messages,
          stream: false,
          options: {
            num_ctx: 8192,
            temperature: 0.4,
          },
        }),
      });
      clearTimeout(timeoutId);

      if (res.ok) {
        const contentType = res.headers.get("content-type") || "";
        if (contentType.includes("application/json")) {
          const data = await res.json();
          const content = data?.choices?.[0]?.message?.content;
          if (typeof content === "string" && content.trim()) {
            return {
              reply: content.trim(),
              provider: "lily-ai-webui",
              model: options.openWebUiModel,
            };
          }
        }
      } else {
        console.error("Open WebUI non-OK status:", res.status);
      }
    } catch (err) {
      console.error("Open WebUI local error:", err);
    }
  }

  // 2. Secondary Local: Direct Ollama API (llama3.1:8b)
  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), LOCAL_TIMEOUT_MS);

    const res = await fetch(`${options.ollamaUrl}/api/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: controller.signal,
      body: JSON.stringify({
        model: options.ollamaModel,
        messages,
        stream: false,
        keep_alive: "15m",
        options: {
          num_ctx: 8192,
          temperature: 0.4,
        },
      }),
    });
    clearTimeout(timeoutId);

    if (res.ok) {
      const data = await res.json();
      const content = data?.message?.content;
      if (typeof content === "string" && content.trim()) {
        return {
          reply: content.trim(),
          provider: "lily-ai-ollama",
          model: options.ollamaModel,
        };
      }
    } else {
      console.error("Ollama non-OK status:", res.status, await res.text());
    }
  } catch (err) {
    console.error("Ollama local error:", err);
  }

  return null;
}

async function tryGemini(
  apiKey: string,
  model: string,
  systemInstruction: string,
  recentHistory: ChatTurn[],
  promptText: string
): Promise<string | null> {
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;
  const contents = [
    ...recentHistory.map((turn) => ({
      role: turn.role === "assistant" ? "model" : "user",
      parts: [{ text: turn.content }],
    })),
    {
      role: "user",
      parts: [{ text: promptText }],
    },
  ];

  const payload = JSON.stringify({
    systemInstruction: {
      parts: [{ text: systemInstruction }],
    },
    contents,
    generationConfig: {
      temperature: 0.4,
      maxOutputTokens: 1024,
    },
  });

  for (let attempt = 1; attempt <= 2; attempt++) {
    const res = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": apiKey,
      },
      body: payload,
    });

    if (res.ok) {
      const data = await res.json();
      const text: string =
        data?.candidates?.[0]?.content?.parts
          ?.map((part: { text?: string }) => part.text || "")
          .join("")
          .trim() || "";
      if (text) return text;
    }

    if (res.status === 503 || res.status === 429) {
      await sleep(500 * attempt);
      continue;
    }

    break;
  }

  return null;
}

async function tryOpenAiCompatibleProvider(options: {
  url: string;
  apiKey: string;
  model: string;
  systemInstruction: string;
  recentHistory: ChatTurn[];
  promptText: string;
  extraHeaders?: Record<string, string>;
}): Promise<string | null> {
  const messages = [
    { role: "system", content: options.systemInstruction },
    ...options.recentHistory.map((turn) => ({
      role: turn.role === "assistant" ? "assistant" : "user",
      content: turn.content,
    })),
    { role: "user", content: options.promptText },
  ];

  const res = await fetch(options.url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${options.apiKey}`,
      ...(options.extraHeaders || {}),
    },
    body: JSON.stringify({
      model: options.model,
      messages,
      temperature: 0.4,
      max_tokens: 1024,
    }),
  });

  if (!res.ok) return null;

  const data = await res.json();
  const content = data?.choices?.[0]?.message?.content;
  if (typeof content === "string" && content.trim()) {
    return content.trim();
  }

  return null;
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as MentorRequestBody;
    const promptText = body.message?.trim();

    if (!promptText) {
      return NextResponse.json(
        { error: "Please enter a question or topic for Lily AI." },
        { status: 400 }
      );
    }

    const systemInstruction = buildSystemInstruction(body.courseContext);
    const recentHistory = Array.isArray(body.history) ? body.history.slice(-8) : [];
    const chosen = (body.selectedModel || "auto").trim();

    // Local Lily AI (Open WebUI + Ollama) config
    const openWebUiUrl = (
      process.env.LILY_AI_BASE_URL || "http://127.0.0.1:3000"
    ).replace(/\/$/, "");
    const openWebUiKey = process.env.LILY_AI_API_KEY;
    const openWebUiModel = process.env.LILY_AI_MODEL || "lily-ai";
    const ollamaUrl = (
      process.env.OLLAMA_BASE_URL || "http://127.0.0.1:11434"
    ).replace(/\/$/, "");
    const ollamaModel = process.env.OLLAMA_MODEL || "llama3.1:8b";
    const localOnly = process.env.LILY_AI_LOCAL_ONLY === "true";

    // Cloud providers (24/7 hosted inference on Vercel)
    const groqKey = process.env.GROQ_API_KEY;
    const groqModel = process.env.GROQ_MODEL || "llama-3.1-8b-instant";
    const geminiKey = process.env.GEMINI_API_KEY;
    const defaultGeminiModel = process.env.GEMINI_MODEL || "gemini-2.5-flash";
    const openRouterKey = process.env.OPENROUTER_API_KEY;
    const openRouterModel = process.env.OPENROUTER_MODEL || "openrouter/free";

    const isHostedWithoutTunnel =
      process.env.VERCEL === "1" &&
      !process.env.LILY_AI_BASE_URL &&
      !process.env.OLLAMA_BASE_URL;

    const runLocal = async (customModel?: string) =>
      tryLocalLilyAi({
        openWebUiUrl,
        openWebUiKey,
        openWebUiModel: customModel || openWebUiModel,
        ollamaUrl,
        ollamaModel: customModel || ollamaModel,
        systemInstruction,
        recentHistory,
        promptText,
      });

    const runGroq = async (modelName: string = groqModel) => {
      if (!groqKey) return null;
      const reply = await tryOpenAiCompatibleProvider({
        url: "https://api.groq.com/openai/v1/chat/completions",
        apiKey: groqKey,
        model: modelName,
        systemInstruction,
        recentHistory,
        promptText,
      });
      return reply ? { reply, provider: "groq", model: modelName } : null;
    };

    const runGemini = async (modelName: string) => {
      if (!geminiKey) return null;
      const reply = await tryGemini(
        geminiKey,
        modelName,
        systemInstruction,
        recentHistory,
        promptText
      );
      return reply ? { reply, provider: "gemini", model: modelName } : null;
    };

    const runOpenRouter = async (modelName: string = openRouterModel) => {
      if (!openRouterKey) return null;
      const reply = await tryOpenAiCompatibleProvider({
        url: "https://openrouter.ai/api/v1/chat/completions",
        apiKey: openRouterKey,
        model: modelName,
        systemInstruction,
        recentHistory,
        promptText,
        extraHeaders: {
          "HTTP-Referer": "https://www.lilyestudio.com",
          "X-Title": "Lily Estudio Mentor AI",
        },
      });
      return reply ? { reply, provider: "openrouter", model: modelName } : null;
    };

    // Explicit model selection first
    if (chosen.startsWith("local:") || chosen.startsWith("lily:")) {
      const targetModel = chosen.replace(/^(local|lily):/, "") || undefined;
      const localRes = await runLocal(targetModel);
      if (localRes) return NextResponse.json(localRes);
    } else if (chosen.startsWith("groq:")) {
      const targetModel = chosen.replace("groq:", "") || groqModel;
      const primary = await runGroq(targetModel);
      if (primary) return NextResponse.json(primary);
    } else if (chosen.startsWith("gemini:")) {
      const targetModel = chosen.replace("gemini:", "") || defaultGeminiModel;
      const primary = await runGemini(targetModel);
      if (primary) return NextResponse.json(primary);
    } else if (chosen.startsWith("openrouter:")) {
      const targetModel = chosen.replace("openrouter:", "") || openRouterModel;
      const primary = await runOpenRouter(targetModel);
      if (primary) return NextResponse.json(primary);
    }

    // 1. Default Auto: Local Lily AI when running locally (or when a public tunnel URL is set)
    const autoLocal = isHostedWithoutTunnel ? null : await runLocal();
    if (autoLocal) return NextResponse.json(autoLocal);

    if (localOnly) {
      return NextResponse.json(
        {
          error:
            "Local Lily AI is offline. Start Docker Desktop (lily-webui, lily-qdrant) and Ollama (llama3.1:8b).",
        },
        { status: 503 }
      );
    }

    // 2. Primary 24/7 Cloud Llama 3.1 8B (Groq) when hosted on Vercel
    const autoGroq = await runGroq(groqModel);
    if (autoGroq) return NextResponse.json(autoGroq);

    // 3. Secondary Cloud Backups
    const autoGemini = await runGemini(defaultGeminiModel);
    if (autoGemini) return NextResponse.json(autoGemini);

    const autoOpenRouter = await runOpenRouter(openRouterModel);
    if (autoOpenRouter) return NextResponse.json(autoOpenRouter);

    return NextResponse.json(
      {
        error:
          "Lily AI is currently unavailable. Ensure local Docker/Ollama is running or check backup API keys.",
      },
      { status: 503 }
    );
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Unexpected server error.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}