const REDACTED = '[REDACTED]';

const credential =
  /((?:(?<![\w.-])["']?[\w.-]{0,100}(?:token|password|passwd|secret|api[_-]?key|access[_-]?key|private[_-]?key|credential|_auth)[\w.-]{0,100}["']?[\t ]*[:=][\t ]*|--(?:password|token|secret|api-key)[\t ]+))(?:"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|[^\s,;]+)/gi;

export function redactSecrets(log: string): string {
  return log
    .replace(
      /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z0-9 ]*PRIVATE KEY-----|$)/g,
      REDACTED,
    )
    .replace(/(\b[a-z][a-z0-9+.-]*:\/\/)[^\s/@]+@/gi, `$1${REDACTED}@`)
    .replace(/\b(Bearer|Basic)[\t ]+[A-Za-z0-9._~+/=-]+/gi, `$1 ${REDACTED}`)
    .replace(/(\bauthorization["']?[\t ]*:[\t ]*token[\t ]+)[A-Za-z0-9._~+/=-]+/gi, `$1${REDACTED}`)
    .replace(credential, `$1${REDACTED}`)
    .replace(
      /\b(?:gh[pousr]_[A-Za-z0-9_]+|github_pat_[A-Za-z0-9_]+|(?:AKIA|ASIA)[A-Z0-9]{16}|npm_[A-Za-z0-9]{36,}|glpat-[\w-]+|xox[baprs]-[\w-]+|sk-[\w-]{16,}|eyJ[\w-]+\.eyJ[\w-]+\.[\w-]+)/g,
      REDACTED,
    );
}
