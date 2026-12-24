const SENSITIVE_PATTERNS: RegExp[] = [
  /(?:password|passwd|pwd)\s*[=:]\s*[^\s,;，；]+/gi,
  /(?:api_key|apikey|token|secret|access_key)\s*[=:]\s*[^\s,;，；]+/gi,
  /bearer\s+[^\s,;，；]+/gi,
  /[A-Za-z0-9+/]{32,}/g,
];

export function scanSensitive(text: string): { text: string; hitCount: number } {
  let cleaned = text;
  let hitCount = 0;
  for (const pattern of SENSITIVE_PATTERNS) {
    cleaned = cleaned.replace(pattern, () => {
      hitCount += 1;
      return '[REDACTED]';
    });
  }
  return { text: cleaned, hitCount };
}
