importScripts("llm.js");

const analysisTasks = {};
const resumeTasks = {};
let historySaveQueue = Promise.resolve();
let resumeSaveQueue = Promise.resolve();

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.action === "getPageText") {
    extractFromActiveTab().then(sendResponse);
    return true;
  }

  if (message.action === "startAnalysis") {
    const taskId = `analysis-${Date.now()}-${Math.random().toString(16).slice(2)}`;
    analysisTasks[taskId] = { status: "running", provider: message.provider || "openai" };
    runAnalysisTask(taskId, message).catch((error) => {
      const provider = message.provider || "openai";
      analysisTasks[taskId] = { ...(analysisTasks[taskId] || {}), status: "error", error: error.message, provider };
      if (analysisTasks[taskId]?.jobKey) {
        const errorAnalysis = {
          match_score: 0,
          summary: `Analysis failed for ${historyLabel(provider, "base")}: ${error.message}`,
          matching_points: [],
          missing_points: ["Analysis failed before a valid provider response could be parsed."],
          suggested_keywords: [],
          error: true
        };
        saveAnalysisHistory(analysisTasks[taskId].jobKey, provider, errorAnalysis, analysisTasks[taskId].jobText || "", "base").catch(() => {});
      }
    });
    sendResponse({ success: true, taskId });
    return true;
  }

  if (message.action === "getAnalysisTask") {
    sendResponse({ success: true, task: analysisTasks[message.taskId] || null });
    return false;
  }

  if (message.action === "startResumeGeneration") {
    const taskId = `resume-${Date.now()}-${Math.random().toString(16).slice(2)}`;
    resumeTasks[taskId] = { status: "running", provider: message.provider || "openai" };
    runResumeTask(taskId, message).catch((error) => {
      const provider = message.provider || "openai";
      resumeTasks[taskId] = { ...(resumeTasks[taskId] || {}), status: "error", error: error.message, provider };
    });
    sendResponse({ success: true, taskId });
    return true;
  }

  if (message.action === "getResumeTask") {
    sendResponse({ success: true, task: resumeTasks[message.taskId] || null });
    return false;
  }

  return false;
});

async function runAnalysisTask(taskId, message) {
  const provider = message.provider || "openai";
  const settings = await getSettings();
  settings.activeProvider = provider;
  if (!settings.resumeText) throw new Error("No CV saved. Add your CV in Settings and click Save CV.");
  if (!settings.apiKeys?.[provider]) throw new Error(`No ${LLM.PROVIDERS[provider]?.label || provider} API key saved. Add it in Settings.`);

  analysisTasks[taskId] = { status: "extracting", provider };
  const extracted = await extractFromActiveTab();
  if (!extracted?.success) throw new Error(extracted?.error || "Could not extract text from the current tab.");

  const rawJobText = (extracted.text || "").trim();
  validateJobText(rawJobText, extracted);
  const jobKey = buildJobKeyFromExtraction(extracted, rawJobText);
  let jobText = rawJobText;
  analysisTasks[taskId] = { status: "extracting", provider, jobKey, jobText };

  if (extracted.uncertain && jobText.length > 1200) {
    analysisTasks[taskId] = { status: "refining", provider, jobKey, jobText };
    const refined = await LLM.refineExtractedJobText(settings, jobText);
    if (refined && refined.length > 250) jobText = refined.trim();
  }

  validateJobText(jobText, extracted);
  analysisTasks[taskId] = { status: "analyzing", provider, jobKey, jobText };
  const analysis = await LLM.analyzeMatch(settings, settings.resumeText, jobText);
  await saveAnalysisHistory(jobKey, provider, analysis, jobText, "base");
  analysisTasks[taskId] = { status: "complete", provider, jobKey, historyKey: historyKey(provider, "base"), analysis };
}

