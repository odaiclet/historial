import { hasSupabaseConfig, supabase } from "./lib/supabase.js";
import { EMPTY_EXTRACTION_FIELDS, EXTRACTION_FIELD_KEYS, localExtract } from "./localExtraction.js";

function normalizeFields(value) {
  return Object.fromEntries(EXTRACTION_FIELD_KEYS.map((key) => {
    const field = value?.[key];
    return [key, typeof field === "string" && field.trim() ? field.trim() : null];
  }));
}

export async function extractHandoff(transcript) {
  if (hasSupabaseConfig) {
    try {
      const { data, error } = await supabase.functions.invoke("extract-handoff", { body: { transcript } });
      if (error) throw error;
      return { fields: normalizeFields(data?.fields || EMPTY_EXTRACTION_FIELDS), source: "model" };
    } catch (error) {
      console.warn("Model extraction unavailable; using on-device parser.", error);
    }
  }

  return { fields: localExtract(transcript), source: "local" };
}
