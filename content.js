(function () {
  const IMPORTANT_PATTERNS = [
    /about\s+the\s+job/i,
    /job\s+description/i,
    /responsibilit/i,
    /qualifications?/i,
    /requirements?/i,
    /what\s+you('ll| will)\s+do/i,
    /skills/i,
    /experience/i,
    /benefits/i
  ];

  const NOISE_PATTERNS = [
    /(^|\s)(nav|navbar|footer|header|cookie|banner|modal|overlay|toast|ad|ads|advert|recommend|similar-jobs|social|share|newsletter)(\s|$)/i,
    /jobs-search-results/i,
    /global-footer/i,
    /msg-overlay/i
  ];

  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (message.action !== "extractText") return false;
    try {
      const result = extractJobDescription();
      sendResponse({ success: true, ...result });
    } catch (error) {
      sendResponse({ success: false, error: error.message });
    }
    return true;
  });

  function extractJobDescription() {
    if (/linkedin\.com\/jobs/i.test(location.href)) {
      const linkedInText = extractLinkedInJobText();
      if (linkedInText.length > 180) {
        return {
          text: linkedInText,
          uncertain: linkedInText.length < 900,
          source: "linkedin-job-details",
          score: 40,
          url: location.href,
          title: document.title
        };
      }
    }

    const candidates = collectCandidates();
    const best = candidates.sort((a, b) => b.score - a.score)[0];
    const fallback = cleanText(document.body?.innerText || "");
    const text = cleanText(best?.text || fallback);
    const uncertain = !best || best.score < 16 || text.length < 700;
    return {
      text,
      uncertain,
      source: best?.label || "body",
      score: best?.score || 0,
      url: location.href,
      title: document.title
    };
  }

  function extractLinkedInJobText() {
    tryExpandLinkedInDescription();
    const selectors = [
      ".jobs-details__main-content",
      ".job-view-layout.jobs-details",
      ".jobs-details__job-details-module",
      ".jobs-details__description",
      ".jobs-description-content__text",
      ".jobs-description__container",
      ".jobs-box__html-content",
      ".jobs-box__html-content.jobs-description-content__text",
      ".jobs-description-content__text--stretch",
      ".job-details-about-the-job-module__description",
      ".job-details-about-the-job-module__description .jobs-box__html-content",
      "[class*='about-the-job']",
      ".jobs-search__job-details--wrapper",
      ".jobs-search__job-details--container",
      ".jobs-search__job-details",
      ".jobs-unified-top-card",
      ".jobs-description",
      ".jobs-description__content",
      "#job-details",
      ".jobs-details"
    ];
    let best = "";
    selectors.forEach((selector) => {
      document.querySelectorAll(selector).forEach((node) => {
        const text = cleanLinkedInText(node.innerText || node.textContent || "");
        if (scoreLinkedInText(text) > scoreLinkedInText(best)) best = text;
      });
    });

    const bodyText = cleanText(document.body?.innerText || document.body?.textContent || "");
    const aboutJobIndex = bodyText.search(/about\s+the\s+job|job\s+description|what you('ll| will) do|responsibilities|qualifications/i);
    if (aboutJobIndex >= 0) {
      const sectionSlice = cleanLinkedInText(bodyText.slice(Math.max(0, aboutJobIndex - 500), aboutJobIndex + 12000));
      if (sectionSlice.length > 200 && scoreLinkedInText(sectionSlice) >= scoreLinkedInText(best) - 1) return sectionSlice;
    }
    if (best.length > 180 && scoreLinkedInText(best) > 1) return best;
    if (aboutJobIndex >= 0) return cleanLinkedInText(bodyText.slice(Math.max(0, aboutJobIndex - 600), aboutJobIndex + 9000));
    return cleanLinkedInText(bodyText);
  }

  function tryExpandLinkedInDescription() {
    const buttons = [...document.querySelectorAll("button")];
    const showMore = buttons.find((button) => /show more|see more/i.test(`${button.innerText || ""} ${button.getAttribute("aria-label") || ""}`));
    if (showMore) {
      try {
        showMore.click();
      } catch (_) {}
    }
  }

  function collectCandidates() {
    const selectors = [
      "main",
      "article",
      "[role='main']",
      ".jobs-description",
      ".jobs-search__job-details",
      ".jobs-box__html-content",
      ".job-details-jobs-unified-top-card__job-title",
      ".jobsearch-JobComponent",
      ".jobsearch-jobDescriptionText",
      "[class*='job-description']",
      "[id*='job-description']",
      "[class*='description']",
      "[id*='description']",
      "[class*='posting']",
      "[class*='jobDetail']"
    ];

    const seen = new Set();
    const nodes = [];
    selectors.forEach((selector) => {
      document.querySelectorAll(selector).forEach((node) => {
        if (!seen.has(node) && isVisible(node)) {
          seen.add(node);
          nodes.push(node);
        }
      });
    });

    if (nodes.length < 8) {
      document.querySelectorAll("section, div").forEach((node) => {
        if (!seen.has(node) && isVisible(node) && node.innerText && node.innerText.length > 500) {
          seen.add(node);
          nodes.push(node);
        }
      });
    }

    return nodes
      .map((node) => scoreNode(node))
      .filter((candidate) => candidate.text.length > 250)
      .slice(0, 80);
  }

  function scoreNode(node) {
    const text = cleanText(node.innerText || "");
    const rect = node.getBoundingClientRect();
    const attrs = `${node.id || ""} ${node.className || ""} ${node.getAttribute("aria-label") || ""}`;
    const lowerText = text.toLowerCase();
    let score = 0;

    IMPORTANT_PATTERNS.forEach((pattern) => {
      if (pattern.test(text) || pattern.test(attrs)) score += 8;
    });
    if (/linkedin\.com\/jobs/i.test(location.href) && /jobs-description|jobs-box|job-details/i.test(attrs)) score += 20;
    if (/job|career|posting|description|details/i.test(attrs)) score += 10;
    if (text.length > 800) score += 8;
    if (text.length > 1800) score += 8;
    if (text.length > 8000) score -= 5;
    if (rect.width > 360) score += 3;
    if (rect.left > window.innerWidth * 0.45) score += 2;
    if (lowerText.includes("apply") && lowerText.includes("responsibilities")) score += 4;
    if (NOISE_PATTERNS.some((pattern) => pattern.test(attrs))) score -= 18;
    if (/privacy|terms|cookie|©|all rights reserved/i.test(text.slice(0, 1000))) score -= 8;

    return { node, text, score, label: node.tagName.toLowerCase() + (node.id ? `#${node.id}` : "") };
  }

  function isVisible(node) {
    const style = getComputedStyle(node);
    const rect = node.getBoundingClientRect();
    return style.display !== "none" &&
      style.visibility !== "hidden" &&
      style.opacity !== "0" &&
      rect.width > 80 &&
      rect.height > 40;
  }

  function cleanText(text) {
    return text
      .replace(/\u00a0/g, " ")
      .replace(/[ \t]{2,}/g, " ")
      .replace(/\n[ \t]+/g, "\n")
      .replace(/\n{3,}/g, "\n\n")
      .trim();
  }

  function cleanLinkedInText(text) {
    const noise = [
      /^Skip to main content$/i,
      /^LinkedIn$/i,
      /^Join now$/i,
      /^Sign in$/i,
      /^Apply$/i,
      /^Save$/i,
      /^Show more$/i,
      /^Show less$/i,
      /^Report this job$/i,
      /^Similar jobs$/i,
      /^People also viewed$/i,
      /^Promoted$/i,
      /^Actively hiring$/i,
      /^No longer accepting applications$/i,
      /^Seniority level$/i,
      /^Employment type$/i,
      /^Job function$/i,
      /^Industries$/i,
      /^Referrals increase your chances/i,
      /^Get notified about new/i,
      /^By clicking/i,
      /^This page contains/i,
      /^Legal/i,
      /^Privacy/i,
      /^Terms/i
    ];
    return uniqueLinesFrom(cleanText(text))
      .split("\n")
      .map((line) => line.trim())
      .filter((line) => line && !noise.some((pattern) => pattern.test(line)))
      .join("\n")
      .replace(/\n{3,}/g, "\n\n")
      .trim();
  }

  function scoreLinkedInText(text) {
    if (!text) return 0;
    let score = 0;
    if (/about\s+the\s+job/i.test(text)) score += 5;
    if (/job\s+description|position\s+summary|role\s+overview/i.test(text)) score += 5;
    if (/responsibilit|what you('ll| will) do/i.test(text)) score += 5;
    if (/qualification|requirement|skills/i.test(text)) score += 5;
    if (/experience|project|manager|engineer|analyst|developer|director|candidate|applicant|full-time|hybrid|remote/i.test(text)) score += 2;
    if (text.length > 700) score += 2;
    if (/boilerplate|headers|footers|legal disclaimers/i.test(text)) score -= 10;
    if (/This page contains only/i.test(text)) score -= 10;
    return score;
  }

  function uniqueLinesFrom(text) {
    const seen = new Set();
    return String(text || "")
      .split("\n")
      .map((line) => line.trim())
      .filter((line) => {
        const key = line.toLowerCase();
        if (!line || seen.has(key)) return false;
        seen.add(key);
        return true;
      })
      .join("\n");
  }
})();
