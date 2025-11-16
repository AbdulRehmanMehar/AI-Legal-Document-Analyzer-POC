import OpenAI from "openai";

export const runtime = "nodejs";

type Action = "summarize" | "clauses" | "qa" | "draft";

interface AnalyzeBody {
  action: Action;
  text: string;
  question?: string;
  instructions?: string; // for draft
}

const MAX_CHARS = 90_000; // basic cap to stay within model context

export async function POST(req: Request) {
  try {
    if (!process.env.OPENAI_API_KEY) {
      return json({ error: "OPENAI_API_KEY not set" }, 500);
    }

    const body = (await req.json()) as AnalyzeBody;
    const { action, text, question, instructions } = body || {};

    if (!action) return json({ error: "Missing 'action'" }, 400);
    if (!text) return json({ error: "Missing 'text'" }, 400);

    const trimmedText = truncate(normalizeWhitespace(text), MAX_CHARS);

    const client = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
    const model = process.env.OPENAI_MODEL || "gpt-4o-mini";

    const { systemPrompt, userPrompt } = buildPrompts({ action, text: trimmedText, question, instructions });

    const completion = await client.chat.completions.create({
      model,
      temperature: action === "draft" ? 0.7 : 0.3,
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content: userPrompt },
      ],
    });

    const content = completion.choices?.[0]?.message?.content ?? "";
    return json({ content, model });
  } catch (err: any) {
    return json({ error: "Analyze failed", details: err?.message || String(err) }, 500);
  }
}

function buildPrompts({
  action,
  text,
  question,
  instructions,
}: { action: Action; text: string; question?: string; instructions?: string }) {
  const baseSystem =
    "You are an expert paralegal and contract analyst AI. Be precise, conservative, and cite clauses by quoting exact text with section numbers when available. Use bullet points and headings. If uncertain, state assumptions.";

  switch (action) {
    case "summarize": {
      const systemPrompt = `${baseSystem}`;
      const userPrompt = `Summarize the following legal document succinctly for a busy attorney.\nInclude:\n- Parties and dates\n- Purpose and scope\n- Key obligations and deliverables\n- Payment/term/termination\n- Liability/indemnity/warranty\n- Confidentiality/IP\n- Risks and red flags\n\nDocument:\n"""\n${text}\n"""`;
      return { systemPrompt, userPrompt };
    }
    case "clauses": {
      const systemPrompt = `${baseSystem}`;
      const userPrompt = `Identify key clauses and provide a checklist with short explanations and direct quotes for each. Include:\n- Parties/Definitions\n- Payment/Fees\n- Term/Termination\n- Confidentiality\n- IP Ownership/Licensing\n- Warranties/Disclaimers\n- Indemnification\n- Limitation of Liability\n- Assignment/Subcontracting\n- Governing Law/Dispute Resolution\n- Compliance (privacy, export, anti-bribery)\n- Change control/Notices\n- Non-compete/Non-solicit\n\nFor each item: Status (Present/Missing/Ambiguous), Summary, and Exact Quote.\n\nDocument:\n"""\n${text}\n"""`;
      return { systemPrompt, userPrompt };
    }
    case "qa": {
      const systemPrompt = `${baseSystem}`;
      const q = question?.trim();
      const userPrompt = `Answer the question based only on the document. If the answer isn't present, say so and suggest what to ask for.\n\nQuestion: ${q}\n\nDocument:\n"""\n${text}\n"""`;
      return { systemPrompt, userPrompt };
    }
    case "draft": {
      const systemPrompt = `${baseSystem}`;
      const inst = (instructions || "Draft a concise, plain-English contract section.").trim();
      const userPrompt = `Using the document as context and style reference if helpful, ${inst}\nProvide:\n1) A proposed clause/section in clear legal language\n2) Rationale with risks and alternatives\n\nContext document (optional):\n"""\n${text}\n"""`;
      return { systemPrompt, userPrompt };
    }
  }
}

function truncate(s: string, max: number) {
  if (s.length <= max) return s;
  return s.slice(0, max) + "\n\n[Truncated for length]";
}

function normalizeWhitespace(input: string): string {
  return input
    .replace(/[\r\t]+/g, " ")
    .replace(/\u00a0/g, " ")
    .replace(/[ \f\v]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function json(data: any, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}