async function runResumeTask(taskId, message) {
  const provider = message.provider || "openai";
  const settings = await getSettings();
  settings.activeProvider = provider;
  validateResumeText(settings.resumeText);
  if (!settings.apiKeys?.[provider]) throw new Error(`No ${LLM.PROVIDERS[provider]?.label || provider} API key saved. Add it in Settings.`);

  resumeTasks[taskId] = { status: "extracting", provider };
  const extracted = message.jobText ? { success: true, text: message.jobText, uncertain: false } : await extractFromActiveTab();
  if (!extracted?.success) throw new Error(extracted?.error || "Could not extract text from the current tab.");

  const rawJobText = (extracted.text || "").trim();
  validateJobText(rawJobText, extracted);
  const jobKey = message.jobKey || buildJobKeyFromExtraction(extracted, rawJobText);
  let jobText = rawJobText;
  resumeTasks[taskId] = { status: "extracting", provider, jobKey, jobText };

  if (extracted.uncertain && jobText.length > 1200) {
    resumeTasks[taskId] = { status: "refining", provider, jobKey, jobText };
    const refined = await LLM.refineExtractedJobText(settings, jobText);
    if (refined && refined.length > 250) jobText = refined.trim();
  }

  validateJobText(jobText, extracted);
  const analysisForThisJob = settings.lastJobFingerprint === fingerprint(jobText) ? settings.lastAnalysis : null;
  resumeTasks[taskId] = { status: "generating", provider, jobKey, jobText };
  const resume = await LLM.generateTailoredResume(settings, settings.resumeText, jobText, analysisForThisJob);
  const version = await saveResumeVersion(provider, resume, jobKey, jobText);

  await chromePromise((resolve, reject) => {
    chrome.storage.local.set({
      tailoredResume: resume,
      lastJobText: jobText,
      lastJobFingerprint: fingerprint(jobText)
    }, () => {
      if (chrome.runtime.lastError) reject(new Error(chrome.runtime.lastError.message));
      else resolve();
    });
  });

  resumeTasks[taskId] = { status: "complete", provider, jobKey, jobText, version, resume };
}

async function extractFromActiveTab() {
  const tabs = await chromePromise((resolve) => chrome.tabs.query({ active: true, currentWindow: true }, resolve));
  const tab = tabs?.[0];
  if (!tab?.id) return { success: false, error: "No active tab found." };

  const first = await sendExtractMessage(tab.id);
  if (first && first.success) return first;

  const injected = await chromePromise((resolve) => {
    chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ["content.js"] }, () => {
      if (chrome.runtime.lastError) resolve({ error: chrome.runtime.lastError.message });
      else resolve({ ok: true });
    });
  });
  if (injected?.error) return { success: false, error: injected.error };

  return sendExtractMessage(tab.id);
}

async function sendExtractMessage(tabId) {
  return chromePromise((resolve) => {
    chrome.tabs.sendMessage(tabId, { action: "extractText" }, (response) => {
      if (chrome.runtime.lastError) resolve(null);
      else resolve(response);
    });
  });
}

function chromePromise(fn) {
  return new Promise(fn);
}

function getSettings() {
  return chromePromise((resolve, reject) => {
    chrome.storage.local.get(["resumeText", "apiKeys", "activeProvider", "jobHistories", "resumeVersions", "lastAnalysis", "lastJobFingerprint"], (stored) => {
      if (chrome.runtime.lastError) {
        reject(new Error(chrome.runtime.lastError.message));
        return;
      }
      resolve({
        resumeText: stored.resumeText || "",
        activeProvider: stored.activeProvider || "openai",
        apiKeys: {
          openai: stored.apiKeys?.openai || "",
          claude: stored.apiKeys?.claude || ""
        },
        jobHistories: stored.jobHistories || {},
        resumeVersions: stored.resumeVersions || [],
        lastAnalysis: stored.lastAnalysis || null,
        lastJobFingerprint: stored.lastJobFingerprint || ""
      });
    });
  });
}

async function saveAnalysisHistory(jobKey, provider, analysis, jobText, versionId = "base") {
  historySaveQueue = historySaveQueue
    .catch(() => {})
    .then(() => mergeAnalysisHistory(jobKey, provider, analysis, jobText, versionId));
  return historySaveQueue;
}

async function mergeAnalysisHistory(jobKey, provider, analysis, jobText, versionId = "base") {
  await chromePromise((resolve, reject) => {
    chrome.storage.local.get(["jobHistories"], (stored) => {
      if (chrome.runtime.lastError) {
        reject(new Error(chrome.runtime.lastError.message));
        return;
      }
      const jobHistories = stored.jobHistories || {};
      const history = jobHistories[jobKey] || { title: "", jobText: "", providers: {} };
      const key = historyKey(provider, versionId);
      history.title = deriveJobTitle(jobText);
      history.jobText = jobText;
      history.updatedAt = new Date().toISOString();
      history.providers = {
        ...(history.providers || {}),
        [key]: {
          provider,
          versionId,
          label: historyLabel(provider, versionId),
          analysis,
          createdAt: new Date().toISOString()
        }
      };
      jobHistories[jobKey] = history;
      chrome.storage.local.set({
        jobHistories,
        lastJobText: jobText,
        lastJobFingerprint: fingerprint(jobText),
        lastAnalysis: analysis
      }, () => {
        if (chrome.runtime.lastError) reject(new Error(chrome.runtime.lastError.message));
        else resolve();
      });
    });
  });
}

