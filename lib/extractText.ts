import * as mammoth from "mammoth";
import JSZip from "jszip";

/**
 * Extract text from PDF file using PDF.js with robust worker configuration
 */
const extractTextFromPDF = async (file: File): Promise<string> => {
  try {
    const pdfjs = await import("pdfjs-dist");

    // Set worker path with better error handling and fallbacks
    if (typeof window !== "undefined") {
      const workerUrls = [
        `https://unpkg.com/pdfjs-dist@${pdfjs.version}/build/pdf.worker.min.mjs`,
        `https://unpkg.com/pdfjs-dist@${pdfjs.version}/build/pdf.worker.mjs`,
        `https://unpkg.com/pdfjs-dist@${pdfjs.version}/build/pdf.worker.min.js`,
        `https://unpkg.com/pdfjs-dist@${pdfjs.version}/build/pdf.worker.js`,
        `https://cdnjs.cloudflare.com/ajax/libs/pdf.js/${pdfjs.version}/pdf.worker.min.mjs`,
        `https://cdnjs.cloudflare.com/ajax/libs/pdf.js/${pdfjs.version}/pdf.worker.mjs`,
        `https://cdnjs.cloudflare.com/ajax/libs/pdf.js/${pdfjs.version}/pdf.worker.min.js`,
        `https://cdnjs.cloudflare.com/ajax/libs/pdf.js/${pdfjs.version}/pdf.worker.js`,
      ];

      let workerSet = false;
      for (const workerUrl of workerUrls) {
        try {
          pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
          console.log(`🔧 Attempting to use PDF.js worker from: ${workerUrl}`);
          workerSet = true;
          break;
        } catch (e) {
          console.warn(`⚠️ Failed to set worker URL: ${workerUrl}`, e);
        }
      }

      if (!workerSet) {
        console.warn("⚠️ No worker URL could be set, attempting inline worker");
        try {
          const workerCode = `importScripts('https://unpkg.com/pdfjs-dist@${pdfjs.version}/build/pdf.worker.min.js');`;
          const blob = new Blob([workerCode], { type: "application/javascript" });
          pdfjs.GlobalWorkerOptions.workerSrc = URL.createObjectURL(blob);
        } catch (e) {
          console.warn("⚠️ Inline worker creation failed", e);
        }
      }
    }

    console.log(
      `📄 Attempting to extract text from PDF: ${file.name} (${(file.size / 1024 / 1024).toFixed(2)} MB)`
    );

    const arrayBuffer = await file.arrayBuffer();

    const loadingTask = pdfjs.getDocument({
      data: arrayBuffer,
      useSystemFonts: true,
      disableFontFace: false,
      verbosity: 0,
      isEvalSupported: false,
      disableAutoFetch: false,
      disableStream: false,
      disableRange: false,
      maxImageSize: 1024 * 1024,
      cMapPacked: true,
    } as any);

    const timeoutPromise = new Promise((_, reject) => {
      setTimeout(() => reject(new Error("PDF loading timeout after 30 seconds")), 30000);
    });

    const pdf = (await Promise.race([loadingTask.promise, timeoutPromise])) as any;
    console.log(`📊 PDF loaded successfully. Pages: ${pdf.numPages}`);

    let fullText = "";
    let successfulPages = 0;
    let failedPages = 0;

    for (let i = 1; i <= pdf.numPages; i++) {
      try {
        const pageTimeoutPromise = new Promise((_, reject) => {
          setTimeout(() => reject(new Error(`Page ${i} processing timeout`)), 10000);
        });

        const pagePromise = (async () => {
          const page = await pdf.getPage(i);
          const textContent = await page.getTextContent();
          const textItems = textContent.items as any[];

          const pageText = textItems
            .filter((item) => item.str && typeof item.str === "string" && item.str.trim().length > 0)
            .map((item) => item.str.trim())
            .join(" ");

          page.cleanup();
          return pageText;
        })();

        const pageText = (await Promise.race([pagePromise, pageTimeoutPromise])) as string;

        if (pageText.trim()) {
          fullText += pageText + "\n";
          successfulPages++;
        }

        console.log(`✅ Page ${i}/${pdf.numPages} processed successfully (${pageText.length} chars)`);
      } catch (pageError) {
        console.warn(`⚠️ Error processing page ${i}:`, pageError);
        failedPages++;
      }
    }

    const extractedText = fullText.trim();

    if (!extractedText || extractedText.length < 10) {
      throw new Error(
        `No readable text found in PDF. The file might be an image-based PDF, password-protected, or corrupted. Successfully processed ${successfulPages}/${pdf.numPages} pages (${failedPages} failed).`
      );
    }

    console.log(
      `✅ Successfully extracted ${extractedText.length} characters from ${successfulPages}/${pdf.numPages} pages (${failedPages} failed)`
    );
    return extractedText;
  } catch (error) {
    console.error("❌ Error extracting text from PDF:", error);
    throw new Error("Failed to extract text from PDF. Please ensure it is not image-based pdf.");
  }
};

