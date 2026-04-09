# ResumeMatch AI Chrome Extension

ResumeMatch AI is a local Manifest V3 Chrome Extension for job seekers. It extracts the current job description page, compares it with a saved candidate profile, returns an ATS-style match analysis, generates a grounded tailored resume, drafts a truthful cover letter, and exports generated text to DOCX or PDF.

## Architecture Overview

The extension is intentionally dependency-light and modular:

```
resume-match-extension/
├── manifest.json       MV3 permissions, popup, service worker, content script
├── popup.html          Four-section popup UI
├── popup.css           Clean dark popup styling and result states
├── popup.js            UI controller and user flows
├── storage.js          chrome.storage.local helpers
├── llm.js              OpenAI and Claude provider adapters
├── content.js          Visible DOM job description extraction and scoring
├── background.js       Active-tab extraction relay and script injection fallback
├── fileParsers.js      TXT, DOCX, PDF, and DOC resume text extraction
├── download.js         DOCX and PDF generators/download helpers
└── icons/              Extension icons
```

Flow:

1. Settings stores candidate profile text, API keys, and active provider in `chrome.storage.local`.
2. The popup asks `background.js` for the active tab text.
3. `content.js` scores visible containers, prioritizing job-description sections and LinkedIn job panels while suppressing navigation, sidebars, ads, recommendations, and footers.
4. If extraction is uncertain, the selected LLM can isolate the relevant job text.
5. `llm.js` sends candidate profile plus job description to the active provider using strict truthfulness prompts.
6. Generated resume and cover letter can be copied; the resume can be downloaded as DOCX or PDF.

## Setup Instructions

1. Open Chrome and go to `chrome://extensions`.
2. Enable Developer mode.
3. Click Load unpacked.
4. Select this folder: `resume-match-extension`.
5. Pin the extension from the Chrome toolbar if desired.

No npm install is required.

## How To Use

1. Open the extension and go to Settings.
2. Paste your candidate profile, resume, project notes, skills, certifications, education, links, or upload a `.pdf`, `.docx`, `.doc`, or `.txt` file.
3. Click Save Profile.
4. Add one or more API keys: OpenAI or Claude.
5. Select the active LLM toggle and click Save API Settings.
6. Open any job description page in Chrome.
7. Use Analyze Match to get the ATS-style score and reasoning.
8. Use Tailored Resume to generate a grounded resume revision.
9. Use Cover Letter to generate a truthful cover letter.
10. Copy results or download the tailored resume as DOCX/PDF.

## Where To Configure LLM APIs

Configure keys in the Settings tab:

- OpenAI API key for `gpt-5.4`, with automatic fallback to smaller/older supported GPT models if your account does not have access.
- Claude API key for `claude-opus-4-6`, with automatic fallback to Sonnet or Haiku models if needed.

The provider toggle controls which LLM is used. API logic lives in `llm.js`, so models and endpoints can be changed there.

Claude direct browser access uses Anthropic's direct-browser header. In a production app, a small backend proxy is usually safer for CORS, usage controls, and key protection.

## Example API Request

OpenAI analysis request shape:

```json
{
  "model": "gpt-5.4",
  "instructions": "You are an expert ATS analyst...",
  "input": "CANDIDATE PROFILE:\n[candidate profile text]\n\n---\n\nJOB DESCRIPTION:\n[job description text]",
  "max_output_tokens": 1400,
  "text": {
    "format": { "type": "json_object" }
  }
}
```

Claude uses its native message format inside `llm.js`.

## Required Analysis JSON

The analysis prompt requires this strict JSON shape:

```json
{
  "match_score": 73,
  "summary": "The resume shows strong overlap with backend API and database responsibilities, but the job emphasizes cloud infrastructure and Kubernetes more than the resume supports.",
  "matching_points": [
    "Backend API development aligns with the role's core engineering responsibilities.",
    "Database experience maps to the job's data persistence requirements."
  ],
  "missing_points": [
    "Kubernetes is required by the job but is not supported by the resume.",
    "Cloud infrastructure ownership is not clearly demonstrated."
  ],
  "suggested_keywords": [
    "REST APIs",
    "PostgreSQL"
  ]
}
```

Score interpretation:

- 80-100: strong fit
- 60-79: moderate fit
- 40-59: partial fit
- Under 40: weak fit

## Mock Responses

To test UI without calling an LLM, temporarily replace `callProvider` in `llm.js` with a mock that returns:

```json
{
  "match_score": 68,
  "summary": "The candidate has moderate alignment with the role. The strongest overlap is in product-facing engineering work, while the largest gaps are in specific cloud tools and domain experience not present in the resume.",
  "matching_points": [
    "Relevant software delivery experience is present.",
    "The resume supports collaboration with cross-functional partners.",
    "Several technical keywords from the job are already present in the resume."
  ],
  "missing_points": [
    "The job asks for a tool that is not present in the resume.",
    "The job emphasizes a domain that the resume does not clearly show.",
    "The seniority expectations are only partially supported."
  ],
  "suggested_keywords": [
    "API design",
    "stakeholder collaboration",
    "automation"
  ]
}
```

For resume or cover letter generation, return any plain text string such as:

```text
[Candidate Name]

PROFESSIONAL SUMMARY
Grounded mock resume content for UI testing.
```

## Limitations

- PDF parsing is best-effort because PDFs do not expose text consistently without a full PDF library. If extraction is poor, paste the resume text manually.
- Legacy `.doc` parsing is best-effort. `.docx` or pasted text is more reliable.
- DOCX export generates a valid minimal OOXML document without advanced styling.
- PDF export creates a simple paginated text PDF.
- Direct API calls expose provider keys to the local browser extension context. A production SaaS version should use a backend proxy.
- Job extraction works from visible DOM content. Pages that lazy-load, hide content behind login gates, or render text in canvases may need manual retry.

## Future Improvements

- Add full `pdf.js` and Mammoth-powered parsing for stronger resume extraction.
- Add manual job-description paste override.
- Add job history and saved generations.
- Add streaming LLM responses.
- Add side-by-side diff between original and tailored resume.
- Add richer DOCX styling and multi-page PDF export.
- Add provider model selection.

## Final Verification Checklist

- Resume upload supports PDF, DOCX, DOC, and TXT with local best-effort extraction.
- Resume saving uses `chrome.storage.local`.
- Multi-LLM support includes OpenAI and Claude.
- LLM toggle controls the active provider.
- Job description extraction prioritizes visible job content, LinkedIn detail panels, and multi-column main content.
- Match score is requested dynamically across skills, tools, responsibilities, domain, seniority, and terminology.
- Tailored resume prompts forbid fabricated content and address gaps only when supported by the saved candidate profile.
- Cover letter prompts forbid fabricated content.
- Resume download supports DOCX and PDF.
- Popup starts on Analyze Match.
- Extension runs locally without npm dependencies.
