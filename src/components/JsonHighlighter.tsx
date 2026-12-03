import React, { useMemo } from "react";

interface JsonHighlighterProps {
  readonly text: string;
  readonly className?: string;
}

const JSON_TOKEN_REGEX =
  /("(\\u[a-zA-Z0-9]{4}|\\[^u]|[^\\"])*"(\s*:)?|\b(true|false|null)\b|-?\d+(?:\.\d*)?(?:[eE][+\-]?\d+)?)/g;

export const JsonHighlighter: React.FC<JsonHighlighterProps> = ({
  text,
  className = "",
}) => {
  const tokens = useMemo(() => {
    const trimmed = text.trim();
    if (!trimmed.startsWith("{") && !trimmed.startsWith("[")) {
      return null;
    }
    try {
      JSON.parse(trimmed);
    } catch {
      return null;
    }

    const parts: React.ReactNode[] = [];
    let lastIndex = 0;
    let keyCounter = 0;
    JSON_TOKEN_REGEX.lastIndex = 0;

    let match: RegExpExecArray | null;
    while ((match = JSON_TOKEN_REGEX.exec(text)) !== null) {
      if (match.index > lastIndex) {
        parts.push(
          <span
            key={`p_${keyCounter++}`}
            className="text-slate-600 dark:text-slate-400"
          >
            {text.slice(lastIndex, match.index)}
          </span>
        );
      }

      const token = match[0];
      let cls = "text-amber-600 dark:text-amber-300"; // number

      if (token.startsWith('"')) {
        if (token.endsWith(":")) {
          cls = "text-sky-600 dark:text-sky-400 font-medium";
        } else {
          cls = "text-emerald-600 dark:text-emerald-300";
        }
      } else if (token === "true" || token === "false") {
        cls = "text-purple-600 dark:text-purple-400 font-medium";
      } else if (token === "null") {
        cls = "text-rose-500 dark:text-rose-400 italic";
      }

      parts.push(
        <span key={`t_${keyCounter++}`} className={cls}>
          {token}
        </span>
      );
      lastIndex = match.index + token.length;
    }

    if (lastIndex < text.length) {
      parts.push(
        <span
          key={`e_${keyCounter++}`}
          className="text-slate-600 dark:text-slate-400"
        >
          {text.slice(lastIndex)}
        </span>
      );
    }

    return parts;
  }, [text]);

  return (
    <pre
      className={`rounded-lg border border-slate-300 dark:border-slate-800 bg-white dark:bg-slate-900/80 p-4 font-mono text-xs overflow-x-auto select-text whitespace-pre-wrap ${className}`}
    >
      {tokens ?? (
        <span className="text-emerald-600 dark:text-emerald-300">{text}</span>
      )}
    </pre>
  );
};
