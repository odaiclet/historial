export const EXTRACTION_FIELD_KEYS = [
  "nombre", "gestacional", "diagnostico", "vitales", "medicamentos",
  "laboratorio", "antecedentes", "plan", "notas",
];

export const EMPTY_EXTRACTION_FIELDS = Object.fromEntries(EXTRACTION_FIELD_KEYS.map((key) => [key, null]));

const FIELD_MARKERS = [
  ["nombre", /\b(?:nombre y edad|nombre|paciente)\b/giu],
  ["gestacional", /\bedad gestacional(?:\s*\/\s*(?:posparto|postparto))?\b/giu],
  ["diagnostico", /\b(?:diagn[oó]stico principal|diagn[oó]stico)\b/giu],
  ["vitales", /\b(?:signos vitales|vitales)\b/giu],
  ["medicamentos", /\b(?:medicamentos activos|medicaci[oó]n activa|medicamentos|medicaci[oó]n|tratamiento)\b/giu],
  ["laboratorio", /(?:\bultimo laboratorio\b|último laboratorio\b|\bresultados? de laboratorio\b|\blaboratorios?\b|\blaboratorio\b)/giu],
  ["antecedentes", /\bantecedentes?\b/giu],
  ["plan", /\b(?:plan del d[ií]a|plan)\b/giu],
  ["notas", /\b(?:notas adicionales|nota adicional|notas|observaciones)\b/giu],
];

function cleanValue(value) {
  const cleaned = value
    ?.replace(/^[\s:;,.-]+|[\s:;,.-]+$/g, "")
    .replace(/^(?:es|tiene|presenta|son|incluye|con)\s+/i, "")
    .replace(/\s+/g, " ")
    .trim();
  return cleaned || null;
}

function collectMarkers(text) {
  return FIELD_MARKERS.flatMap(([key, expression]) => {
    expression.lastIndex = 0;
    return [...text.matchAll(expression)].map((match) => ({ key, start: match.index, end: match.index + match[0].length }));
  }).sort((a, b) => a.start - b.start || b.end - a.end);
}

function inferUnlabelledFields(text, fields) {
  const result = { ...fields };
  if (!result.nombre) {
    result.nombre = cleanValue(text.match(/\b(?:paciente\s+)?([\p{L}][\p{L}\s.'’-]{1,80}?\s+de\s+\d{1,3}\s+a[nñ]os)\b/iu)?.[1]);
  }
  if (!result.gestacional) {
    result.gestacional = cleanValue(text.match(/\b(\d{1,2}\s+semanas?(?:\s+(?:de\s+)?gestaci[oó]n)?|\d{1,2}\s+d[ií]as?\s+(?:de\s+)?(?:posparto|postparto))\b/iu)?.[1]);
  }
  if (!result.vitales) {
    const measurements = [...text.matchAll(/\b(?:PA|TA|FC|FR|SpO2|T)\s*[:=]?\s*\d+(?:[.,]\d+)?(?:\s*\/\s*\d+)?(?:\s*%|\s*°?C|\s*lpm|\s*mmHg)?/giu)].map((match) => match[0]);
    if (measurements.length) result.vitales = measurements.join(", ");
  }
  return result;
}

export function localExtract(text) {
  const clean = text.replace(/\s+/g, " ").trim();
  if (!clean) return { ...EMPTY_EXTRACTION_FIELDS };

  const fields = { ...EMPTY_EXTRACTION_FIELDS };
  const markers = collectMarkers(clean).filter((marker, index, all) => index === 0 || marker.start !== all[index - 1].start);

  markers.forEach((marker, index) => {
    const next = markers[index + 1];
    const value = cleanValue(clean.slice(marker.end, next?.start ?? clean.length));
    if (value && !fields[marker.key]) fields[marker.key] = value;
  });

  return inferUnlabelledFields(clean, fields);
}
