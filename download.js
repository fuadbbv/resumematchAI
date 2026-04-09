const Downloads = (() => {
  function downloadTextAsDocx(text, filename = "tailored-resume.docx") {
    const files = buildDocxFiles(text);
    const zip = ZipStore.create(files);
    downloadBlob(zip, filename);
  }

  function downloadTextAsPdf(text, filename = "tailored-resume.pdf") {
    const pdf = buildSimplePdf(text);
    downloadBlob(new Blob([pdf], { type: "application/pdf" }), filename);
  }

  function downloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function buildDocxFiles(text) {
    const paragraphs = text.split(/\n/).map((line, index) => lineToDocxParagraph(line, index)).join("");
    return {
      "[Content_Types].xml": `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>`,
      "_rels/.rels": `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`,
      "word/document.xml": `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${paragraphs}<w:sectPr><w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="720" w:right="720" w:bottom="720" w:left="720"/></w:sectPr></w:body></w:document>`
    };
  }

  function buildSimplePdf(text) {
    const pages = paginatePdfLines(buildPdfLines(text));
    const pageObjectIds = pages.map((_, index) => 3 + index * 2);
    const fontObjectId = 3 + pages.length * 2;
    const boldFontObjectId = fontObjectId + 1;
    const objects = [
      `1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n`,
      `2 0 obj\n<< /Type /Pages /Kids [${pageObjectIds.map((id) => `${id} 0 R`).join(" ")}] /Count ${pages.length} >>\nendobj\n`
    ];

    pages.forEach((pageLines, index) => {
      const pageObjectId = pageObjectIds[index];
      const contentObjectId = pageObjectId + 1;
      const stream = buildPdfPageStream(pageLines);
      objects.push(`${pageObjectId} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 ${fontObjectId} 0 R /F2 ${boldFontObjectId} 0 R >> >> /Contents ${contentObjectId} 0 R >>\nendobj\n`);
      objects.push(`${contentObjectId} 0 obj\n<< /Length ${stream.length} >>\nstream\n${stream}\nendstream\nendobj\n`);
    });

    objects.push(`${fontObjectId} 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n`);
    objects.push(`${boldFontObjectId} 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>\nendobj\n`);

    let pdf = "%PDF-1.4\n";
    const offsets = [0];
    objects.forEach((obj) => {
      offsets.push(pdf.length);
      pdf += obj;
    });
    const xrefStart = pdf.length;
    pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
    offsets.slice(1).forEach((offset) => {
      pdf += String(offset).padStart(10, "0") + " 00000 n \n";
    });
    pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF`;
    return pdf;
  }

  function paginatePdfLines(lines) {
    const pages = [];
    let page = [];
    let y = 760;
    lines.forEach((line) => {
      const height = line.style === "name" ? 24 : line.style === "blank" ? 10 : 15;
      if (page.length && y - height < 48) {
        pages.push(page);
        page = [];
        y = 760;
      }
      page.push(line);
      y -= height;
    });
    if (page.length) pages.push(page);
    return pages.length ? pages : [[{ text: "", style: "blank" }]];
  }

  function buildPdfPageStream(lines) {
    const escapedLines = lines.map((line) => {
      const font = line.style === "name" ? "/F2 18 Tf" : line.style === "heading" || line.style === "role" ? "/F2 12 Tf" : "/F1 10.5 Tf";
      const leading = line.style === "blank" ? "10" : line.style === "name" ? "22" : "14";
      return `${font}\n${leading} TL\n(${escapePdf(line.text)}) Tj T*`;
    }).join("\n");
    return `BT\n50 760 Td\n${escapedLines}\nET`;
  }

  function wrapPdfText(text, width) {
    const lines = [];
    text.split("\n").forEach((rawLine) => {
      const words = rawLine.trim().split(/\s+/).filter(Boolean);
      if (!words.length) {
        lines.push("");
        return;
      }
      let current = "";
      words.forEach((word) => {
        const next = current ? `${current} ${word}` : word;
        if (next.length > width) {
          lines.push(current);
          current = word;
        } else {
          current = next;
        }
      });
      if (current) lines.push(current);
    });
    return lines;
  }

  function lineToDocxParagraph(line, index) {
    const trimmed = line.trim();
    if (!trimmed) return `<w:p><w:pPr><w:spacing w:after="120"/></w:pPr></w:p>`;
    const style = classifyResumeLine(trimmed, index);
    const safe = escapeXml(trimmed.replace(/^-\s*/, ""));
    const bullet = /^-\s+/.test(trimmed);
    const formats = {
      name: {
        pPr: `<w:pPr><w:spacing w:after="160"/></w:pPr>`,
        rPr: `<w:rPr><w:b/><w:sz w:val="36"/><w:rFonts w:ascii="Arial" w:hAnsi="Arial"/></w:rPr>`
      },
      heading: {
        pPr: `<w:pPr><w:spacing w:before="180" w:after="80"/><w:pBdr><w:bottom w:val="single" w:sz="6" w:space="1" w:color="999999"/></w:pBdr></w:pPr>`,
        rPr: `<w:rPr><w:b/><w:sz w:val="24"/><w:rFonts w:ascii="Arial" w:hAnsi="Arial"/></w:rPr>`
      },
      role: {
        pPr: `<w:pPr><w:spacing w:before="120" w:after="40"/></w:pPr>`,
        rPr: `<w:rPr><w:b/><w:sz w:val="22"/><w:rFonts w:ascii="Arial" w:hAnsi="Arial"/></w:rPr>`
      },
      body: {
        pPr: `<w:pPr><w:spacing w:after="80"/></w:pPr>`,
        rPr: `<w:rPr><w:sz w:val="21"/><w:rFonts w:ascii="Arial" w:hAnsi="Arial"/></w:rPr>`
      }
    }[style];
    const bulletPrefix = bullet ? `<w:r>${formats.rPr}<w:t xml:space="preserve">- </w:t></w:r>` : "";
    return `<w:p>${formats.pPr}${bulletPrefix}<w:r>${formats.rPr}<w:t xml:space="preserve">${safe}</w:t></w:r></w:p>`;
  }

  function buildPdfLines(text) {
    const output = [];
    text.split("\n").forEach((line, index) => {
      const trimmed = line.trim();
      if (!trimmed) {
        output.push({ text: "", style: "blank" });
        return;
      }
      const style = classifyResumeLine(trimmed, index);
      const width = style === "name" ? 58 : style === "heading" ? 70 : 88;
      wrapPdfText(trimmed, width).forEach((wrapped) => output.push({ text: wrapped, style }));
    });
    return output;
  }

  function classifyResumeLine(line, index) {
    const normalized = line.replace(/:$/, "").toLowerCase();
    if (index === 0) return "name";
    if (["summary", "professional summary", "experience", "education", "certifications", "skills"].includes(normalized)) return "heading";
    if (!line.startsWith("-") && line.length < 80 && /manager|director|engineer|analyst|specialist|consultant|coordinator|lead|owner|developer/i.test(line)) return "role";
    return "body";
  }

  function escapePdf(text) {
    return text.replace(/[\\()]/g, "\\$&").replace(/[^\x09\x0A\x0D\x20-\x7E]/g, "");
  }

  function escapeXml(text) {
    return String(text).replace(/[&<>"']/g, (char) => ({
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      "\"": "&quot;",
      "'": "&apos;"
    }[char]));
  }

  const ZipStore = {
    create(files) {
      const encoder = new TextEncoder();
      const chunks = [];
      const centralDirectory = [];
      let offset = 0;

      Object.entries(files).forEach(([name, content]) => {
        const nameBytes = encoder.encode(name);
        const data = encoder.encode(content);
        const crc = crc32(data);
        const local = buildHeader(0x04034b50, [
          [20, 2], [0, 2], [0, 2], [0, 2], [0, 2], [crc, 4],
          [data.length, 4], [data.length, 4], [nameBytes.length, 2], [0, 2]
        ]);
        chunks.push(local, nameBytes, data);
        centralDirectory.push({ nameBytes, crc, size: data.length, offset });
        offset += local.length + nameBytes.length + data.length;
      });

      const centralStart = offset;
      centralDirectory.forEach((entry) => {
        const header = buildHeader(0x02014b50, [
          [20, 2], [20, 2], [0, 2], [0, 2], [0, 2], [0, 2], [entry.crc, 4],
          [entry.size, 4], [entry.size, 4], [entry.nameBytes.length, 2], [0, 2],
          [0, 2], [0, 2], [0, 2], [0, 4], [entry.offset, 4]
        ]);
        chunks.push(header, entry.nameBytes);
        offset += header.length + entry.nameBytes.length;
      });

      const centralSize = offset - centralStart;
      chunks.push(buildHeader(0x06054b50, [
        [0, 2], [0, 2], [centralDirectory.length, 2], [centralDirectory.length, 2],
        [centralSize, 4], [centralStart, 4], [0, 2]
      ]));

      return new Blob(chunks, { type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" });
    }
  };

  function buildHeader(signature, fields) {
    const size = 4 + fields.reduce((sum, field) => sum + field[1], 0);
    const view = new DataView(new ArrayBuffer(size));
    view.setUint32(0, signature, true);
    let offset = 4;
    fields.forEach(([value, bytes]) => {
      if (bytes === 2) view.setUint16(offset, value, true);
      if (bytes === 4) view.setUint32(offset, value >>> 0, true);
      offset += bytes;
    });
    return new Uint8Array(view.buffer);
  }

  function crc32(data) {
    let crc = -1;
    for (let i = 0; i < data.length; i += 1) {
      crc = (crc >>> 8) ^ CRC_TABLE[(crc ^ data[i]) & 0xff];
    }
    return (crc ^ -1) >>> 0;
  }

  const CRC_TABLE = (() => {
    const table = new Uint32Array(256);
    for (let n = 0; n < 256; n += 1) {
      let c = n;
      for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      table[n] = c >>> 0;
    }
    return table;
  })();

  return { downloadTextAsDocx, downloadTextAsPdf };
})();
