const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const fieldNames = [
  "nombre", "gestacional", "diagnostico", "vitales", "medicamentos",
  "laboratorio", "antecedentes", "plan", "notas",
] as const;

const nullableString = { anyOf: [{ type: "string" }, { type: "null" }] };
const schema = {
  type: "object",
  additionalProperties: false,
  properties: Object.fromEntries(fieldNames.map((key) => [key, nullableString])),
  required: [...fieldNames],
};

function responseJson(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (request.method !== "POST") return responseJson({ error: "Method not allowed" }, 405);

  try {
    const apiKey = Deno.env.get("OPENAI_API_KEY");
    if (!apiKey) return responseJson({ error: "Extractor is not configured" }, 503);

    const { transcript } = await request.json();
    if (typeof transcript !== "string" || !transcript.trim() || transcript.length > 12_000) {
      return responseJson({ error: "A transcript between 1 and 12000 characters is required" }, 400);
    }

    const modelResponse = await fetch("https://api.openai.com/v1/responses", {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: Deno.env.get("OPENAI_EXTRACTION_MODEL") || "gpt-4o-mini",
        input: [
          {
            role: "system",
            content: [{
              type: "input_text",
              text: "Extrae datos de un pase clínico obstétrico en español. Devuelve únicamente información explícita del texto. No diagnostiques, no calcules, no completes datos ausentes y conserva unidades, dosis, frecuencia y negaciones. Usa null cuando un campo no fue mencionado. En nombre incluye nombre y edad; en gestacional incluye edad gestacional o tiempo posparto.",
            }],
          },
          { role: "user", content: [{ type: "input_text", text: transcript.trim() }] },
        ],
        text: {
          format: {
            type: "json_schema",
            name: "clinical_handoff_extraction",
            strict: true,
            schema,
          },
        },
      }),
    });

    if (!modelResponse.ok) {
      console.error("OpenAI extraction failed", modelResponse.status, await modelResponse.text());
      return responseJson({ error: "Model extraction failed" }, 502);
    }

    const payload = await modelResponse.json();
    const outputText = payload.output_text
      || payload.output?.flatMap((item: { content?: Array<{ type?: string; text?: string }> }) => item.content || [])
        .find((item: { type?: string }) => item.type === "output_text")?.text;
    if (!outputText) return responseJson({ error: "Model returned no extraction" }, 502);

    const fields = JSON.parse(outputText);
    return responseJson({ fields });
  } catch (error) {
    console.error("extract-handoff failed", error);
    return responseJson({ error: "Extraction failed" }, 500);
  }
});
