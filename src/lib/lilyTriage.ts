export interface EstudioNoteTriageInput {
  subject: string;
  rawNotes: string;
  courseTitle?: string;
  webhookUrl?: string;
  timeoutMs?: number;
}

export interface EstudioNoteTriageResult {
  ok: boolean;
  status?: number;
  data?: unknown;
  error?: string;
}

const DEFAULT_TRIAGE_WEBHOOK_URL =
  process.env.NEXT_PUBLIC_LILY_TRIAGE_WEBHOOK_URL ||
  "http://127.0.0.1:5678/webhook/estudio-triage";

/**
 * Sends study notes to the local n8n "Lily AI - Estudio Note Triage" webhook.
 * Keep this optional/dormant until a note-triage action needs to trigger n8n.
 */
export async function triggerEstudioNoteTriage(
  input: EstudioNoteTriageInput
): Promise<EstudioNoteTriageResult> {
  const subject = input.subject.trim();
  const rawNotes = input.rawNotes.trim();

  if (!subject && !rawNotes) {
    return {
      ok: false,
      error: "Provide a subject or raw_notes before triggering note triage.",
    };
  }

  const endpoint = (input.webhookUrl || DEFAULT_TRIAGE_WEBHOOK_URL).trim();
  const timeoutMs = input.timeoutMs ?? 20_000;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      signal: controller.signal,
      body: JSON.stringify({
        subject: subject || "General Study Notes",
        raw_notes: rawNotes,
        ...(input.courseTitle ? { course_title: input.courseTitle.trim() } : {}),
      }),
    });

    const contentType = response.headers.get("content-type") || "";
    const parsedBody = contentType.includes("application/json")
      ? await response.json().catch(() => null)
      : await response.text().catch(() => "");

    if (!response.ok) {
      return {
        ok: false,
        status: response.status,
        data: parsedBody,
        error: `n8n webhook responded with status ${response.status}. Ensure the workflow is published and lily-n8n is running.`,
      };
    }

    return {
      ok: true,
      status: response.status,
      data: parsedBody,
    };
  } catch (err: unknown) {
    if (err instanceof Error && err.name === "AbortError") {
      return {
        ok: false,
        error: `Request to n8n webhook timed out after ${timeoutMs}ms.`,
      };
    }
    return {
      ok: false,
      error:
        err instanceof Error
          ? err.message
          : "Unable to reach local n8n webhook at http://127.0.0.1:5678.",
    };
  } finally {
    clearTimeout(timer);
  }
}