async function saveResumeVersion(provider, text, jobKey, jobText) {
  resumeSaveQueue = resumeSaveQueue
    .catch(() => {})
    .then(() => mergeResumeVersion(provider, text, jobKey, jobText));
  return resumeSaveQueue;
}

async function mergeResumeVersion(provider, text, jobKey, jobText) {
  return chromePromise((resolve, reject) => {
    chrome.storage.local.get(["resumeVersions"], (stored) => {
      if (chrome.runtime.lastError) {
        reject(new Error(chrome.runtime.lastError.message));
        return;
      }
      const existingVersions = stored.resumeVersions || [];
      const baseCount = existingVersions.filter((item) => item.provider === provider && item.jobKey === jobKey).length + 1;
      const version = {
        id: `v${baseCount}`,
        provider,
        label: historyLabel(provider, `v${baseCount}`),
        jobKey,
        jobTitle: deriveJobTitle(jobText),
        companyName: deriveCompanyName(jobText),
        text,
        createdAt: new Date().toISOString()
      };
      chrome.storage.local.set({ resumeVersions: [...existingVersions, version] }, () => {
        if (chrome.runtime.lastError) reject(new Error(chrome.runtime.lastError.message));
        else resolve(version);
      });
    });
  });
}

function validateResumeText(resumeText) {
  const text = normalizeCandidateProfileInput(resumeText).trim();
  const alnumRatio = text ? (text.match(/[a-z0-9]/gi) || []).length / text.length : 0;
  const signals = [
    /experience|employment|work history|professional history/i,
    /education|degree|university|college|school/i,
    /skills|technical skills|core competencies/i,
    /certification|certificate|pmp|scrum|safe|aws|azure|google/i,
    /linkedin\.com|@|phone|email/i,
    /\b(manager|engineer|analyst|developer|consultant|director|specialist|coordinator|lead|owner)\b/i
  ].filter((pattern) => pattern.test(text)).length;
  const garbageSignal = /(?:\/type|\/font|\/catalog|\/encoding|\/cidfont|endstream|xref|\b\d+\s+\d+\s+obj\b|beginbfchar|begincmap|toUnicode|headers|footers|legal disclaimers|boilerplate website text)/i.test(text);
  if (text.length < 250) throw new Error("Saved CV is too short to analyze reliably. Go to Settings, paste clean CV text, and click Save CV.");
  if (alnumRatio < 0.55 || garbageSignal || signals < 2) throw new Error("Saved CV looks corrupted or too sparse for reliable matching. Go to Settings, paste clean CV text, and click Save CV.");
}

