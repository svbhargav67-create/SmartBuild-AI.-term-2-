/**
 * Modular AI Layer contracts.
 * Supports English, Kannada, Hindi, Tamil, and Telugu with OpenAI-compatible backends.
 * Never holds API keys on the client.
 */
export type SupportedLanguageCode = 'en' | 'kn' | 'hi' | 'ta' | 'te';

export interface SupportedLanguage {
  code: SupportedLanguageCode;
  label: string;
  nativeLabel: string;
  speechLocale: string;
}

export const SUPPORTED_AI_LANGUAGES: SupportedLanguage[] = [
  { code: 'en', label: 'English', nativeLabel: 'English', speechLocale: 'en-IN' },
  { code: 'kn', label: 'Kannada', nativeLabel: 'ಕನ್ನಡ', speechLocale: 'kn-IN' },
  { code: 'hi', label: 'Hindi', nativeLabel: 'हिन्दी', speechLocale: 'hi-IN' },
  { code: 'ta', label: 'Tamil', nativeLabel: 'தமிழ்', speechLocale: 'ta-IN' },
  { code: 'te', label: 'Telugu', nativeLabel: 'తెలుగు', speechLocale: 'te-IN' },
];

export type ComplaintCategory =
  | 'plumbing'
  | 'electrical'
  | 'lift_elevator'
  | 'cleaning'
  | 'water_supply'
  | 'internet_wifi'
  | 'security'
  | 'other';

export type ComplaintPriority = 'low' | 'medium' | 'high' | 'emergency';

export interface AiComplaintDraft {
  category: ComplaintCategory;
  priority: ComplaintPriority;
  summary: string;
  unitReference: string | null;
  requiresConfirmation: true;
  confidenceNote: string;
}

export interface AiRequestContext {
  organizationId: string;
  buildingId: string;
  language: SupportedLanguageCode;
}