/**
 * Extract DOCX text including headers and footers by parsing the ZIP (word/*.xml)
 */
const extractDocxTextWithHeadersAndFooters = async (arrayBuffer: ArrayBuffer): Promise<string> => {
  const zip = await JSZip.loadAsync(arrayBuffer);

  const readZipText = async (path: string) => {
    const file = zip.file(path);
    if (!file) return "";
    return await file.async("string");
  };

  const allFiles = Object.keys(zip.files);
  const headerFiles = allFiles.filter((p) => p.startsWith("word/") && /header[0-9]*\.xml$/.test(p)).sort();
  const footerFiles = allFiles.filter((p) => p.startsWith("word/") && /footer[0-9]*\.xml$/.test(p)).sort();

  const parseWordXmlToText = (xmlStr: string): string => {
    if (!xmlStr) return "";
    const parser = new DOMParser();
    const xml = parser.parseFromString(xmlStr, "application/xml");
    const wNs = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";

    const getEls = (parent: Element | Document, localName: string): Element[] => {
      const withNs = Array.from(parent.getElementsByTagNameNS(wNs, localName));
      if (withNs.length > 0) return withNs;
      return Array.from((parent as Element | Document).getElementsByTagName("w:" + localName)) as Element[];
    };

    const paragraphs = getEls(xml, "p");
    const lines: string[] = [];

    for (const p of paragraphs) {
      let line = "";

      const pPr = getEls(p, "pPr")[0];
      const isList = pPr ? getEls(pPr, "numPr").length > 0 : false;

      const runs = getEls(p, "r");
      if (runs.length === 0) {
        const texts = getEls(p, "t");
        for (const t of texts) line += t.textContent || "";
      } else {
        for (const r of runs) {
          const brs = getEls(r, "br").length;
          const tabs = getEls(r, "tab").length;
          const texts = getEls(r, "t");
          for (const t of texts) line += t.textContent || "";
          if (tabs > 0) line += " \t";
          if (brs > 0) line += "\n";
        }
      }

      line = line.replace(/[\u0000-\u001F\u007F]/g, "").trim();
      if (line.length > 0) {
        lines.push(isList ? `• ${line}` : line);
      } else {
        lines.push("");
      }
    }

    return lines
      .join("\n")
      .replace(/\n{3,}/g, "\n\n")
      .trim();
  };

  const bodyXml = await readZipText("word/document.xml");
  const headerXmls = await Promise.all(headerFiles.map(readZipText));
  const footerXmls = await Promise.all(footerFiles.map(readZipText));

  const headerText = headerXmls.map(parseWordXmlToText).filter(Boolean).join("\n");
  const bodyText = parseWordXmlToText(bodyXml);
  const footerText = footerXmls.map(parseWordXmlToText).filter(Boolean).join("\n");

  let finalBody = bodyText;
  if (!finalBody || finalBody.length < 10) {
    try {
      const mammothBody = await mammoth.extractRawText({ arrayBuffer });
      finalBody = cleanDocxText(mammothBody.value);
    } catch {}
  }

  const parts = [headerText, finalBody, footerText]
    .map((s) => cleanDocxText(s || ""))
    .filter((s) => s && s.trim().length > 0);
  const combined = parts.join("\n\n").trim();

  if (!combined) throw new Error("Empty DOCX after ZIP parse");
  return combined;
};

/**
 * Clean and normalize raw DOCX text
 */
const cleanDocxText = (text: string): string => {
  if (!text) return "";
  return text
    .replace(/\r\n/g, "\n")
    .replace(/\u00A0/g, " ")
    .replace(/[ \t\x0B\f\r]+/g, " ")
    .replace(/\n[ \t]+/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
};

/**
 * Extract text content from different file types
 */
export const extractTextFromFile = async (file: File): Promise<string> => {
  const fileType = file.name.toLowerCase();

  if (fileType.endsWith(".pdf")) {
    return await extractTextFromPDF(file);
  } else if (fileType.endsWith(".docx")) {
    try {
      const arrayBuffer = await file.arrayBuffer();
      try {
        const withHeaders = await extractDocxTextWithHeadersAndFooters(arrayBuffer);
        console.log("✅ DOCX text extracted with headers/footers via ZIP parsing");
        if (withHeaders && withHeaders.trim().length > 0) {
          return withHeaders;
        }
      } catch (zipErr) {
        console.warn("⚠️ DOCX ZIP parsing failed, falling back to mammoth only:", zipErr);
      }
      const result = await mammoth.extractRawText({ arrayBuffer });
      return cleanDocxText(result.value);
    } catch (err) {
      throw new Error("Invalid DOCX file");
    }
  } else if (fileType.endsWith(".txt") || fileType.endsWith(".md")) {
    return await file.text();
  } else {
    throw new Error("Unsupported file type. Please use .pdf, .docx, or .txt files.");
  }
};
