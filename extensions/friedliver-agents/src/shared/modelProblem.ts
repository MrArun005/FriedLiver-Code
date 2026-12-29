/** The model an agent says this account can't use, from its error or its reply. */
export function modelProblem(text: string): { model: string; outdated: boolean } | undefined {
  const m = /\bThe '([^']{1,80})' model (is not supported|requires a newer version)/i.exec(text);
  return m ? { model: m[1], outdated: /newer version/i.test(m[2]) } : undefined;
}
