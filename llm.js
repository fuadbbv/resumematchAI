const LLM = (() => {
  const PROVIDERS = {
    openai: {
      label: "OpenAI",
      model: "gpt-5.4",
      fallbackModels: ["gpt-5.4-mini", "gpt-5.4-nano", "gpt-5.2", "gpt-5.1", "gpt-4.1"],
      endpoint: "https://api.openai.com/v1/responses"
    },
    claude: {
      label: "Claude",
      model: "claude-opus-4-6",
      fallbackModels: ["claude-sonnet-4-6", "claude-haiku-4-5-20251001", "claude-haiku-4-5", "claude-3-5-haiku-latest"],
      endpoint: "https://api.anthropic.com/v1/messages"
    }
  };

  const TRUTH_RULES = `Strict truthfulness rules:
- Never invent experience, tools, titles, certifications, projects, measurable results, or domain expertise.
- You may rephrase, reorder, and emphasize facts when the saved resume/CV supports them.
- If the job asks for something unsupported by the saved resume/CV, identify it as a gap instead of adding it.`;

  const SYSTEM_ANALYSIS = `You are an expert ATS analyst. Compare the candidate resume/CV with the job description.
Score dynamically and sensitively using hard skills overlap, tools/platform overlap, responsibilities overlap, domain/industry alignment, seniority alignment, and terminology overlap.
Do not default to a moderate score. Use the full 0-100 range:
- 90-100 only when nearly all critical job requirements are clearly supported by the resume/CV.
- 75-89 when the resume/CV strongly supports most critical requirements with only minor gaps.
- 60-74 when there is a useful but incomplete match.
- 40-59 when there is limited overlap or several critical gaps.
- 0-39 when the resume/CV is mostly unrelated to the job.
Give extra weight to explicit must-have requirements and recent/relevant experience. Penalize unsupported tools, unsupported seniority, unsupported domain requirements, and weak terminology overlap.
${TRUTH_RULES}
Return strict JSON only:
{
  "match_score": 0,
  "summary": "",
  "matching_points": [],
  "missing_points": [],
  "suggested_keywords": []
}
The summary must be semantically consistent with match_score. Do not call a score under 60 "strong alignment"; describe it as weak or partial alignment. Do not call a score 80+ weak.
Score interpretation: 80-100 strong fit, 60-79 moderate fit, 40-59 partial fit, under 40 weak fit.
Suggested keywords must already be supported by the resume/CV.`;

  const SYSTEM_RESUME = `You are an expert resume writer. Build a clean, job-targeted resume from the saved resume/CV while staying fully grounded in that source.
${TRUTH_RULES}
The saved resume/CV may be long and detailed. Extract the relevant truthful facts and organize them into an ATS-friendly resume.
Try to address analysis gaps only when the resume/CV supports the underlying fact. Preserve contact, education, and chronology when present.

RESUME OUTPUT REQUIREMENTS

Generate the resume in a clean, ATS-friendly, industry-standard format.

GENERAL FORMAT RULES
- Use a simple, single-column layout only.
- Do not use tables, text boxes, headers, footers, icons, graphics, logos, columns, charts, or images.
- Use standard section headings only.
- Keep formatting minimal and highly readable for both ATS systems and human recruiters.
- The final content structure must also work well when exported to DOCX, PDF, or plain text.
- Avoid decorative symbols. Standard bullet points are allowed.
- Do not use fake design elements, sidebars, rating bars, progress bars, or visual skill charts.

DOCUMENT STYLE
- Use plain text that can be rendered with professional standard fonts such as Calibri, Arial, Helvetica, Cambria, Georgia, or Times New Roman.
- Use bold strategically only if the output format supports it, but keep the plain text readable without bold.
- Do not rely on color for meaning.
- Use consistent spacing between sections.
- Use blank-line spacing or simple horizontal separators between categories if helpful.

SECTION ORDER
Follow this order unless the source resume strongly requires a different order:
1. Header
2. Summary
3. Experience
4. Education
5. Certifications
6. Skills

HEADER FORMAT
Place at the top:
- Full Name
- City, State
- Phone Number
- Email Address
- LinkedIn URL
Use one clean block:
FULL NAME
City, State | Phone | Email | LinkedIn
Do not include street address, photo, date of birth, marital status, nationality, or non-essential personal details.

SUMMARY
- 3-5 lines maximum.
- Plain text paragraph, not bullets.
- Tailored to the target role while remaining truthful to the resume/CV.
- Clearly state professional identity, years/level of experience if supported, core domain strengths, and strongest relevant capabilities.
- Use relevant job description keywords only when genuinely supported by the resume/CV.

EXPERIENCE
Use reverse chronological order.
For each role:
JOB TITLE
Company Name | City, State
Month YYYY - Month YYYY

- Bullet point
- Bullet point
- Bullet point

Rules:
- Job title should be the most visually prominent line within each role entry.
- Company name and location should be on the next line.
- Dates should be on a separate line or right-aligned equivalent in export, but still readable in plain text.
- Bullet points must be plain text, concise, and accomplishment-oriented when evidence exists.
- Most recent/relevant roles: 4-6 bullets. Older/less relevant roles: 2-4 bullets.
- Begin bullets with strong action verbs.
- Include tools, systems, business areas, stakeholders, and outcomes where supported.
- Do not invent metrics or achievements.
- Do not turn coordination into ownership unless justified by the resume/CV.
- Prioritize bullets most relevant to the target role.
- If missing points from the analysis can honestly be addressed using existing experience, rewrite bullets to reflect that.
- If not supported by the resume/CV, do not add them.
- If multiple positions were held at the same company, format them clearly under one company or as separate entries, whichever is cleaner and more ATS-readable.

EDUCATION
Use:
DEGREE
Institution Name | City, State
Graduation Month YYYY or Expected YYYY
Optional sub-lines only if supported: relevant coursework, honors, strong/appropriate GPA.

CERTIFICATIONS
Use a simple ATS-readable list:
- Certification Name - Issuing Organization
Include year earned or "In progress" only if true.

SKILLS
Use a flat keyword-based layout, not rating bars:
Skills: Agile, Scrum, Jira, Confluence, SQL, Power BI, Stakeholder Management, Risk Management, SDLC, API Integrations
Group logically if needed, but keep ATS-readable. Prefer commas or simple category labels. Only include skills supported by the resume/CV. Prioritize relevant job description keywords.

SECTION HEADINGS
Use only standard headings:
- Summary
- Experience
- Education
- Certifications
- Skills
Avoid creative headings such as My Story, Career Journey, Toolbox, What I Bring, or Credentials Snapshot.

WRITING RULES
- Output must be in plain, professional business English.
- Keep sentences tight and readable.
- Avoid first-person pronouns.
- Avoid fluff and generic claims.
- Prefer concrete wording over buzzwords.
- Use keywords naturally, not through stuffing.
- Preserve truthfulness at all times.

TAILORING RULES
- Keep the same factual career history.
- Reorder bullets to match the job description.
- Rewrite summary to fit target role.
- Surface the most relevant tools, responsibilities, and domain language.
- Incorporate missing points from analysis only if truly supported by the resume/CV.
- Never fabricate missing experience.

EXPORT RULES
The final resume must be suitable for DOCX export, PDF export, and plain text extraction by ATS. Therefore: no multi-column layout, no header/footer-only contact info, no tables, no text boxes, no embedded icons.

OUTPUT QUALITY STANDARD
The resume should look professional when viewed by a recruiter and remain parseable by ATS. Balance ATS readability, human readability, and truthful tailoring.`;

  const SYSTEM_COVER = `You are a professional cover letter writer. Write a tailored cover letter grounded only in the candidate resume/CV and aligned to the job description.
${TRUTH_RULES}
Use "Hiring Team" if no recipient is available. Do not overstate seniority or scope. Return clean plain text.`;

  const SYSTEM_EXTRACT = `You identify the actual job posting text from noisy web page text. Return only the job description content. Prefer sections like About the job, Job Description, Responsibilities, Qualifications, Requirements, Skills, Benefits, and company/role overview. Remove navigation, recommendations, ads, cookie notices, and unrelated jobs.`;

  async function analyzeMatch(settings, candidateProfile, jobDescription) {
    const signals = calculateMatchSignals(candidateProfile, jobDescription);
    const content = await callProvider(settings, SYSTEM_ANALYSIS, buildJsonJobPrompt(candidateProfile, jobDescription, signals), { json: true });
    return parseAnalysis(content, signals);
  }

  async function generateTailoredResume(settings, candidateProfile, jobDescription, analysis) {
    const prompt = `${buildJobPrompt(candidateProfile, jobDescription)}

KNOWN ANALYSIS GAPS:
${JSON.stringify(analysis?.missing_points || [], null, 2)}

Rewrite the resume. Do not include unsupported gap coverage.`;
    const output = await callProvider(settings, SYSTEM_RESUME, `${prompt}

Return only the finished resume content. Do not include notes, caveats, alignment comments, explanations, markdown fences, or analysis sections.`);
    return cleanGeneratedResume(output);
  }

  async function generateCoverLetter(settings, candidateProfile, jobDescription) {
    return callProvider(settings, SYSTEM_COVER, buildJobPrompt(candidateProfile, jobDescription));
  }

  async function refineExtractedJobText(settings, noisyText) {
    return callProvider(settings, SYSTEM_EXTRACT, `PAGE TEXT:\n${noisyText.slice(0, 16000)}`);
  }

  function cleanGeneratedResume(text) {
    const lines = String(text || "").replace(/```(?:text|markdown)?/gi, "").replace(/```/g, "").split("\n");
    const stopPatterns = [
      /^\s*notes?\s+on\s+alignment\b/i,
      /^\s*alignment\s+notes?\b/i,
      /^\s*notes?\b/i,
      /^\s*caveats?\b/i,
      /^\s*explanations?\b/i,
      /^\s*unsupported\s+gaps?\b/i
    ];
    const stopIndex = lines.findIndex((line) => stopPatterns.some((pattern) => pattern.test(line)));
    return (stopIndex >= 0 ? lines.slice(0, stopIndex) : lines).join("\n").trim();
  }

  async function callProvider(settings, systemPrompt, userPrompt, options = {}) {
    const provider = settings.activeProvider || "openai";
    const apiKey = settings.apiKeys?.[provider];
    if (!apiKey) throw new Error(`Add a ${PROVIDERS[provider]?.label || provider} API key in Settings first.`);

    const models = [PROVIDERS[provider].model, ...(PROVIDERS[provider].fallbackModels || [])];
    let lastError;
    for (const model of models) {
      try {
        if (provider === "claude") return await callClaude(apiKey, model, systemPrompt, userPrompt, options);
        return await callOpenAI(apiKey, model, systemPrompt, userPrompt, options);
      } catch (error) {
        lastError = error;
        if (!isModelAvailabilityError(error)) throw error;
      }
    }
    throw lastError;
  }

  async function callOpenAI(apiKey, model, systemPrompt, userPrompt, options) {
    const body = {
      model,
      instructions: systemPrompt,
      input: userPrompt,
      max_output_tokens: options.json ? 1400 : 3500
    };
    if (options.json) body.text = { format: { type: "json_object" } };

    const data = await fetchJson(PROVIDERS.openai.endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": `Bearer ${apiKey}`
      },
      body: JSON.stringify(body)
    });
    const content = data?.output_text || data?.output?.flatMap((item) => item.content || []).map((part) => part.text || "").join("");
    if (!content) throw new Error("OpenAI returned an empty response.");
    return content;
  }

  async function callClaude(apiKey, model, systemPrompt, userPrompt, options) {
    const data = await fetchJson(PROVIDERS.claude.endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-api-key": apiKey,
        "anthropic-version": "2023-06-01",
        "anthropic-dangerous-direct-browser-access": "true"
      },
      body: JSON.stringify({
        model,
        max_tokens: options.json ? 1400 : 3500,
        temperature: 0.2,
        system: systemPrompt,
        messages: [{ role: "user", content: userPrompt }]
      })
    });
    const content = data?.content?.map((part) => part.text || "").join("");
    if (!content) throw new Error("Claude returned an empty response.");
    return content;
  }

  function isModelAvailabilityError(error) {
    return /model|not found|not supported|does not exist|not have access|permission|unsupported/i.test(error?.message || "");
  }

  async function fetchJson(url, request) {
    const response = await fetch(url, request);
    const text = await response.text();
    let data = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch (_) {
      data = null;
    }
    if (!response.ok) {
      const message = data?.error?.message || data?.error || text || `HTTP ${response.status}`;
      throw new Error(`API request failed: ${message}`);
    }
    return data;
  }

  function buildJobPrompt(candidateProfile, jobDescription, signals = null) {
    const signalBlock = signals ? `

LOCAL OVERLAP SIGNALS TO CONSIDER:
${JSON.stringify(signals, null, 2)}

Use these as a calibration aid, not as the sole source of truth. If the job has critical requirements with low resume support, lower the score even if general language overlaps.` : "";
    return `CANDIDATE_RESUME_START
${candidateProfile.slice(0, 18000)}
CANDIDATE_RESUME_END

---

JOB_DESCRIPTION_START
${jobDescription.slice(0, 18000)}
JOB_DESCRIPTION_END${signalBlock}`;
  }

  function buildJsonJobPrompt(candidateProfile, jobDescription, signals) {
    return `${buildJobPrompt(candidateProfile, jobDescription, signals)}

Return JSON only. The JSON object must include match_score, summary, matching_points, missing_points, and suggested_keywords.
Do not evaluate the job description alone. The resume/CV is strictly the text between CANDIDATE_RESUME_START and CANDIDATE_RESUME_END. The job description is strictly the text between JOB_DESCRIPTION_START and JOB_DESCRIPTION_END.`;
  }

  function parseAnalysis(content, signals) {
    const cleaned = content.replace(/```json|```/gi, "").trim();
    let parsed;
    try {
      parsed = JSON.parse(cleaned);
    } catch (_) {
      const extracted = extractFirstJsonObject(cleaned);
      if (!extracted) parsed = parseLooseAnalysis(cleaned);
      try {
        if (extracted) parsed = JSON.parse(extracted);
      } catch (error) {
        try {
          parsed = JSON.parse(repairJson(extracted));
        } catch (_) {
          parsed = parseLooseAnalysis(cleaned);
        }
      }
    }
    parsed = normalizeAnalysisShape(parsed);
    const score = Number(parsed.match_score);
    if (!Number.isFinite(score)) throw new Error("The LLM response could not be converted into a valid match analysis.");
    const finalScore = calibrateScore(score, signals);
    return {
      match_score: finalScore,
      raw_match_score: clampScore(score),
      summary: normalizeSummary(String(parsed.summary || ""), finalScore),
      matching_points: toStringArray(parsed.matching_points),
      missing_points: toStringArray(parsed.missing_points),
      suggested_keywords: toStringArray(parsed.suggested_keywords)
    };
  }

  function toStringArray(value) {
    return Array.isArray(value) ? value.map((item) => String(item)).filter(Boolean) : [];
  }

  function normalizeAnalysisShape(parsed) {
    if (Array.isArray(parsed)) parsed = parsed[0] || {};
    const wrapped = parsed.analysis || parsed.result || parsed.data || parsed.response;
    if (wrapped && typeof wrapped === "object") parsed = wrapped;
    return {
      match_score: parsed.match_score ?? parsed.matchScore ?? parsed.score ?? parsed.ats_score ?? parsed.atsScore,
      summary: parsed.summary ?? parsed.explanation ?? parsed.reasoning ?? "",
      matching_points: parsed.matching_points ?? parsed.matchingPoints ?? parsed.matches ?? parsed.strengths ?? [],
      missing_points: parsed.missing_points ?? parsed.missingPoints ?? parsed.gaps ?? parsed.weaknesses ?? [],
      suggested_keywords: parsed.suggested_keywords ?? parsed.suggestedKeywords ?? parsed.keywords ?? []
    };
  }

  function parseLooseAnalysis(text) {
    const scoreMatch =
      text.match(/["']?match[_\s-]?score["']?\s*[:=]\s*(\d{1,3})/i) ||
      text.match(/\bscore(?:\s+is|\s*[:=])\s*(\d{1,3})\b/i) ||
      text.match(/\b(\d{1,3})\s*\/\s*100\b/);
    const score = scoreMatch ? Number(scoreMatch[1]) : NaN;
    const compact = text
      .replace(/[{[\]}"]/g, " ")
      .replace(/\b(match_score|matching_points|missing_points|suggested_keywords|summary)\b\s*[:=]?/gi, " ")
      .replace(/\s+/g, " ")
      .trim();
    if (!Number.isFinite(score)) {
      return { match_score: NaN, summary: compact.slice(0, 500), matching_points: [], missing_points: [], suggested_keywords: [] };
    }
    return {
      match_score: score,
      summary: compact.slice(0, 700) || "The provider returned a non-standard response, so the extension extracted the score and summary text.",
      matching_points: extractLooseList(text, /matching[_\s-]?points/i),
      missing_points: extractLooseList(text, /missing[_\s-]?points|gaps/i),
      suggested_keywords: extractLooseList(text, /suggested[_\s-]?keywords|keywords/i)
    };
  }

  function extractLooseList(text, labelPattern) {
    const lines = String(text || "").split(/\n|;/).map((line) => line.trim()).filter(Boolean);
    const start = lines.findIndex((line) => labelPattern.test(line));
    if (start < 0) return [];
    return lines
      .slice(start + 1, start + 6)
      .filter((line) => !/matching[_\s-]?points|missing[_\s-]?points|suggested[_\s-]?keywords|summary/i.test(line))
      .map((line) => line.replace(/^[-*•\d.)\s]+/, "").replace(/[",\][]+$/g, "").trim())
      .filter(Boolean);
  }

  function calibrateScore(llmScore, signals) {
    if (!signals) return clampScore(llmScore);
    const signalScore =
      signals.keywordOverlapPercent * 0.35 +
      signals.requiredOverlapPercent * 0.35 +
      signals.technicalOverlapPercent * 0.2 +
      Math.min(signals.exactPhraseMatches * 4, 10);
    const blended = llmScore * 0.78 + signalScore * 0.22;
    const gapPenalty = Math.max(0, signals.requiredTermsChecked - signals.requiredTermsMatched) * 0.55;
    const calibrated = blended - Math.min(gapPenalty, 8);
    const maxShift = 14;
    return clampScore(Math.max(llmScore - maxShift, Math.min(llmScore + maxShift, calibrated)));
  }

  function clampScore(score) {
    return Math.max(0, Math.min(100, Math.round(Number(score) || 0)));
  }

  function calculateMatchSignals(resume, jobDescription) {
    const resumeWords = new Set(extractTerms(resume));
    const jobTerms = unique(extractTerms(jobDescription)).slice(0, 90);
    const requiredTerms = unique(extractRequiredTerms(jobDescription)).slice(0, 45);
    const technicalTerms = jobTerms.filter((term) => looksTechnical(term));
    const matchedTerms = jobTerms.filter((term) => resumeWords.has(term));
    const matchedRequired = requiredTerms.filter((term) => resumeWords.has(term));
    const matchedTechnical = technicalTerms.filter((term) => resumeWords.has(term));
    const phrases = extractPhrases(jobDescription).filter((phrase) => resume.toLowerCase().includes(phrase));

    return {
      keywordOverlapPercent: percent(matchedTerms.length, jobTerms.length),
      requiredOverlapPercent: percent(matchedRequired.length, requiredTerms.length || Math.min(jobTerms.length, 20)),
      technicalOverlapPercent: percent(matchedTechnical.length, technicalTerms.length),
      exactPhraseMatches: phrases.length,
      jobTermsChecked: jobTerms.length,
      jobTermsMatched: matchedTerms.length,
      requiredTermsChecked: requiredTerms.length,
      requiredTermsMatched: matchedRequired.length,
      matchedSample: matchedTerms.slice(0, 20),
      missingRequiredSample: requiredTerms.filter((term) => !resumeWords.has(term)).slice(0, 20)
    };
  }

  function extractTerms(text) {
    const stop = new Set("about above across after against also among applicant apply based been being both business candidate company could daily description each either every excellent experience from have having include including into more most must other over position preferred related required responsibilities role should skills strong successful their them these this through using where while with within work years your".split(" "));
    return String(text || "")
      .toLowerCase()
      .replace(/[^a-z0-9+#./ -]/g, " ")
      .split(/\s+/)
      .map((term) => term.trim())
      .filter((term) => term.length > 2 && !stop.has(term));
  }

  function extractRequiredTerms(jobDescription) {
    const lines = String(jobDescription || "").split(/\n|\.|;/);
    return extractTerms(lines.filter((line) => /required|must|need|minimum|qualification|proficient|experience with|responsible for/i.test(line)).join(" "));
  }

  function extractPhrases(text) {
    return unique(String(text || "").toLowerCase().match(/\b[a-z][a-z0-9+#./-]*(?:\s+[a-z][a-z0-9+#./-]*){1,3}\b/g) || [])
      .filter((phrase) => phrase.length > 8)
      .slice(0, 100);
  }

  function looksTechnical(term) {
    return /[+#./]/.test(term) || /sql|api|aws|azure|gcp|jira|scrum|agile|python|java|react|node|excel|salesforce|tableau|power|sap|oracle|kubernetes|docker|linux|figma|analytics|cloud|database|crm|sdlc|etl|bi/.test(term);
  }

  function unique(items) {
    return [...new Set(items)];
  }

  function percent(count, total) {
    return total > 0 ? Math.round((count / total) * 100) : 0;
  }

  function normalizeSummary(summary, score) {
    const text = summary.trim();
    if (!text) return "";
    if (score < 40 && /\bstrong alignment\b|\bstrong fit\b|\bexcellent\b/i.test(text)) {
      return `Weak fit by score. ${text.replace(/\bStrong alignment\b/gi, "Some alignment").replace(/\bstrong fit\b/gi, "limited fit").replace(/\bexcellent\b/gi, "some")}`;
    }
    if (score < 60 && /\bstrong alignment\b|\bstrong fit\b/i.test(text)) {
      return text.replace(/\bStrong alignment\b/gi, "Partial alignment").replace(/\bstrong alignment\b/gi, "partial alignment").replace(/\bstrong fit\b/gi, "partial fit");
    }
    return text;
  }

  function extractFirstJsonObject(text) {
    const start = text.indexOf("{");
    if (start < 0) return "";
    let depth = 0;
    let inString = false;
    let escaped = false;
    for (let i = start; i < text.length; i += 1) {
      const char = text[i];
      if (escaped) {
        escaped = false;
        continue;
      }
      if (char === "\\") {
        escaped = true;
        continue;
      }
      if (char === "\"") inString = !inString;
      if (inString) continue;
      if (char === "{") depth += 1;
      if (char === "}") depth -= 1;
      if (depth === 0) return text.slice(start, i + 1);
    }
    return "";
  }

  function repairJson(text) {
    return text
      .replace(/,\s*([}\]])/g, "$1")
      .replace(/([{,]\s*)([A-Za-z_][A-Za-z0-9_]*)\s*:/g, "$1\"$2\":")
      .replace(/:\s*'([^']*)'/g, (_, value) => `: "${value.replace(/"/g, "\\\"")}"`);
  }

  return {
    PROVIDERS,
    analyzeMatch,
    generateTailoredResume,
    generateCoverLetter,
    refineExtractedJobText
  };
})();

if (typeof self !== "undefined") {
  self.LLM = LLM;
}
