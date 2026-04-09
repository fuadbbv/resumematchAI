const UI = (() => {
  const state = {
    settings: null,
    tailoredResume: "",
    coverLetter: "",
    currentJobKey: "",
    currentJobText: "",
    extractedJobKey: "",
    activeHistoryProvider: "",
    currentResumeVersionId: "",
    currentResumeVersionProvider: "",
    lastExtraction: null,
    activeAnalysisTaskId: "",
    activeAnalysisTaskIds: [],
    activeResumeTaskId: "",
    activeResumeTaskIds: []
  };

  document.addEventListener("DOMContentLoaded", init);

  async function init() {
    initTabs();
    bindActions();
    await loadSettings();
  }

  function initTabs() {
    document.querySelectorAll(".tab-btn").forEach((tab) => {
      tab.addEventListener("click", () => {
        document.querySelectorAll(".tab-btn").forEach((item) => item.classList.remove("active"));
        document.querySelectorAll(".tab-pane").forEach((pane) => pane.classList.remove("active"));
        tab.classList.add("active");
        document.getElementById(`pane-${tab.dataset.tab}`)?.classList.add("active");
      });
    });
  }

  function bindActions() {
    $("#resume-input").addEventListener("input", updateResumeCount);
    $("#resume-file").addEventListener("change", onResumeFileSelected);
    $("#save-resume-btn").addEventListener("click", saveResume);
    $("#save-keys-btn").addEventListener("click", saveKeys);
    $("#analyze-btn").addEventListener("click", analyze);
    $("#gen-resume-btn").addEventListener("click", generateResume);
    $("#gen-cover-btn").addEventListener("click", generateCover);
    $("#analyze-tailored-resume-btn").addEventListener("click", analyzeTailoredResume);
    $("#copy-resume-btn").addEventListener("click", () => copyText(state.tailoredResume, $("#copy-resume-btn")));
    $("#copy-cover-btn").addEventListener("click", () => copyText(state.coverLetter, $("#copy-cover-btn")));
    $("#download-resume-docx-btn").addEventListener("click", () => Downloads.downloadTextAsDocx(cleanResumeOutput(state.tailoredResume), resumeFilename("docx")));
    $("#download-resume-pdf-btn").addEventListener("click", () => Downloads.downloadTextAsPdf(cleanResumeOutput(state.tailoredResume), resumeFilename("pdf")));
    $("#download-cover-pdf-btn").addEventListener("click", () => Downloads.downloadTextAsPdf(state.coverLetter, "cover-letter.pdf"));
    document.querySelector("input[name='provider'][value='openai']")?.click();
  }

  async function loadSettings() {
    await purgeLegacyGeminiStorage();
    state.settings = await Storage.getSettings();
    $("#resume-input").value = state.settings.resumeText || "";
    $("#openai-key").value = state.settings.apiKeys.openai || "";
    $("#claude-key").value = state.settings.apiKeys.claude || "";
    state.settings.activeProvider = "openai";
    document.querySelector("input[name='provider'][value='openai']")?.click();
    $("#analysis-provider-select").value = "openai";
    $("#resume-provider-select").value = "openai";
    $("#cover-provider-select").value = "openai";
    state.tailoredResume = state.settings.tailoredResume || "";
    state.coverLetter = state.settings.coverLetter || "";
    updateResumeCount();
    const activeResumeTaskIds = [...new Set([...(state.settings.activeResumeTaskIds || []), state.settings.activeResumeTaskId].filter(Boolean))];
    state.activeResumeTaskIds = activeResumeTaskIds;
    activeResumeTaskIds.forEach((taskId) => pollResumeTask(taskId, false));
    if (activeResumeTaskIds.length) {
      clear("resume-result");
      $("#resume-actions").classList.add("hidden");
      setStatus("resume-status", "Tailored resume generation is still running in the background...");
    } else if (state.tailoredResume) {
      renderResumeResult(state.tailoredResume);
    }
    if (state.coverLetter) renderTextResult("cover-result", state.coverLetter, "cover-actions");
    await showHistoryForCurrentPage();
  }

  async function purgeLegacyGeminiStorage() {
    const stored = await Storage.get(["apiKeys", "activeProvider", "jobHistories", "resumeVersions"]);
    let changed = false;
    const apiKeys = { ...(stored.apiKeys || {}) };
    if ("gemini" in apiKeys) {
      delete apiKeys.gemini;
      changed = true;
    }
    const updates = {};
    if (changed) updates.apiKeys = apiKeys;
    if (stored.activeProvider === "gemini") {
      updates.activeProvider = "openai";
      changed = true;
    }
    const jobHistories = { ...(stored.jobHistories || {}) };
    Object.entries(jobHistories).forEach(([jobKey, history]) => {
      const providers = Object.fromEntries(Object.entries(history.providers || {}).filter(([key, value]) => key !== "gemini" && value.provider !== "gemini"));
      if (Object.keys(providers).length !== Object.keys(history.providers || {}).length) {
        changed = true;
        if (Object.keys(providers).length) jobHistories[jobKey] = { ...history, providers };
        else delete jobHistories[jobKey];
      }
    });
    if (changed) updates.jobHistories = jobHistories;
    const resumeVersions = (stored.resumeVersions || []).filter((version) => version.provider !== "gemini");
    if (resumeVersions.length !== (stored.resumeVersions || []).length) {
      updates.resumeVersions = resumeVersions;
      changed = true;
    }
    if (changed) await Storage.set(updates);
  }

  async function onResumeFileSelected(event) {
    const file = event.target.files?.[0];
    if (!file) return;
    setStatus("settings-status", `Reading ${file.name}...`);
    try {
      const text = await FileParsers.parseResumeFile(file);
      $("#resume-input").value = text;
      updateResumeCount();
      showResumeQuality(text);
      setStatus("settings-status", "CV text extracted. Review it, then click Save CV.", "success");
    } catch (error) {
      setStatus("settings-status", error.message, "error");
    } finally {
      event.target.value = "";
    }
  }

  async function saveResume() {
    const text = normalizeCandidateProfileInput($("#resume-input").value).trim();
    if (!text) {
      setStatus("settings-status", "Paste or upload your CV before saving.", "error");
      return;
    }
    try {
      validateResumeText(text);
    } catch (error) {
      setStatus("settings-status", error.message, "error");
      showResumeQuality(text);
      return;
    }
    await withLoading($("#save-resume-btn"), "Saving...", async () => {
      $("#resume-input").value = text;
      updateResumeCount();
      await Storage.saveResume(text);
      state.settings.resumeText = text;
      setStatus("settings-status", "CV saved locally.", "success");
    });
  }

  async function saveKeys() {
    const activeProvider = document.querySelector("input[name='provider']:checked")?.value || "openai";
    const apiKeys = {
      openai: $("#openai-key").value.trim(),
      claude: $("#claude-key").value.trim()
    };
    await withLoading($("#save-keys-btn"), "Saving...", async () => {
      await Storage.saveApiSettings(activeProvider, apiKeys);
      state.settings.activeProvider = activeProvider;
      state.settings.apiKeys = apiKeys;
      setStatus("settings-status", `${LLM.PROVIDERS[activeProvider].label} selected. API settings saved locally.`, "success");
    });
  }

  async function analyze() {
    clear("analysis-result");
    await withLoading($("#analyze-btn"), "Analyzing...", async () => {
      const settings = await currentSettings();
      settings.activeProvider = $("#analysis-provider-select").value || "openai";
      ensureResumeAndKey(settings);
      setStatus("analysis-status", "Analysis started in the background. You can close the popup or switch pages.");
      const response = await sendRuntimeMessage({ action: "startAnalysis", provider: settings.activeProvider });
      if (!response?.success) throw new Error(response?.error || "Could not start background analysis.");
      state.activeAnalysisTaskId = response.taskId;
      const stored = await Storage.getSettings();
      const activeAnalysisTaskIds = [...new Set([...(stored.activeAnalysisTaskIds || []), response.taskId])];
      state.activeAnalysisTaskIds = activeAnalysisTaskIds;
      await Storage.set({ activeAnalysisTaskId: response.taskId, activeAnalysisTaskIds });
      pollAnalysisTask(response.taskId);
    }, "analysis-status");
  }

  async function generateResume() {
    clear("resume-result");
    $("#resume-actions").classList.add("hidden");
    await withLoading($("#gen-resume-btn"), "Generating...", async () => {
      const settings = await currentSettings();
      settings.activeProvider = $("#resume-provider-select").value || "openai";
      ensureResumeAndKey(settings);
      const jobText = state.currentJobText || await getKnownOrFreshJobText(settings);
      const jobKey = state.currentJobKey || state.extractedJobKey || buildJobKey(jobText);
      state.currentJobText = jobText;
      state.currentJobKey = jobKey;
      setStatus("resume-status", "Resume generation started in the background. You can close the popup or switch pages.");
      const response = await sendRuntimeMessage({ action: "startResumeGeneration", provider: settings.activeProvider, jobText, jobKey });
      if (!response?.success) throw new Error(response?.error || "Could not start background resume generation.");
      state.activeResumeTaskId = response.taskId;
      const stored = await Storage.getSettings();
      const activeResumeTaskIds = [...new Set([...(stored.activeResumeTaskIds || []), response.taskId])];
      state.activeResumeTaskIds = activeResumeTaskIds;
      await Storage.set({ activeResumeTaskId: response.taskId, activeResumeTaskIds });
      pollResumeTask(response.taskId);
    }, "resume-status");
  }

  async function generateCover() {
    clear("cover-result");
    $("#cover-actions").classList.add("hidden");
    await withLoading($("#gen-cover-btn"), "Generating...", async () => {
      const settings = await currentSettings();
      settings.activeProvider = $("#cover-provider-select").value || "openai";
      ensureResumeAndKey(settings);
      const jobText = await getKnownOrFreshJobText(settings);
      const letter = await LLM.generateCoverLetter(settings, settings.resumeText, jobText);
      state.coverLetter = letter;
      await Storage.set({ coverLetter: letter, lastJobText: jobText, lastJobFingerprint: fingerprint(jobText) });
      renderTextResult("cover-result", letter, "cover-actions");
    }, "cover-result");
  }

  async function analyzeTailoredResume() {
    await withLoading($("#analyze-tailored-resume-btn"), "Analyzing CV...", async () => {
      const settings = await currentSettings();
      settings.activeProvider = $("#resume-provider-select").value || settings.activeProvider || "openai";
      ensureResumeAndKey(settings);
      if (!state.tailoredResume) throw new Error("Generate a tailored resume first.");
      const jobText = state.currentJobText || await getKnownOrFreshJobText(settings);
      const jobKey = state.currentJobKey || state.extractedJobKey || buildJobKey(jobText);
      const versionId = state.currentResumeVersionId || `tailored-${Date.now()}`;
      const analysis = await LLM.analyzeMatch(settings, state.tailoredResume, jobText);
      await saveAnalysisHistory(jobKey, settings.activeProvider, analysis, jobText, versionId);
      await updateResumeVersionScore(jobKey, versionId, state.tailoredResume, analysis.match_score);
      state.currentJobKey = jobKey;
      state.currentJobText = jobText;
      state.activeHistoryProvider = historyKey(settings.activeProvider, versionId);
      const freshSettings = await Storage.getSettings();
      state.settings.jobHistories = freshSettings.jobHistories;
      state.settings.resumeVersions = freshSettings.resumeVersions;
      renderHistoryTabs(state.settings.jobHistories[jobKey], state.activeHistoryProvider);
      renderResumeVersionTabs(jobKey, versionId);
      renderAnalysis(analysis);
      clickMainTab("analysis");
      setStatus("analysis-status", `Analyzed tailored CV as ${historyLabel(settings.activeProvider, versionId)}.`, "success");
    }, "resume-result");
  }

  async function currentSettings() {
    const settings = await Storage.getSettings();
    settings.resumeText = normalizeCandidateProfileInput($("#resume-input").value).trim() || settings.resumeText;
    settings.activeProvider = document.querySelector("input[name='provider']:checked")?.value || settings.activeProvider;
    settings.apiKeys = {
      openai: $("#openai-key").value.trim() || settings.apiKeys.openai,
      claude: $("#claude-key").value.trim() || settings.apiKeys.claude
    };
    state.settings = settings;
    return settings;
  }

  function ensureResumeAndKey(settings) {
    if (!settings.resumeText) throw new Error("No CV saved. Add your CV in Settings and click Save CV.");
    validateResumeText(settings.resumeText);
    if (!settings.apiKeys?.[settings.activeProvider]) {
      throw new Error(`No ${LLM.PROVIDERS[settings.activeProvider].label} API key saved. Add it in Settings.`);
    }
  }

  async function getKnownOrFreshJobText(settings) {
    const jobText = await extractJobText(settings, true);
    validateJobText(jobText, state.lastExtraction);
    return jobText;
  }

  async function extractJobText(settings, allowLlmRefine) {
    const response = await new Promise((resolve, reject) => {
      chrome.runtime.sendMessage({ action: "getPageText" }, (result) => {
        if (chrome.runtime.lastError) {
          reject(new Error(chrome.runtime.lastError.message));
          return;
        }
        if (!result?.success) {
          reject(new Error(result?.error || "Could not extract text from the current tab."));
          return;
        }
        resolve(result);
      });
    });

    let text = response.text || "";
    state.lastExtraction = response;
    state.extractedJobKey = buildJobKeyFromExtraction(response, text);
    if (allowLlmRefine && response.uncertain && text.length > 1200 && settings.apiKeys?.[settings.activeProvider]) {
      setStatus("analysis-status", "Extraction is uncertain, asking the selected LLM to isolate the job description...");
      const refined = await LLM.refineExtractedJobText(settings, text);
      if (refined && refined.length > 250) text = refined;
    }
    return text.trim();
  }

  async function showHistoryForCurrentPage() {
    const settings = await currentSettings();
    const activeTaskIds = [...new Set([...(settings.activeAnalysisTaskIds || []), settings.activeAnalysisTaskId].filter(Boolean))];
    activeTaskIds.forEach((taskId) => pollAnalysisTask(taskId, false));
    const activeResumeTaskIds = [...new Set([...(settings.activeResumeTaskIds || []), settings.activeResumeTaskId].filter(Boolean))];
    activeResumeTaskIds.forEach((taskId) => pollResumeTask(taskId, false));
    try {
      const jobText = await extractJobText(settings, false);
      if (jobText.length < 180) return;
      const jobKey = state.extractedJobKey || buildJobKey(jobText);
      const history = settings.jobHistories?.[jobKey];
      if (state.currentJobKey && state.currentJobKey !== jobKey) {
        state.currentResumeVersionId = "";
        state.currentResumeVersionProvider = "";
      }
      state.currentJobKey = jobKey;
      state.currentJobText = jobText;
      hydrateResumeForJob(jobKey);
      if (!history?.providers) return;
      const baseKey = historyKey(settings.activeProvider, "base");
      const provider = history.providers[baseKey] ? baseKey : Object.keys(history.providers)[0];
      state.activeHistoryProvider = provider;
      state.settings.lastJobText = jobText;
      state.settings.lastJobFingerprint = fingerprint(jobText);
      renderHistoryTabs(history, provider);
      renderAnalysis(history.providers[provider].analysis);
      setStatus("analysis-status", `Loaded saved ${LLM.PROVIDERS[provider]?.label || provider} analysis for this posting.`, "success");
    } catch (_) {
      // History hydration should never block opening the popup.
    }
  }

  async function pollAnalysisTask(taskId, showRunning = true) {
    const response = await sendRuntimeMessage({ action: "getAnalysisTask", taskId });
    const task = response?.task;
    if (!task) return;
    if (task.status === "complete") {
      await removeActiveTaskId(taskId);
      const settings = await Storage.getSettings();
      state.settings = settings;
      const history = settings.jobHistories?.[task.jobKey];
      state.currentJobKey = task.jobKey;
      state.currentJobText = history?.jobText || state.currentJobText;
      state.activeHistoryProvider = task.historyKey;
      renderHistoryTabs(history, task.historyKey);
      renderAnalysis(task.analysis);
      setStatus("analysis-status", "Background analysis complete.", "success");
      return;
    }
    if (task.status === "error") {
      await removeActiveTaskId(taskId);
      const settings = await Storage.getSettings();
      state.settings = settings;
      if (task.jobKey && settings.jobHistories?.[task.jobKey]) {
        const key = task.historyKey || historyKey(task.provider || "openai", "base");
        renderHistoryTabs(settings.jobHistories[task.jobKey], key);
        if (settings.jobHistories[task.jobKey].providers?.[key]) {
          renderAnalysis(settings.jobHistories[task.jobKey].providers[key].analysis);
        }
      }
      setStatus("analysis-status", task.error || "Background analysis failed.", "error");
      return;
    }
    if (showRunning) setStatus("analysis-status", `Background analysis ${task.status || "running"}...`);
    setTimeout(() => pollAnalysisTask(taskId, showRunning), 1500);
  }

  async function removeActiveTaskId(taskId) {
    const settings = await Storage.getSettings();
    const activeAnalysisTaskIds = (settings.activeAnalysisTaskIds || []).filter((id) => id !== taskId);
    const activeAnalysisTaskId = settings.activeAnalysisTaskId === taskId ? (activeAnalysisTaskIds.at(-1) || "") : settings.activeAnalysisTaskId;
    state.activeAnalysisTaskId = activeAnalysisTaskId;
    state.activeAnalysisTaskIds = activeAnalysisTaskIds;
    await Storage.set({ activeAnalysisTaskId, activeAnalysisTaskIds });
  }

  async function pollResumeTask(taskId, showRunning = true) {
    const response = await sendRuntimeMessage({ action: "getResumeTask", taskId });
    const task = response?.task;
    if (!task) {
      await removeActiveResumeTaskId(taskId);
      if (state.currentJobKey) hydrateResumeForJob(state.currentJobKey);
      return;
    }
    if (task.status === "complete") {
      await removeActiveResumeTaskId(taskId);
      const settings = await Storage.getSettings();
      state.settings = settings;
      state.tailoredResume = cleanResumeOutput(task.resume || task.version?.text || "");
      state.currentResumeVersionId = task.version?.id || "";
      state.currentResumeVersionProvider = task.version?.provider || task.provider || "";
      state.currentJobKey = task.jobKey || state.currentJobKey;
      state.currentJobText = task.jobText || state.currentJobText;
      $("#resume-provider-select").value = task.provider || $("#resume-provider-select").value;
      renderResumeVersionTabs(state.currentJobKey, state.currentResumeVersionId);
      renderResumeResult(state.tailoredResume);
      setStatus("resume-status", `Tailored resume ready as ${task.version?.label || historyLabel(task.provider || "openai", state.currentResumeVersionId)}.`, "success");
      return;
    }
    if (task.status === "error") {
      await removeActiveResumeTaskId(taskId);
      setStatus("resume-status", task.error || "Background resume generation failed.", "error");
      return;
    }
    if (showRunning) setStatus("resume-status", `Background resume generation ${task.status || "running"}...`);
    setTimeout(() => pollResumeTask(taskId, showRunning), 1500);
  }

  async function removeActiveResumeTaskId(taskId) {
    const settings = await Storage.getSettings();
    const activeResumeTaskIds = (settings.activeResumeTaskIds || []).filter((id) => id !== taskId);
    const activeResumeTaskId = settings.activeResumeTaskId === taskId ? (activeResumeTaskIds.at(-1) || "") : settings.activeResumeTaskId;
    state.activeResumeTaskId = activeResumeTaskId;
    state.activeResumeTaskIds = activeResumeTaskIds;
    await Storage.set({ activeResumeTaskId, activeResumeTaskIds });
  }

  async function saveAnalysisHistory(jobKey, provider, analysis, jobText, versionId = "base") {
    const settings = await Storage.getSettings();
    const jobHistories = settings.jobHistories || {};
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
    await Storage.set({
      jobHistories,
      lastJobText: jobText,
      lastJobFingerprint: fingerprint(jobText),
      lastAnalysis: analysis
    });
    state.settings.jobHistories = jobHistories;
  }

  function renderHistoryTabs(history, activeProvider) {
    const tabs = $("#analysis-history-tabs");
    const providers = Object.keys(history?.providers || {}).filter((provider) => LLM.PROVIDERS[history.providers[provider]?.provider || provider]);
    tabs.innerHTML = "";
    if (!providers.length) {
      tabs.classList.add("hidden");
      return;
    }
    providers.forEach((provider) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = `mini-tab ${provider === activeProvider ? "active" : ""}`;
      button.textContent = history.providers[provider].label || provider;
      button.addEventListener("click", () => {
        state.activeHistoryProvider = provider;
        renderHistoryTabs(history, provider);
        renderAnalysis(history.providers[provider].analysis);
      });
      tabs.appendChild(button);
    });
    tabs.classList.remove("hidden");
  }

  async function saveResumeVersion(provider, text, jobText) {
    const settings = await Storage.getSettings();
    const jobKey = state.currentJobKey || state.extractedJobKey || buildJobKey(jobText);
    const existingVersions = settings.resumeVersions || [];
    const baseCount = existingVersions.filter((item) => item.provider === provider && item.jobKey === jobKey).length + 1;
    const version = {
      id: `v${baseCount}`,
      provider,
      label: historyLabel(provider, `v${baseCount}`),
      jobKey,
      text,
      createdAt: new Date().toISOString()
    };
    await Storage.set({ resumeVersions: [...existingVersions, version] });
    return version;
  }

  async function updateResumeVersionScore(jobKey, versionId, text, score) {
    const settings = await Storage.getSettings();
    const resumeVersions = (settings.resumeVersions || []).map((version) => {
      const isSelectedVersion = version.jobKey === jobKey
        && version.id === versionId
        && (version.text === text || cleanResumeOutput(version.text) === text || version.provider === state.currentResumeVersionProvider);
      if (isSelectedVersion) {
        return { ...version, atsScore: Number(score) || 0, scoredAt: new Date().toISOString() };
      }
      return version;
    });
    await Storage.set({ resumeVersions });
    state.settings.resumeVersions = resumeVersions;
  }

  function renderResumeVersionTabs(jobKey, activeVersionId = "") {
    const tabs = $("#resume-version-tabs");
    if (!tabs) return;
    const versions = getResumeVersionsForJob(jobKey);
    tabs.innerHTML = "";
    if (!versions.length) {
      tabs.classList.add("hidden");
      return;
    }
    const activeId = activeVersionId || state.currentResumeVersionId || versions.at(-1)?.id;
    if (activeId && !state.currentResumeVersionProvider) {
      state.currentResumeVersionProvider = versions.find((version) => version.id === activeId && version.text === state.tailoredResume)?.provider || versions.find((version) => version.id === activeId)?.provider || "";
    }
    versions.forEach((version) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = `mini-tab ${version.id === activeId && version.provider === state.currentResumeVersionProvider ? "active" : ""}`;
      const score = Number.isFinite(Number(version.atsScore)) ? ` · ${Number(version.atsScore)}` : "";
      button.textContent = `${version.label || historyLabel(version.provider, version.id)}${score}`;
      button.title = score ? `ATS score ${Number(version.atsScore)}` : "Not analyzed yet";
      button.addEventListener("click", () => selectResumeVersion(version));
      tabs.appendChild(button);
    });
    tabs.classList.remove("hidden");
  }

  function selectResumeVersion(version) {
    state.tailoredResume = cleanResumeOutput(version.text || "");
    state.currentResumeVersionId = version.id || "";
    state.currentResumeVersionProvider = version.provider || "";
    state.currentJobKey = version.jobKey || state.currentJobKey;
    if (version.provider && $("#resume-provider-select")) $("#resume-provider-select").value = version.provider;
    renderResumeVersionTabs(state.currentJobKey, state.currentResumeVersionId);
    renderResumeResult(state.tailoredResume);
    setStatus("resume-status", `${version.label || historyLabel(version.provider, version.id)} selected${Number.isFinite(Number(version.atsScore)) ? `, ATS ${Number(version.atsScore)}` : ""}.`, "success");
  }

  function hydrateResumeForJob(jobKey) {
    if (state.activeResumeTaskIds.length) {
      renderResumeVersionTabs(jobKey, state.currentResumeVersionId);
      return;
    }
    const versions = getResumeVersionsForJob(jobKey);
    if (!versions.length) {
      renderResumeVersionTabs(jobKey, state.currentResumeVersionId);
      return;
    }
    const selected = versions.find((version) => version.text === state.tailoredResume) || versions.at(-1);
    state.tailoredResume = cleanResumeOutput(selected.text || "");
    state.currentResumeVersionId = selected.id || "";
    state.currentResumeVersionProvider = selected.provider || "";
    if (selected.provider && $("#resume-provider-select")) $("#resume-provider-select").value = selected.provider;
    renderResumeVersionTabs(jobKey, selected.id);
    renderResumeResult(state.tailoredResume);
  }

  function getResumeVersionsForJob(jobKey) {
    const versions = state.settings?.resumeVersions || [];
    return versions
      .filter((version) => version.jobKey === jobKey && version.text && LLM.PROVIDERS[version.provider])
      .sort((a, b) => new Date(a.createdAt || 0) - new Date(b.createdAt || 0));
  }

  function renderAnalysis(data) {
    const score = data.match_score;
    const tier = score >= 80 ? "strong" : score >= 60 ? "moderate" : score >= 40 ? "partial" : "weak";
    const label = score >= 80 ? "Strong fit" : score >= 60 ? "Moderate fit" : score >= 40 ? "Partial fit" : "Weak fit";
    $("#analysis-result").innerHTML = `
      <div class="score-card">
        <div class="score-ring ${tier}"><span class="score-num">${score}</span></div>
        <div>
          <div class="score-label">${label}</div>
          <div>${escapeHtml(data.summary)}</div>
        </div>
      </div>
      ${renderList("Matching Points", data.matching_points, "positive")}
      ${renderList("Missing Points", data.missing_points, "negative")}
      <div class="result-section">
        <h3>Suggested Keywords</h3>
        <div class="kw-tags">${(data.suggested_keywords || []).map((item) => `<span class="kw-tag">${escapeHtml(item)}</span>`).join("") || "<span class='char-count'>No supported keywords returned.</span>"}</div>
      </div>
    `;
    $("#analysis-result").classList.remove("hidden");
  }

  function renderList(title, items, tone = "") {
    const list = (items || []).map((item) => `<li>${escapeHtml(item)}</li>`).join("");
    return `<div class="result-section ${tone}"><h3>${title}</h3><ul>${list || "<li>No items returned.</li>"}</ul></div>`;
  }

  function renderTextResult(containerId, text, actionsId) {
    $(`#${containerId}`).innerHTML = `<pre class="result-pre">${escapeHtml(text)}</pre>`;
    $(`#${containerId}`).classList.remove("hidden");
    $(`#${actionsId}`).classList.remove("hidden");
  }

  function renderResumeResult(text) {
    $("#resume-result").innerHTML = `<div class="resume-preview">${resumeLinesToHtml(cleanResumeOutput(text))}</div>`;
    $("#resume-result").classList.remove("hidden");
    $("#resume-actions").classList.remove("hidden");
  }

  function cleanResumeOutput(text) {
    const lines = String(text || "").replace(/```(?:text|markdown)?/gi, "").replace(/```/g, "").split("\n");
    const stopIndex = lines.findIndex((line) => /^\s*(notes?\s+on\s+alignment|alignment\s+notes?|notes?|caveats?|explanations?|unsupported\s+gaps?)\b/i.test(line));
    return (stopIndex >= 0 ? lines.slice(0, stopIndex) : lines).join("\n").trim();
  }

  function resumeLinesToHtml(text) {
    return String(text || "").split("\n").map((line, index) => {
      const trimmed = line.trim();
      if (!trimmed) return `<div class="resume-line blank"></div>`;
      const kind = classifyResumeLine(trimmed, index);
      return `<div class="resume-line ${kind}">${escapeHtml(trimmed)}</div>`;
    }).join("");
  }

  function classifyResumeLine(line, index) {
    const normalized = line.replace(/:$/, "").toLowerCase();
    if (index === 0) return "name";
    if (["summary", "professional summary", "experience", "education", "certifications", "skills"].includes(normalized)) return "heading";
    if (line.startsWith("-")) return "bullet";
    if (line.length < 80 && /manager|director|engineer|analyst|specialist|consultant|coordinator|lead|owner|developer/i.test(line)) return "role";
    return "body";
  }

  async function copyText(text, button) {
    if (!text) return;
    await navigator.clipboard.writeText(text);
    const original = button.textContent;
    button.textContent = "Copied";
    setTimeout(() => { button.textContent = original; }, 1400);
  }

  async function withLoading(button, label, task, errorContainerId = "settings-status") {
    const original = button.textContent;
    button.disabled = true;
    button.textContent = label;
    try {
      await task();
    } catch (error) {
      setStatus(errorContainerId, error.message, "error");
    } finally {
      button.disabled = false;
      button.textContent = original;
    }
  }

  function setStatus(id, message, type = "") {
    const el = $(`#${id}`);
    if (!el) return;
    el.textContent = message;
    el.className = `status ${type}`.trim();
    el.classList.remove("hidden");
  }

  function clear(id) {
    const el = $(`#${id}`);
    if (!el) return;
    el.innerHTML = "";
    el.classList.add("hidden");
  }

  function updateResumeCount() {
    const count = $("#resume-input").value.length;
    $("#resume-char-count").textContent = count ? `${count.toLocaleString()} characters` : "No CV text yet";
    if (count) showResumeQuality($("#resume-input").value, false);
  }

  function escapeHtml(text) {
    return String(text || "").replace(/[&<>"']/g, (char) => ({
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      "\"": "&quot;",
      "'": "&#39;"
    }[char]));
  }

  function fingerprint(text) {
    let hash = 0;
    const input = String(text || "").slice(0, 12000);
    for (let i = 0; i < input.length; i += 1) {
      hash = ((hash << 5) - hash + input.charCodeAt(i)) | 0;
    }
    return String(hash);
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

  function deriveJobTitle(jobText) {
    return String(jobText || "").split("\n").map((line) => line.trim()).find((line) => line.length > 6 && line.length < 120) || "Job posting";
  }

  function validateJobText(jobText, extraction = null) {
    const text = String(jobText || "");
    const lower = text.toLowerCase();
    const isLinkedInJob = /linkedin\.com\/jobs/i.test(extraction?.url || "") || extraction?.source === "linkedin-job-details";
    const strongSignal = /about\s+the\s+job|job\s+description|responsibilit|qualification|requirement|what you('ll| will) do|skills|experience/i.test(text);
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
    if (text.length < 180 || (!validLinkedInText && boilerplateSignal) || (!strongSignal && !validLinkedInText)) {
      throw new Error("The extracted text does not look like the actual job description. On LinkedIn, open the job details panel, wait for it to load, and try Analyze again.");
    }
  }

  function validateResumeText(resumeText) {
    const quality = getResumeQuality(resumeText);
    if (!quality.ok) {
      throw new Error(`${quality.message} Go to Settings, paste clean CV text, and click Save CV.`);
    }
  }

  function showResumeQuality(resumeText, showWhenOk = true) {
    const quality = getResumeQuality(resumeText);
    const el = $("#resume-quality");
    if (!el) return;
    if (quality.ok && !showWhenOk) {
      el.classList.add("hidden");
      return;
    }
    el.textContent = quality.message;
    el.className = `status ${quality.ok ? "success" : "warning"}`;
    el.classList.remove("hidden");
  }

  function getResumeQuality(resumeText) {
    const text = normalizeCandidateProfileInput(resumeText).trim();
    const normalized = text.toLowerCase();
    const alnumRatio = text ? (text.match(/[a-z0-9]/gi) || []).length / text.length : 0;
    const signals = [
      /experience|employment|work history|professional history/i,
      /education|degree|university|college|school/i,
      /skills|technical skills|core competencies/i,
      /certification|certificate|pmp|scrum|safe|aws|azure|google/i,
      /linkedin\.com|@|phone|email/i,
      /\b(manager|engineer|analyst|developer|consultant|director|specialist|coordinator|lead|owner)\b/i
    ].filter((pattern) => pattern.test(text)).length;
    const garbageSignals = [
      /(?:\/type|\/font|\/catalog|\/encoding|\/cidfont|endstream|xref|\b\d+\s+\d+\s+obj\b|beginbfchar|begincmap|toUnicode)/i,
      /(?:\b\d{1,4}\s+){8,}/,
      /(?:\.\d\s*){8,}/,
      /\b(?:a|c|e|h|i|l|m|n|o|r|s|t)\b(?:\s+\b(?:a|c|e|h|i|l|m|n|o|r|s|t)\b){8,}/i,
      /(.)\1{12,}/,
      /\b(can't|couldn't|headers|footers|legal disclaimers|boilerplate website text)\b/i
    ].filter((pattern) => pattern.test(normalized)).length;
    const words = text.split(/\s+/).filter(Boolean);
    const veryShortWordRatio = words.length ? words.filter((word) => word.length <= 2).length / words.length : 0;
    const lines = text.split("\n").map((line) => line.trim()).filter(Boolean);
    const brokenLineRatio = lines.length ? lines.filter((line) => line.length < 4).length / lines.length : 0;

    if (text.length < 250) return { ok: false, message: "Saved CV text is too short to analyze reliably." };
    if (alnumRatio < 0.55) return { ok: false, message: "Saved CV text looks corrupted or unreadable after extraction." };
    const extractionGarbage = garbageSignals >= 2 ||
      (garbageSignals >= 1 && (veryShortWordRatio > 0.35 || brokenLineRatio > 0.2 || alnumRatio < 0.68)) ||
      veryShortWordRatio > 0.48 ||
      brokenLineRatio > 0.4;
    if (extractionGarbage) return { ok: false, message: "Saved CV text looks like PDF/DOC extraction garbage rather than a clean CV." };
    if (signals < 2) return { ok: false, message: "Saved CV needs more real career signals, such as experience, education, skills, certifications, or role history." };
    return { ok: true, message: `CV looks usable: ${text.length.toLocaleString()} characters, ${signals} career signals found.` };
  }

  function normalizeCandidateProfileInput(value) {
    let text = String(value || "");
    const looksLikeWordXml = /<w:document[\s>]|<w:t[\s>]|<\/w:p>/i.test(text);
    if (looksLikeWordXml) {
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

  function resumeFilename(extension, companyOverride = "") {
    const company = companyOverride || deriveCompanyName(state.currentJobText || state.settings?.lastJobText || "");
    const baseName = company ? slugify(company) : `${timestampSlug()}_cv_FB`;
    return `${baseName}.${extension}`;
  }

  function timestampSlug() {
    const now = new Date();
    const pad = (value) => String(value).padStart(2, "0");
    return `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}_${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
  }

  function slugify(value) {
    return String(value || "")
      .toLowerCase()
      .replace(/&/g, "and")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 70) || "job-posting";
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

  function clickMainTab(tabName) {
    document.querySelector(`.tab-btn[data-tab="${tabName}"]`)?.click();
  }

  function sendRuntimeMessage(message) {
    return new Promise((resolve, reject) => {
      chrome.runtime.sendMessage(message, (response) => {
        if (chrome.runtime.lastError) {
          reject(new Error(chrome.runtime.lastError.message));
          return;
        }
        resolve(response);
      });
    });
  }

  function $(selector) {
    return document.querySelector(selector);
  }
})();
