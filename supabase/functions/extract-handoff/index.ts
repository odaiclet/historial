const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const fieldNames = [
  "nombre", "gestacional", "diagnostico", "vitales", "medicamentos",
  "laboratorio", "antecedentes", "plan", "notas",
] as const;

const fieldDescriptions = {
  nombre: "Nombre completo de la paciente y edad materna en años. No incluir cama, edad gestacional, diagnóstico ni antecedentes.",
  gestacional: "Edad gestacional expresada en semanas/días o tiempo transcurrido desde el parto. No incluir la edad materna.",
  diagnostico: "Diagnóstico o problema principal actual. No incluir antecedentes, signos vitales, medicamentos ni el plan.",
  vitales: "Signos vitales explícitos con valores, unidades y referencias temporales: PA/TA, FC, FR, temperatura y SpO2. No incluir laboratorios.",
  medicamentos: "Medicamentos actualmente activos con dosis, vía, frecuencia o velocidad de infusión. Excluir alergias, medicamentos suspendidos y órdenes solo planeadas.",
  laboratorio: "Laboratorio relevante más reciente con nombre, valor, unidad y fecha/hora cuando se mencionen. No incluir signos vitales.",
  antecedentes: "Antecedentes obstétricos, enfermedades preexistentes, alergias y cirugías previas. Excluir el diagnóstico del ingreso actual.",
  plan: "Órdenes del día, vigilancia, consultas, estudios o procedimientos pendientes y criterios de alta. Excluir eventos ya completados.",
  notas: "Contexto clínico o social explícito que no encaja en otro campo. No repetir información ya asignada.",
} as const;

const schema = {
  type: "object",
  additionalProperties: false,
  properties: Object.fromEntries(fieldNames.map((key) => [key, {
    description: fieldDescriptions[key],
    anyOf: [{ type: "string" }, { type: "null" }],
  }])),
  required: [...fieldNames],
};

const extractionInstructions = `Eres un extractor de entidades para pases clínicos de ginecología y obstetricia en español.

REGLAS OBLIGATORIAS
1. Extrae únicamente hechos explícitos del texto. No diagnostiques, no infieras, no calcules y no completes datos ausentes.
2. Usa null cuando un campo no fue mencionado. Nunca uses frases como "no mencionado" o "desconocido".
3. Cada hecho debe aparecer en un solo campo. Divide las oraciones mixtas y evita duplicaciones entre campos.
4. Conserva nombres, cifras, unidades, dosis, vías, frecuencias, fechas, referencias temporales y negaciones tal como fueron dictadas.
5. No confundas edad materna con edad gestacional: "28 años" pertenece a nombre; "32 semanas" pertenece a gestacional.
6. No confundas signos vitales con laboratorios: PA/TA, FC, FR, T y SpO2 pertenecen a vitales; hemoglobina, plaquetas y proteinuria pertenecen a laboratorio.
7. Medicamentos incluye solo tratamientos activos. Una alergia va en antecedentes; una orden futura va en plan.
8. Diagnóstico contiene el problema actual principal. Enfermedades previas y cirugías van en antecedentes.
9. Notas es solo para información residual útil y no debe repetir datos de otros campos.

EJEMPLO DE SEPARACIÓN
Entrada: "Carla Martínez de 28 años, 32 semanas, preeclampsia severa. PA 160/110. Plaquetas 98 mil ayer. Recibe labetalol 200 mg cada 8 horas. Cesárea previa. Vigilar PA cada 4 horas."
Resultado conceptual: nombre="Carla Martínez, 28 años"; gestacional="32 semanas"; diagnostico="Preeclampsia severa"; vitales="PA 160/110"; laboratorio="Plaquetas 98 mil (ayer)"; medicamentos="Labetalol 200 mg cada 8 horas"; antecedentes="Cesárea previa"; plan="Vigilar PA cada 4 horas"; notas=null.`;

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
              text: extractionInstructions,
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

