const STORAGE_DEFAULTS = Object.freeze({
  resumeText: "",
  activeProvider: "openai",
  apiKeys: {
    openai: "",
    claude: ""
  },
  lastJobText: "",
  lastJobFingerprint: "",
  lastAnalysis: null,
  jobHistories: {},
  resumeVersions: [],
  activeAnalysisTaskId: "",
  activeAnalysisTaskIds: [],
  activeResumeTaskId: "",
  activeResumeTaskIds: [],
  tailoredResume: "",
  coverLetter: ""
});

const Storage = {
  async get(keys = null) {
    return new Promise((resolve, reject) => {
      chrome.storage.local.get(keys, (result) => {
        if (chrome.runtime.lastError) {
          reject(new Error(chrome.runtime.lastError.message));
          return;
        }
        resolve(result);
      });
    });
  },

  async set(data) {
    return new Promise((resolve, reject) => {
      chrome.storage.local.set(data, () => {
        if (chrome.runtime.lastError) {
          reject(new Error(chrome.runtime.lastError.message));
          return;
        }
        resolve();
      });
    });
  },

  async getSettings() {
    const stored = await this.get(Object.keys(STORAGE_DEFAULTS));
    return {
      ...STORAGE_DEFAULTS,
      ...stored,
      apiKeys: {
        openai: stored.apiKeys?.openai || "",
        claude: stored.apiKeys?.claude || ""
      }
    };
  },

  async saveResume(resumeText) {
    await this.set({ resumeText });
  },

  async saveApiSettings(activeProvider, apiKeys) {
    await this.set({
      activeProvider,
      apiKeys: {
        openai: apiKeys.openai || "",
        claude: apiKeys.claude || ""
      }
    });
  }
};
