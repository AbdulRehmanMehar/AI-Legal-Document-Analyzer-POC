"use client";

import { useCallback, useMemo, useState } from "react";
import { extractTextFromFile } from "@/lib/extractText";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import rehypeHighlight from "rehype-highlight";

type Action = "summarize" | "clauses" | "qa" | "draft";

export default function Home() {
  const [file, setFile] = useState<File | null>(null);
  const [extracting, setExtracting] = useState(false);
  const [text, setText] = useState("");
  const [action, setAction] = useState<Action>("summarize");
  const [question, setQuestion] = useState("");
  const [instructions, setInstructions] = useState("");
  const [loading, setLoading] = useState(false);
  const [output, setOutput] = useState<string>("");
  const [error, setError] = useState<string>("");

  const onDrop = useCallback(async (f: File) => {
    setFile(f);
    setOutput("");
    setError("");
    
    // Auto-extract when file is selected
    try {
      setExtracting(true);
      const extractedText = await extractTextFromFile(f);
      setText(extractedText || "");
    } catch (e: any) {
      setError(e?.message || String(e));
    } finally {
      setExtracting(false);
    }
  }, []);

  const canAnalyze = useMemo(() => {
    if (!text.trim()) return false;
    if (action === "qa" && !question.trim()) return false;
    return true;
  }, [text, action, question]);

  async function handleAnalyze() {
    if (!canAnalyze) return;
    try {
      setLoading(true);
      setError("");
      setOutput("");
      const res = await fetch("/api/analyze", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, text, question, instructions }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || "Analysis failed");
      setOutput(data.content || "");
    } catch (e: any) {
      setError(e?.message || String(e));
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen w-full bg-white text-neutral-900">
      <div className="mx-auto max-w-5xl px-6 py-10">
        <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight">Paralegal Assistant POC</h1>
        <p className="mt-1 text-sm text-neutral-600">Upload a legal document, then summarize, extract key clauses, ask questions, or draft clauses.</p>

        {/* Uploader */}
        <div className="mt-6 grid gap-4 sm:grid-cols-[1fr_auto]">
          <div className="rounded-lg border border-neutral-200 p-4">
            <div
              className="flex flex-col items-center justify-center gap-3 rounded-md border border-dashed border-neutral-300 p-6 text-center"
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                const f = e.dataTransfer.files?.[0];
                if (f) onDrop(f);
              }}
            >
              <div className="text-sm font-medium">Drag & drop a file here</div>
              <div className="text-xs text-neutral-500">PDF, DOCX, or TXT</div>
              
              <label className="mt-2 inline-flex items-center justify-center rounded-md bg-neutral-900 px-4 py-2 text-sm font-medium text-white hover:bg-neutral-800 cursor-pointer disabled:opacity-50">
                <input
                  type="file"
                  accept=".pdf,.docx,.txt,.md"
                  className="hidden"
                  disabled={extracting}
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) onDrop(f);
                  }}
                />
                {extracting ? "Extracting..." : "Choose file"}
              </label>
              
              {file && (
                <div className="mt-2 text-xs text-neutral-700">
                  Selected: <span className="font-medium">{file.name}</span> ({Math.round(file.size / 1024)} KB)
                </div>
              )}
              {error && <div className="mt-2 text-sm text-red-600">{error}</div>}
            </div>
            <div className="!hidden mt-4">
              <label className="text-sm font-medium">Document text</label>
              <textarea
                className="mt-2 h-56 w-full resize-y rounded-md border border-neutral-300 p-3 text-sm focus:outline-none focus:ring-2 focus:ring-neutral-600"
                placeholder="Or paste document text here…"
                value={text}
                onChange={(e) => setText(e.target.value)}
              />
            </div>
          </div>

          <div className="flex flex-col gap-3">
            <fieldset className="rounded-lg border border-neutral-200 p-3">
              <legend className="px-1 text-sm font-medium">Task</legend>
              <div className="grid gap-2">
                <label className="flex items-center gap-2 text-sm">
                  <input type="radio" name="action" value="summarize" checked={action === "summarize"} onChange={() => setAction("summarize")} />
                  Summarize
                </label>
                <label className="flex items-center gap-2 text-sm">
                  <input type="radio" name="action" value="clauses" checked={action === "clauses"} onChange={() => setAction("clauses")} />
                  Key clauses
                </label>
                <label className=" !hidden items-center gap-2 text-sm">
                  <input type="radio" name="action" value="qa" checked={action === "qa"} onChange={() => setAction("qa")} />
                  Q&A
                </label>
                <label className="!hidden items-center gap-2 text-sm">
                  <input type="radio" name="action" value="draft" checked={action === "draft"} onChange={() => setAction("draft")} />
                  Draft clause/section
                </label>
              </div>
            </fieldset>

            {action === "qa" && (
              <div>
                <label className="text-sm font-medium">Question</label>
                <input
                  className="mt-2 w-full rounded-md border border-neutral-300 p-2 text-sm focus:outline-none focus:ring-2 focus:ring-neutral-600"
                  placeholder="e.g., What is the termination notice period?"
                  value={question}
                  onChange={(e) => setQuestion(e.target.value)}
                />
              </div>
            )}

            {action === "draft" && (
              <div>
                <label className="text-sm font-medium">Draft instructions</label>
                <textarea
                  className="mt-2 h-28 w-full rounded-md border border-neutral-300 p-2 text-sm focus:outline-none focus:ring-2 focus:ring-neutral-600"
                  placeholder="e.g., Draft a limitation of liability clause capped at 12 months of fees with carve-outs for gross negligence and IP infringement."
                  value={instructions}
                  onChange={(e) => setInstructions(e.target.value)}
                />
              </div>
            )}

            <button
              className="mt-auto inline-flex items-center justify-center rounded-md bg-neutral-900 px-4 py-2 text-sm font-medium text-white hover:bg-neutral-800 disabled:opacity-50"
              onClick={handleAnalyze}
              disabled={!canAnalyze || loading}
            >
              {loading ? "Analyzing…" : "Run"}
            </button>
          </div>
        </div>

        {/* Output */}
        <div className="mt-6">
          <label className="text-sm font-medium">AI output</label>
          <div className="mt-2 min-h-40 rounded-md border border-neutral-200 p-4 text-sm">
            {output ? (
              <div className="markdown-output">
                <ReactMarkdown remarkPlugins={[remarkGfm]} rehypePlugins={[rehypeHighlight]}>
                  {output}
                </ReactMarkdown>
              </div>
            ) : (
              <span className="text-neutral-500">No output yet</span>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
