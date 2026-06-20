const FIELD_LABELS = {
  nombre: "Nombre y edad",
  gestacional: "Edad gestacional / posparto",
  diagnostico: "Diagnóstico principal",
  vitales: "Signos vitales",
  medicamentos: "Medicamentos activos",
  laboratorio: "Último laboratorio relevante",
  antecedentes: "Antecedentes",
  plan: "Plan del día",
  notas: "Notas adicionales",
};

const STATUS_LABELS = { rojo: "Crítica", amarillo: "En vigilancia", verde: "Estable" };

function formatDateTime(value) {
  if (!value) return "No registrada";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "No registrada";
  return new Intl.DateTimeFormat("es", { dateStyle: "medium", timeStyle: "short" }).format(date);
}

export function patientSummaryText(patient) {
  return patient.brief?.trim() || "No hay un resumen disponible.";
}

export function patientDetailedText(patient) {
  const lines = [
    `Paciente: ${patient.fields.nombre || "Sin identificar"}`,
    `Cama / habitación: ${patient.bed || "Sin asignar"}`,
    `Estado: ${STATUS_LABELS[patient.urgency] || "Sin definir"}`,
    `Última visita: ${formatDateTime(patient.lastVisitedAt)}`,
    `Última actualización: ${formatDateTime(patient.updatedAt)}`,
    "",
    "Resumen de ronda",
    patientSummaryText(patient),
    "",
    "Detalle clínico",
  ];

  for (const [key, label] of Object.entries(FIELD_LABELS)) {
    lines.push(`${label}: ${patient.fields[key] || "No registrado"}`);
  }
  return lines.join("\n");
}

export async function buildPatientDocument(patient) {
  const { AlignmentType, Document, Footer, HeadingLevel, Paragraph, TextRun } = await import("docx");
  const navy = "3D405B";
  const coral = "E07A5F";
  const muted = "686A7A";
  const detailParagraphs = Object.entries(FIELD_LABELS).map(([key, label]) => new Paragraph({
    spacing: { after: 120, line: 300 },
    children: [
      new TextRun({ text: `${label}: `, bold: true, color: navy }),
      new TextRun({ text: patient.fields[key] || "No registrado", color: navy }),
    ],
  }));

  return new Document({
    creator: "Historial",
    title: `Resumen clínico — ${patient.fields.nombre || "Paciente"}`,
    description: "Resumen clínico exportado desde Historial",
    styles: {
      default: {
        document: { run: { font: "Calibri", size: 22, color: navy } },
        heading1: { run: { font: "Calibri", size: 30, bold: true, color: navy }, paragraph: { spacing: { before: 280, after: 140 } } },
      },
    },
    sections: [{
      properties: { page: { margin: { top: 1080, right: 1080, bottom: 1080, left: 1080 } } },
      footers: {
        default: new Footer({
          children: [new Paragraph({
            alignment: AlignmentType.CENTER,
            children: [new TextRun({ text: "Generado por Historial · Verificar contra el expediente clínico", color: muted, size: 18 })],
          })],
        }),
      },
      children: [
        new Paragraph({
          spacing: { after: 80 },
          children: [new TextRun({ text: "HISTORIAL · PASE DE GUARDIA", bold: true, color: coral, size: 19, characterSpacing: 35 })],
        }),
        new Paragraph({
          spacing: { after: 100 },
          children: [new TextRun({ text: patient.fields.nombre || "Paciente sin identificar", bold: true, color: navy, size: 38 })],
        }),
        new Paragraph({
          spacing: { after: 280 },
          children: [new TextRun({
            text: `Cama ${patient.bed || "sin asignar"}  ·  ${STATUS_LABELS[patient.urgency] || "Estado sin definir"}`,
            color: muted,
            size: 21,
          })],
        }),
        new Paragraph({
          spacing: { after: 80, line: 280 },
          children: [
            new TextRun({ text: "Última visita: ", bold: true }),
            new TextRun(formatDateTime(patient.lastVisitedAt)),
            new TextRun({ text: "    Última actualización: ", bold: true }),
            new TextRun(formatDateTime(patient.updatedAt)),
          ],
        }),
        new Paragraph({ text: "Resumen de ronda", heading: HeadingLevel.HEADING_1 }),
        new Paragraph({ spacing: { after: 180, line: 320 }, children: [new TextRun(patientSummaryText(patient))] }),
        new Paragraph({ text: "Detalle clínico", heading: HeadingLevel.HEADING_1 }),
        ...detailParagraphs,
      ],
    }],
  });
}

function safeFileName(value) {
  return (value || "paciente").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-zA-Z0-9]+/g, "-").replace(/^-|-$/g, "").toLowerCase();
}

export async function downloadPatientDocument(patient) {
  const { Packer } = await import("docx");
  const blob = await Packer.toBlob(await buildPatientDocument(patient));
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = `historial-${safeFileName(patient.fields.nombre)}-${safeFileName(patient.bed)}.docx`;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

