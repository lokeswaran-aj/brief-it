import { GoogleGenAI } from "@google/genai";

const DEFAULT_GEMINI_TITLE_MODEL = "gemini-3.5-flash-lite";
const TITLE_TIMEOUT_MS = 4500;
const MIN_TITLE_LENGTH = 2;
const MAX_TITLE_LENGTH = 60;

const LEADING_FILLER_PATTERN =
  /^(?:please\s+)?(?:cover|track|follow|give me|summarize|brief me on|i want(?: to know)?(?: about)?|tell me about|daily|weekly|monthly|updates? on|news about|latest on)\s+/i;

const SENTENCE_BREAK_PATTERN =
  /(?:\r?\n|[!?]+(?:\s+|$)|(?<!\b(?:[A-Za-z]|Dr|Mr|Ms|Mrs|St|vs))\.(?:\s+|$))/;

export function deriveFallbackTitle(prompt: string): string {
  const firstSegment = prompt
    .trim()
    .split(SENTENCE_BREAK_PATTERN)[0]
    ?.replace(/\s+/g, " ")
    .replace(LEADING_FILLER_PATTERN, "")
    .trim();

  if (!firstSegment || firstSegment.length < MIN_TITLE_LENGTH) {
    return "Personal Briefing";
  }

  const words = firstSegment.split(/\s+/);
  let candidate = "";
  for (const word of words) {
    const next = candidate ? `${candidate} ${word}` : word;
    if (next.length > 44) {
      break;
    }
    candidate = next;
    if (candidate.split(/\s+/).length >= 5) {
      break;
    }
  }

  const finalText = (candidate || firstSegment.slice(0, 44))
    .replace(/[,:;\-]+$/, "")
    .trim();

  if (finalText.length < MIN_TITLE_LENGTH) {
    return "Personal Briefing";
  }

  return finalText.charAt(0).toUpperCase() + finalText.slice(1);
}

function sanitizeGeneratedTitle(raw: string | undefined): string | null {
  if (!raw) {
    return null;
  }

  const firstLine = raw
    .split(/\r?\n/)
    .map((line) => line.trim())
    .find(Boolean);

  if (!firstLine) {
    return null;
  }

  const stripped = firstLine
    .replace(/^["'`*#:\-\s]+/, "")
    .replace(/["'`*.\s]+$/, "")
    .replace(/\s+/g, " ")
    .trim();

  if (stripped.length < 2) {
    return null;
  }

  if (stripped.length <= MAX_TITLE_LENGTH) {
    return stripped;
  }

  return stripped.slice(0, MAX_TITLE_LENGTH).trim();
}

export async function generateBriefingTitle(prompt: string): Promise<string> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    return deriveFallbackTitle(prompt);
  }

  const model =
    process.env.GEMINI_TITLE_MODEL?.trim() || DEFAULT_GEMINI_TITLE_MODEL;
  const ai = new GoogleGenAI({ apiKey });

  let timeoutHandle: ReturnType<typeof setTimeout> | undefined;
  try {
    const response = await Promise.race([
      ai.models.generateContent({
        model,
        contents: [
          "Write a concise, editorial 2 to 5 word title for a recurring audio news briefing based on the topic below.",
          "Rules:",
          "- Return ONLY the title text in Title Case.",
          "- No quotes, no markdown, no bullet points, no trailing punctuation.",
          '- Examples: "AI & Models", "Startup Funding", "Product Hunt Launches", "European Climate Tech".',
          "",
          `Topic: ${prompt.trim()}`,
        ].join("\n"),
        config: {
          temperature: 0.2,
          maxOutputTokens: 24,
        },
      }),
      new Promise<never>((_, reject) => {
        timeoutHandle = setTimeout(() => {
          reject(new Error("Gemini title generation timed out"));
        }, TITLE_TIMEOUT_MS);
      }),
    ]);

    const cleaned = sanitizeGeneratedTitle(response.text);
    return cleaned ?? deriveFallbackTitle(prompt);
  } catch (error) {
    console.warn("Falling back to deterministic briefing title:", error);
    return deriveFallbackTitle(prompt);
  } finally {
    if (timeoutHandle) {
      clearTimeout(timeoutHandle);
    }
  }
}
