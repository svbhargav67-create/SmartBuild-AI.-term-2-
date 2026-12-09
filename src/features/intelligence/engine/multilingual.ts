import type { ComplaintCategory, SupportedLanguageCode } from '../../../types/ai.ts';

export interface LanguageDetectionResult {
  detectedLanguage: SupportedLanguageCode;
  declaredLanguage: SupportedLanguageCode;
  scriptMatched: 'latin' | 'kannada' | 'devanagari' | 'tamil' | 'telugu' | 'mixed';
  confidence: number;
  originalTextPreserved: string;
  translationAvailable: boolean;
  fallbackNotice: string;
}

const SCRIPT_RANGES: Array<{
  lang: SupportedLanguageCode;
  script: 'kannada' | 'devanagari' | 'tamil' | 'telugu';
  regex: RegExp;
}> = [
  { lang: 'kn', script: 'kannada', regex: /[\u0C80-\u0CFF]/g },
  { lang: 'hi', script: 'devanagari', regex: /[\u0900-\u097F]/g },
  { lang: 'ta', script: 'tamil', regex: /[\u0B80-\u0BFF]/g },
  { lang: 'te', script: 'telugu', regex: /[\u0C00-\u0C7F]/g },
];

/**
 * Deterministic multilingual keyword hints (native scripts + common transliterations)
 * for Kannada, Hindi, Tamil, and Telugu.
 * Used strictly as local deterministic keyword matching — never misrepresented as AI translation.
 */
export const MULTILINGUAL_CATEGORY_KEYWORDS: Record<
  Exclude<ComplaintCategory, 'other'>,
  readonly string[]
> = {
  plumbing: [
    // Kannada
    'ನೀರು ಸೋರಿಕೆ', 'ಪೈಪ್', 'ನಲ್ಲಿ', 'ಕೊಳವೆ', 'neeru sorike',
    // Hindi
    'पाइप', 'लीकेज', 'नल', 'टपक', 'pani leak', 'nal kharab',
    // Tamil
    'குழாய்', 'கசிவு', 'தண்ணீர் கசிவு', 'kuzhai',
    // Telugu
    'పైపు', 'లీకేజ్', 'నల్లా', 'నీరు కారుతోంది',
  ],
  electrical: [
    // Kannada
    'ವಿದ್ಯುತ್', 'ಕರೆಂಟ್', 'ಲೈಟ್', 'ಫ್ಯಾನ್', 'ಶಾರ್ಟ್ ಸರ್ಕ್ಯೂಟ್', 'current illa',
    // Hindi
    'बिजली', 'लाइट', 'पंखा', 'शॉर्ट सर्किट', 'bijli', 'light nahi',
    // Tamil
    'மின்சாரம்', 'விளக்கு', 'மின்விசிறி', 'minsaram', 'current illa',
    // Telugu
    'కరెంట్', 'విద్యుత్', 'లైట్', 'ఫ్యాన్', 'current ledu',
  ],
  water_supply: [
    // Kannada
    'ನೀರು ಇಲ್ಲ', 'ನೀರಿನ ಪೂರೈಕೆ', 'ಟ್ಯಾಂಕ್', 'ಮೋಟಾರ್', 'neeru illa',
    // Hindi
    'पानी नहीं', 'टंकी', 'मोटर', 'पानी की सप्लाई', 'pani nahi',
    // Tamil
    'தண்ணீர் இல்லை', 'தொட்டி', 'மோட்டார்', 'thanneer illai',
    // Telugu
    'నీరు లేదు', 'నీళ్ళు లేవు', 'ట్యాంక్', 'మోటార్', 'neellu levu',
  ],
  lift_elevator: [
    // Kannada
    'ಲಿಫ್ಟ್', 'ಎಲಿವೇಟರ್',
    // Hindi
    'लिफ्ट', 'एलिवेटर',
    // Tamil
    'லிப்ட்', 'மின்தூக்கி',
    // Telugu
    'లిఫ్ట్', 'ఎలివేటర్',
  ],
  cleaning: [
    // Kannada
    'ಸ್ವಚ್ಛತೆ', 'ಕಸ', 'ಕೊಳಕು', 'kasa',
    // Hindi
    'सफाई', 'कचरा', 'गंदगी', 'safai', 'kachra',
    // Tamil
    'சுத்தம்', 'குப்பை', 'kuppai',
    // Telugu
    'శుభ్రత', 'చెత్త', 'chetta',
  ],
  internet_wifi: [
    // Kannada
    'ವೈಫೈ', 'ಇಂಟರ್ನೆಟ್', 'ನೆಟ್‌ವರ್ಕ್',
    // Hindi
    'वाईफाई', 'इंटरनेट', 'नेटवर्क',
    // Tamil
    'வைஃபை', 'இணையம்',
    // Telugu
    'వైఫై', 'ఇంటర్నెట్',
  ],
  security: [
    // Kannada
    'ಭದ್ರತೆ', 'ಸಿಸಿಟಿವಿ', 'ಗೇಟ್', 'ಕಳ್ಳತನ',
    // Hindi
    'सुरक्षा', 'सीसीटीवी', 'गेट', 'चोरी',
    // Tamil
    'பாதுகாப்பு', 'சிசிடிவி', 'கேட்',
    // Telugu
    'భద్రత', 'సిసిటివి', 'గేట్',
  ],
};

