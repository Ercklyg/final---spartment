// Arbitrary provider prose can echo keys, prompts or source data. Log only
// structured classifications and safe summaries of recognized error messages.
export function classifyAiError(error) {
  const message = String(error?.message || '');
  const providerReason = String(error?.providerReason || '');
  if (error?.code === 'FAILED_PRECONDITION') {
    if (/location|region|country/i.test(message)) return { failureCode: 'ai_location', message: 'Gemini does not allow generation from this server location or project tier.', retryModel: false };
    if (/billing|free tier|prepay|credit/i.test(message)) return { failureCode: 'ai_billing', message: 'Gemini requires a project billing or tier eligibility change.', retryModel: false };
    return { failureCode: 'ai_precondition', message: 'Gemini project or account prerequisites are not satisfied.', retryModel: false };
  }
  if ([401, 403].includes(error?.status) || /API_KEY|CREDENTIAL|ACCESS_DENIED/.test(providerReason) || /api key|credential|permission denied|reported as leaked/i.test(message)) {
    return { failureCode: 'ai_credentials', message: /expired/i.test(message) ? 'The Gemini API key has expired.' : 'Gemini rejected the API key or its access permissions.', retryModel: false };
  }
  if (error?.status === 429 || error?.code === 'RESOURCE_EXHAUSTED') return { failureCode: 'ai_quota', message: 'Gemini generation quota is exhausted.', retryModel: false };
  if (error?.status === 402) return { failureCode: 'ai_configuration', message: 'Gemini requires a billing configuration change.', retryModel: false };
  if (error?.status === 404 || (error?.status === 400 && /model|generationconfig|responsemimetype|temperature|maxoutputtokens/i.test(message))) {
    return { failureCode: 'ai_configuration', message: 'Gemini rejected the model or generation parameters.', retryModel: true };
  }
  if (error?.status === 400) return { failureCode: 'ai_configuration', message: 'Gemini rejected the generation request.', retryModel: false };
  if (['AbortError', 'TimeoutError'].includes(error?.name)) return { failureCode: 'ai_timeout', message: 'The Gemini request timed out.', retryModel: true };
  return { failureCode: 'ai_unavailable', message: 'Gemini is temporarily unavailable.', retryModel: true };
}

export function logAiError(error, model) {
  const result = classifyAiError(error);
  console.warn('[ai-recommendations] provider request failed', {
    model: /^gemini-[a-z0-9.-]{1,80}$/.test(model) ? model : '[invalid model name]',
    status: Number.isInteger(error?.status) ? error.status : null,
    code: /^[A-Z_]{1,64}$/.test(error?.code) ? error.code : null,
    providerReason: /^[A-Z_]{1,64}$/.test(error?.providerReason) ? error.providerReason : null,
    failureCode: result.failureCode,
    message: result.message,
  });
  return result;
}
