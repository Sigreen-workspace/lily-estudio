import { NextRequest, NextResponse } from "next/server";

// ============================================================================
// CUSTOMIZATION MARKERS — Tunable Timeouts, Context & Retry Settings
// ============================================================================
// Fast health-check timeout when laptop is OFF (3s)
const LOCAL_PING_TIMEOUT_MS = 3_000;
// Full generation timeout when laptop is ON (allows cold-start model load)
const LOCAL_GENERATION_TIMEOUT_MS = 60_000;
// Context window size for local Ollama/WebUI (4096 keeps VRAM fast & stable)
const LOCAL_NUM_CTX = 4096;
// Cloud provider timeout per attempt
const CLOUD_TIMEOUT_MS = 20_000;
// Max retries when cloud provider returns 429 (Busy/Rate Limit) or 503
const CLOUD_MAX_RETRIES = 2;
// Default active Groq model fallback if GROQ_MODEL is unset or returns 404
const DEFAULT_GROQ_MODEL = "openai/gpt-oss-120b";
// ============================================================================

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

  // 1. Primary Local: Open WebUI (includes Lily Estudio Knowledge + Qdrant RAG)
  if (options.openWebUiKey && options.openWebUiKey.trim().length > 0) {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), LOCAL_GENERATION_TIMEOUT_MS);
    try {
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
            num_ctx: LOCAL_NUM_CTX,
            temperature: 0.4,
          },
        }),
      });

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
      console.error("Open WebUI local unreachable/timeout:", err);
    } finally {
      clearTimeout(timeoutId);
    }
  }

  // 2. Secondary Local: Direct Ollama API (fast 3s ping, then full generation timeout)
  const pingController = new AbortController();
  const pingTimeout = setTimeout(() => pingController.abort(), LOCAL_PING_TIMEOUT_MS);
  let ollamaReachable = false;

  try {
    const pingRes = await fetch(`${options.ollamaUrl}/api/tags`, {
      method: "GET",
      signal: pingController.signal,
    });
    ollamaReachable = pingRes.ok;
    if (!pingRes.ok) {
      console.error("Ollama ping non-OK status:", resStatusSafe(pingRes.status));
    }
  } catch (err) {
    console.error("Ollama ping failed (laptop likely OFF or tunnel down):", err);
  } finally {
    clearTimeout(pingTimeout);
  }

  if (ollamaReachable) {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), LOCAL_GENERATION_TIMEOUT_MS);
    try {
      const res = await fetch(`${options.ollamaUrl}/api/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify({
          model: options.ollamaModel,
          messages,
          stream: false,
          keep_alive: "30m",
          options: {
            num_ctx: LOCAL_NUM_CTX,
            temperature: 0.4,
          },
        }),
      });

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
      console.error("Ollama local generation error:", err);
    } finally {
      clearTimeout(timeoutId);
    }
  }

  return null;
}

function resStatusSafe(status: number) {
  return Number.isFinite(status) ? status : 0;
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

  for (let attempt = 1; attempt <= CLOUD_MAX_RETRIES; attempt++) {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), CLOUD_TIMEOUT_MS);
    try {
      const res = await fetch(endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": apiKey,
        },
        signal: controller.signal,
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
      } else {
        console.error("Gemini non-OK status:", res.status, await res.text());
      }

      if (res.status === 503 || res.status === 429) {
        await sleep(600 * attempt);
        continue;
      }

      break;
    } catch (err) {
      console.error("Gemini request error:", err);
      if (attempt < CLOUD_MAX_RETRIES) {
        await sleep(600 * attempt);
        continue;
      }
    } finally {
      clearTimeout(timeoutId);
    }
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
}): Promise<{ reply: string; status: number } | null> {
  const messages = [
    { role: "system", content: options.systemInstruction },
    ...options.recentHistory.map((turn) => ({
      role: turn.role === "assistant" ? "assistant" : "user",
      content: turn.content,
    })),
    { role: "user", content: options.promptText },
  ];

  const body = JSON.stringify({
    model: options.model,
    messages,
    temperature: 0.4,
    max_tokens: 1024,
  });

  let lastStatus = 0;

  for (let attempt = 1; attempt <= CLOUD_MAX_RETRIES; attempt++) {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), CLOUD_TIMEOUT_MS);
    try {
      const res = await fetch(options.url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${options.apiKey}`,
          ...(options.extraHeaders || {}),
        },
        signal: controller.signal,
        body,
      });

      lastStatus = res.status;

      if (res.ok) {
        const data = await res.json();
        const content = data?.choices?.[0]?.message?.content;
        if (typeof content === "string" && content.trim()) {
          return { reply: content.trim(), status: res.status };
        }
      } else {
        console.error(
          "Cloud provider non-OK status:",
          options.url,
          res.status,
          await res.text()
        );
      }

      // Retry automatically when provider is temporarily busy (429 / 503)
      if (res.status === 429 || res.status === 503) {
        await sleep(600 * attempt);
        continue;
      }

      break;
    } catch (err) {
      console.error("Cloud provider request error:", options.url, err);
      if (attempt < CLOUD_MAX_RETRIES) {
        await sleep(600 * attempt);
        continue;
      }
    } finally {
      clearTimeout(timeoutId);
    }
  }

  return lastStatus ? { reply: "", status: lastStatus } : null;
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

    // Cloud fallback providers (24/7 uptime when laptop is OFF)
    const groqKey = process.env.GROQ_API_KEY;
    const groqModel = process.env.GROQ_MODEL || DEFAULT_GROQ_MODEL;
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
      if (!groqKey) {
        console.error("GROQ_API_KEY is missing in environment variables.");
        return null;
      }

      const firstAttempt = await tryOpenAiCompatibleProvider({
        url: "https://api.groq.com/openai/v1/chat/completions",
        apiKey: groqKey,
        model: modelName,
        systemInstruction,
        recentHistory,
        promptText,
      });

      if (firstAttempt?.reply) {
        return { reply: firstAttempt.reply, provider: "groq", model: modelName };
      }

      // If configured model is not found (404), retry once with DEFAULT_GROQ_MODEL
      if (firstAttempt?.status === 404 && modelName !== DEFAULT_GROQ_MODEL) {
        const fallbackModelAttempt = await tryOpenAiCompatibleProvider({
          url: "https://api.groq.com/openai/v1/chat/completions",
          apiKey: groqKey,
          model: DEFAULT_GROQ_MODEL,
          systemInstruction,
          recentHistory,
          promptText,
        });
        if (fallbackModelAttempt?.reply) {
          return {
            reply: fallbackModelAttempt.reply,
            provider: "groq",
            model: DEFAULT_GROQ_MODEL,
          };
        }
      }

      return null;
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
      const attempt = await tryOpenAiCompatibleProvider({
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
      return attempt?.reply
        ? { reply: attempt.reply, provider: "openrouter", model: modelName }
        : null;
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

    // 1. LOCAL FIRST: Try HP Victus Lily AI (Open WebUI / Ollama) first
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

    // 2. CLOUD FALLBACK CHAIN (24/7 when laptop is OFF or local times out)
    const autoGroq = await runGroq(groqModel);
    if (autoGroq) return NextResponse.json(autoGroq);

    const autoGemini = await runGemini(defaultGeminiModel);
    if (autoGemini) return NextResponse.json(autoGemini);

    const autoOpenRouter = await runOpenRouter(openRouterModel);
    if (autoOpenRouter) return NextResponse.json(autoOpenRouter);

    return NextResponse.json(
      {
        error:
          "Lily AI is temporarily busy across local and backup servers. Please try again in a few seconds.",
      },
      { status: 503 }
    );
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Unexpected server error.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}