function normalizeCandidateProfileInput(value) {
  let text = String(value || "");
  if (/<w:document[\s>]|<w:t[\s>]|<\/w:p>/i.test(text)) {
    text = text
      .replace(/<w:tab\/>/gi, "\t")
      .replace(/<\/w:p>/gi, "\n")
      .replace(/<w:t[^>]*>([\s\S]*?)<\/w:t>/gi, (_, inner) => decodeXml(inner))
      .replace(/<[^>]+>/g, "");
  }
  return decodeXml(text)
    .replace(/\r/g, "\n")
    .replace(/[ \t]{2,}/g, " ")
    .replace(/\n[ \t]+/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function decodeXml(text) {
  return String(text || "")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, "\"")
    .replace(/&apos;/g, "'");
}

function validateJobText(jobText, extraction = null) {
  const text = String(jobText || "");
  const lower = text.toLowerCase();
  const isLinkedInJob = /linkedin\.com\/jobs/i.test(extraction?.url || "") || extraction?.source === "linkedin-job-details";
  const hasJobSignal = /about\s+the\s+job|job\s+description|responsibilit|qualification|requirement|what you('ll| will) do|skills|experience/i.test(text);
  const jobSignals = [
    /position|role|candidate|applicant/i,
    /full-time|part-time|contract|hybrid|remote|on-site/i,
    /salary|compensation|benefits/i,
    /team|stakeholder|client|customer/i,
    /manage|lead|build|develop|support|deliver|implement/i,
    /project|program|product|engineer|analyst|manager|director|specialist|developer/i
  ].filter((pattern) => pattern.test(text)).length;
  const boilerplateSignal = /boilerplate|headers|footers|legal disclaimers|This page contains only/i.test(text);
  const noiseSignals = [
    /people also viewed/i,
    /similar jobs/i,
    /sign in to create job alert/i,
    /get notified about new/i,
    /referrals increase your chances/i,
    /privacy policy|user agreement|cookie policy/i
  ].filter((pattern) => pattern.test(lower)).length;
  const linkedInHint = /about\s+the\s+job|what you('ll| will) do|about us|qualifications|responsibilities/i.test(text);
  const validLinkedInText = isLinkedInJob &&
    text.length >= 140 &&
    noiseSignals < 8 &&
    (jobSignals >= 1 || linkedInHint || extraction?.source === "linkedin-job-details" || extraction?.score >= 18);
  if (text.length < 180 || (!validLinkedInText && boilerplateSignal) || (!hasJobSignal && !validLinkedInText)) {
    throw new Error("The extracted text does not look like the actual job description. Open the job details panel, wait for it to load, and try Analyze again.");
  }
}

function buildJobKey(jobText) {
  const normalized = String(jobText || "").toLowerCase().replace(/\s+/g, " ").slice(0, 6000);
  return fingerprint(normalized);
}

function buildJobKeyFromExtraction(extracted, jobText) {
  const stable = canonicalJobUrl(extracted?.url);
  if (stable) return fingerprint(`${stable}|${String(extracted?.title || "").toLowerCase().trim()}`);
  return buildJobKey(jobText);
}

function canonicalJobUrl(url) {
  if (!url) return "";
  try {
    const parsed = new URL(url);
    const currentJobId = parsed.searchParams.get("currentJobId");
    if (/linkedin\.com$/i.test(parsed.hostname) && currentJobId) return `${parsed.origin}${parsed.pathname}?currentJobId=${currentJobId}`;
    return `${parsed.origin}${parsed.pathname}`;
  } catch (_) {
    return "";
  }
}

function fingerprint(text) {
  let hash = 0;
  const input = String(text || "").slice(0, 12000);
  for (let i = 0; i < input.length; i += 1) {
    hash = ((hash << 5) - hash + input.charCodeAt(i)) | 0;
  }
  return String(hash);
}

function deriveJobTitle(jobText) {
  return String(jobText || "").split("\n").map((line) => line.trim()).find((line) => line.length > 6 && line.length < 120) || "Job posting";
}

function deriveCompanyName(jobText) {
  const lines = String(jobText || "")
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.length > 1 && line.length < 120);
  const companyPatterns = [
    /(?:company|organization|employer)\s*[:\-]\s*(.+)/i,
    /(?:at|with)\s+([A-Z][A-Za-z0-9&.,' -]{2,80})/
  ];
  for (const line of lines.slice(0, 25)) {
    for (const pattern of companyPatterns) {
      const match = line.match(pattern);
      if (match?.[1]) return cleanCompanyName(match[1]);
    }
  }
  const skipped = new Set(["about the job", "job description", "responsibilities", "qualifications", "requirements", "skills", "experience"]);
  return cleanCompanyName(lines.find((line, index) => index > 0 && !skipped.has(line.toLowerCase()) && !/manager|engineer|analyst|director|specialist|consultant|developer|remote|hybrid|full-time|part-time/i.test(line)) || "");
}

function cleanCompanyName(value) {
  return String(value || "")
    .replace(/\s*\|\s*.*$/, "")
    .replace(/\s*[-–]\s*(remote|hybrid|on-site|full-time|part-time).*$/i, "")
    .replace(/\s+/g, " ")
    .trim();
}

function historyKey(provider, versionId) {
  return versionId === "base" ? provider : `${provider}:${versionId}`;
}

function historyLabel(provider, versionId) {
  const label = LLM.PROVIDERS[provider]?.label || provider;
  if (versionId === "base") return label;
  const number = Number(String(versionId).replace(/^v/, "")) + 1;
  return `${label} v${Number.isFinite(number) ? number : versionId}`;
}