/**
 * Identifies the primary script/language of complaint text deterministically
 * while always preserving the original complaint text verbatim.
 *
 * Honest fallback guarantee: never claims AI translation when no translation
 * provider is configured.
 */
export function detectComplaintLanguage(
  rawText: string,
  declaredLanguage: SupportedLanguageCode
): LanguageDetectionResult {
  const originalTextPreserved = rawText;
  const counts: Array<{
    lang: SupportedLanguageCode;
    script: 'kannada' | 'devanagari' | 'tamil' | 'telugu';
    count: number;
  }> = [];

  for (const entry of SCRIPT_RANGES) {
    const matches = rawText.match(entry.regex);
    if (matches && matches.length > 0) {
      counts.push({ lang: entry.lang, script: entry.script, count: matches.length });
    }
  }

  const latinMatches = rawText.match(/[A-Za-z]/g);
  const latinCount = latinMatches ? latinMatches.length : 0;

  counts.sort((a, b) => b.count - a.count);

  if (counts.length > 0 && counts[0].count >= Math.max(2, Math.floor(latinCount * 0.25))) {
    const top = counts[0];
    const isMixed = counts.length > 1 || latinCount > top.count;
    return {
      detectedLanguage: top.lang,
      declaredLanguage,
      scriptMatched: isMixed ? 'mixed' : top.script,
      confidence: isMixed ? 0.72 : 0.92,
      originalTextPreserved,
      translationAvailable: false,
      fallbackNotice:
        'No external translation provider is configured. Original text is preserved verbatim and evaluated with local deterministic multilingual keyword rules.',
    };
  }

  return {
    detectedLanguage: latinCount > 0 ? 'en' : declaredLanguage,
    declaredLanguage,
    scriptMatched: 'latin',
    confidence: latinCount > 0 ? 0.85 : 0.5,
    originalTextPreserved,
    translationAvailable: false,
    fallbackNotice:
      'No external translation provider is configured. Original text is preserved verbatim and evaluated locally.',
  };
}

/**
 * Deterministic extractive summary (first concise clause capped at 140 chars).
 * Never fabricates details not present in the original complaint text.
 */
export function summarizeComplaintDeterministically(
  rawText: string,
  categoryLabel: string,
  area?: string
): string {
  const clean = rawText.replace(/\s+/g, ' ').trim();
  const clipped = clean.length > 120 ? `${clean.slice(0, 117).trim()}...` : clean;
  const loc = area?.trim() ? ` [${area.trim()}]` : '';
  return `${categoryLabel}${loc}: ${clipped}`;
}
