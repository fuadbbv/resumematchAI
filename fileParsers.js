const FileParsers = (() => {
  const WORD_NAMESPACE = /<w:t[^>]*>([\s\S]*?)<\/w:t>/g;

  async function parseResumeFile(file) {
    const name = file.name.toLowerCase();
    if (name.endsWith(".txt") || file.type === "text/plain") return file.text();
    if (name.endsWith(".docx")) return parseDocx(file);
    if (name.endsWith(".pdf")) return parsePdf(file);
    if (name.endsWith(".doc")) return parseDoc(file);
    throw new Error("Unsupported file type. Upload PDF, DOCX, DOC, or TXT.");
  }

  async function parseDocx(file) {
    const entries = await readZipEntries(await file.arrayBuffer());
    const documentXml = entries["word/document.xml"];
    if (!documentXml) {
      throw new Error("Could not find document text in the DOCX file.");
    }
    return xmlToText(documentXml);
  }

  async function parsePdf(file) {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const raw = new TextDecoder("latin1").decode(bytes);
    const chunks = [];
    const literalText = /\((?:\\.|[^\\)])*\)\s*T[jJ]/g;
    const arrays = /\[((?:\s*\((?:\\.|[^\\)])*\)\s*)+)\]\s*TJ/g;
    let match;

    while ((match = literalText.exec(raw))) {
      chunks.push(cleanPdfLiteral(match[0].replace(/\)\s*T[jJ]$/, "").slice(1)));
    }
    while ((match = arrays.exec(raw))) {
      const parts = match[1].match(/\((?:\\.|[^\\)])*\)/g) || [];
      chunks.push(parts.map((part) => cleanPdfLiteral(part.slice(1, -1))).join(""));
    }

    const text = normalizeText(chunks.join("\n"));
    if (text.length < 80 || looksLikeBadExtraction(text)) {
      throw new Error("PDF text extraction was not readable. Try copying the resume text into the box instead.");
    }
    return text;
  }

  async function parseDoc(file) {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const raw = new TextDecoder("latin1").decode(bytes);
    const text = normalizeText(raw.replace(/[^\x09\x0A\x0D\x20-\x7E]+/g, " "));
    if (text.length < 80 || looksLikeBadExtraction(text)) {
      throw new Error("DOC text extraction was not readable. Try saving as DOCX/PDF or paste the resume text.");
    }
    return text;
  }

  async function readZipEntries(buffer) {
    const view = new DataView(buffer);
    const bytes = new Uint8Array(buffer);
    const entries = {};
    let offset = 0;

    while (offset + 30 < bytes.length) {
      if (view.getUint32(offset, true) !== 0x04034b50) {
        offset += 1;
        continue;
      }

      const method = view.getUint16(offset + 8, true);
      const compressedSize = view.getUint32(offset + 18, true);
      const fileNameLength = view.getUint16(offset + 26, true);
      const extraLength = view.getUint16(offset + 28, true);
      const nameStart = offset + 30;
      const dataStart = nameStart + fileNameLength + extraLength;
      const name = new TextDecoder().decode(bytes.slice(nameStart, nameStart + fileNameLength));
      const compressed = bytes.slice(dataStart, dataStart + compressedSize);

      if (!compressedSize || dataStart + compressedSize > bytes.length) break;

      if (method === 0) {
        entries[name] = new TextDecoder().decode(compressed);
      } else if (method === 8) {
        entries[name] = await inflateRaw(compressed);
      }
      offset = dataStart + compressedSize;
    }
    return entries;
  }

  async function inflateRaw(bytes) {
    if (!("DecompressionStream" in self)) {
      throw new Error("This Chrome version cannot decompress DOCX files. Paste the resume text instead.");
    }
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
    const buffer = await new Response(stream).arrayBuffer();
    return new TextDecoder().decode(buffer);
  }

  function xmlToText(xml) {
    return normalizeText(
      xml
        .replace(/<w:tab\/>/g, "\t")
        .replace(/<\/w:p>/g, "\n")
        .replace(WORD_NAMESPACE, (_, text) => decodeXml(text))
        .replace(/<[^>]+>/g, "")
    );
  }

  function decodeXml(text) {
    return text
      .replace(/&amp;/g, "&")
      .replace(/&lt;/g, "<")
      .replace(/&gt;/g, ">")
      .replace(/&quot;/g, "\"")
      .replace(/&apos;/g, "'");
  }

  function cleanPdfLiteral(text) {
    return text
      .replace(/\\n/g, "\n")
      .replace(/\\r/g, "\n")
      .replace(/\\t/g, "\t")
      .replace(/\\([()\\])/g, "$1")
      .replace(/\\\d{1,3}/g, " ");
  }

  function normalizeText(text) {
    return text
      .replace(/\r/g, "\n")
      .replace(/[ \t]{2,}/g, " ")
      .replace(/\n{3,}/g, "\n\n")
      .trim();
  }

  function looksLikeBadExtraction(text) {
    const lines = String(text || "").split("\n").map((line) => line.trim()).filter(Boolean);
    const words = String(text || "").split(/\s+/).filter(Boolean);
    const veryShortWords = words.filter((word) => word.length <= 2).length;
    const brokenLines = lines.filter((line) => line.length < 4).length;
    const alnumRatio = text ? (text.match(/[a-z0-9]/gi) || []).length / text.length : 0;
    const coordinateSoup = /(?:\b\d{1,4}\s+){8,}/.test(text) || /(?:\.\d\s*){8,}/.test(text);
    const pdfInternals = /(?:\/type|\/font|\/catalog|\/encoding|\/cidfont|xref|endstream|\b\d+\s+\d+\s+obj\b|beginbfchar|begincmap|toUnicode)/i.test(text);
    return alnumRatio < 0.55 ||
      coordinateSoup ||
      pdfInternals ||
      (words.length > 80 && veryShortWords / words.length > 0.45) ||
      (lines.length > 30 && brokenLines / lines.length > 0.35);
  }

  return { parseResumeFile };
})();
