export const loadAiRecommendations = (client, month, period = 'Monthly', force = false) =>
  client.post('/analytics/recommendations', { month, period, force });

// Memory only: never persist tenant names/financial insights to localStorage.
// api.js clears this cache when signing in/out or switching accounts.
const previews = new Map();
const previewKey = (month, period) => month + '|' + period;
export const hasRecommendationEvidence = item => item?.evidenceVersion === 1 && typeof item.subject === 'string' && typeof item.evidence === 'string';
export const getRecommendationPreview = (month, period = 'Monthly') => previews.get(previewKey(month, period)) || null;
export function saveRecommendationPreview(month, result, period = 'Monthly') {
  previews.set(previewKey(month, period), { ...result, items: (result.items || []).filter(hasRecommendationEvidence), cached: true });
}
export const clearRecommendationPreviews = () => previews.clear();

export function formatInsightDate(value) {
  if (!value || !Number.isFinite(Date.parse(value))) return null;
  const date = new Date(value);
  const day = new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Manila', month: 'long', day: 'numeric', year: 'numeric' }).format(date);
  const time = new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Manila', hour: 'numeric', minute: '2-digit', hour12: true }).format(date);
  return `${day} at ${time} (Philippine time)`;
}

export function recommendationFallbackMessage({ reason, failureCode, updatedAt, hasItems }) {
  const messages = {
    ai_location: 'Gemini rejected the backend server location or project tier. Review Google AI project eligibility and the backend hosting region.',
    ai_billing: 'Gemini requires a billing or tier change on the Google AI project. Review its billing status in Google AI Studio.',
    ai_precondition: 'Gemini project or account requirements are not satisfied. Review project eligibility and billing status in Google AI Studio.',
    ai_credentials: 'Gemini rejected the backend API key or its permissions. Check GEMINI_API_KEY in Render and redeploy.',
    ai_configuration: 'AI generation is not configured correctly. Check the backend AI settings and Render logs.',
    ai_quota: 'AI usage limit reached.',
    ai_timeout: 'AI generation timed out. Please try again.',
    ai_storage: 'Saved insights could not be loaded or updated. Check the backend database connection and Render logs.',
    ai_records: 'Current reporting records could not be checked. Please try again.',
    network: 'Unable to reach the insights service. Check your connection and try again.',
    timeout: 'The insights request timed out. Please try again.',
  };
  const lead = messages[failureCode] || (reason === 'quota' ? 'AI usage limit reached.' : 'AI insights are temporarily unavailable.');
  if (!hasItems && failureCode === 'ai_storage') return lead;
  if (!hasItems && failureCode === 'ai_records') return `${lead} Recommendations will appear once their supporting records can be verified.`;
  if (!hasItems) return `${lead} No previous AI recommendations are saved for this report yet.`;
  const generatedAt = formatInsightDate(updatedAt);
  return generatedAt
    ? `${lead} Showing the last generated recommendations from ${generatedAt}.`
    : `${lead} Showing the last saved recommendations. Their generation time is unavailable.`;
}
