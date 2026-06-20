import { useEffect, useMemo, useRef, useState } from "react";
import { useAuth } from "./AuthProvider.jsx";
import { downloadPatientDocument, patientDetailedText, patientSummaryText } from "./patientExport.js";
import { loadProfile, saveProfile } from "./profileRepository.js";
import {
  Activity, AlertTriangle, BedSingle, CheckCircle2, ChevronDown, ChevronUp, Clock3,
  Clipboard, ClipboardCheck, DoorOpen, Download, Eye, HeartPulse, Mic, Pause, Pencil, Play, Plus, RotateCcw, Search, SlidersHorizontal, Square, Stethoscope, Trash2, Volume2,
} from "lucide-react";

const FIELD_LABELS = {
  nombre: "Nombre y edad", gestacional: "Edad gestacional / posparto",
  diagnostico: "Diagnóstico principal", vitales: "Signos vitales",
  medicamentos: "Medicamentos activos", laboratorio: "Último laboratorio",
  antecedentes: "Antecedentes", plan: "Plan del día", notas: "Notas adicionales",
};

const EMPTY_FIELDS = Object.fromEntries(Object.keys(FIELD_LABELS).map((key) => [key, null]));
const FIELD_PLACEHOLDERS = {
  nombre: "Ej. Carla Martínez, 28 años",
  gestacional: "Ej. 32 semanas o 2 días posparto",
  diagnostico: "Ej. Preeclampsia severa",
  vitales: "Ej. PA 160/110, FC 92, SpO2 98%",
  medicamentos: "Nombre, dosis, vía y frecuencia",
  laboratorio: "Estudio, resultado, unidad y fecha",
  antecedentes: "Alergias, cirugías y antecedentes obstétricos",
  plan: "Monitoreo, consultas y pendientes del día",
  notas: "Contexto adicional que no encaja arriba",
};
const URGENCY = {
  rojo: { label: "Crítica", bg: "#fff0ef", color: "#8f302c", dot: "#e15c55" },
  amarillo: { label: "En vigilancia", bg: "#fff5dd", color: "#76520d", dot: "#e9aa36" },
  verde: { label: "Estable", bg: "#eaf5ed", color: "#286044", dot: "#65a779" },
};

function formatLastUpdate(value, now = Date.now()) {
  const timestamp = new Date(value).getTime();
  if (!Number.isFinite(timestamp)) return "Hora desconocida";
  const seconds = Math.max(0, Math.floor((now - timestamp) / 1000));
  if (seconds < 45) return "Actualizado ahora";
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `Actualizado hace ${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `Actualizado hace ${hours} h`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `Actualizado hace ${days} d`;
  return `Actualizado ${new Intl.DateTimeFormat("es", { day: "numeric", month: "short" }).format(timestamp)}`;
}

const seedPatients = [
  { id: 1, bed: "7B", fields: { nombre: "Carla Martínez, 28 años", gestacional: "32 semanas", diagnostico: "Preeclampsia severa", vitales: "PA 160/110, FC 92, T 37.1, SpO2 98%", medicamentos: "Labetalol 200 mg c/8h, MgSO4 1 g/h IV", laboratorio: "Proteinuria 24h: 3.2 g (ayer), PLT 98k", antecedentes: "G2P1, sin alergias, cesárea anterior 2021", plan: "Monitoreo PA c/4h, evaluación neonatología hoy", notas: "Familia presente, muy ansiosa." }, brief: "Paciente 7B — Carla Martínez, 28 años, 32 semanas. Preeclampsia severa con PA 160/110 y plaquetas en descenso. Mantiene labetalol y MgSO4. Plan: monitoreo de PA cada 4 horas y evaluación por neonatología hoy.", urgency: "rojo", updatedAt: new Date().toISOString() },
  { id: 2, bed: "3A", fields: { nombre: "Luisa Pérez, 24 años", gestacional: "38 semanas", diagnostico: "Trabajo de parto activo", vitales: "PA 118/72, FC 88, T 36.9, SpO2 99%", medicamentos: "Oxitocina 2 mU/min IV", laboratorio: "Hemograma normal (esta mañana)", antecedentes: "G1P0, sin antecedentes relevantes", plan: "Vigilar progresión, preparar para parto vaginal", notas: null }, brief: "Paciente 3A — Luisa Pérez, 24 años, 38 semanas. Trabajo de parto activo, primigesta, con signos vitales estables. Oxitocina en progresión. Plan: vigilar dilatación y preparar sala de parto.", urgency: "amarillo", updatedAt: new Date().toISOString() },
  { id: 3, bed: "12", fields: { nombre: "Ana González, 31 años", gestacional: "2 días posparto", diagnostico: "Posparto vaginal sin complicaciones", vitales: "PA 112/70, FC 78, T 36.8, SpO2 99%", medicamentos: "Ibuprofeno 400 mg c/8h, hierro oral", laboratorio: "Hb 10.2 g/dL (ayer)", antecedentes: "G3P3", plan: "Alta mañana si continúa estable", notas: "Lactancia establecida." }, brief: "Paciente 12 — Ana González, 31 años, segundo día posparto. Evolución favorable, afebril y con Hb 10.2. Plan: alta mañana si continúa estable y reforzar lactancia.", urgency: "verde", updatedAt: new Date().toISOString() },
];

function readPatients() {
  try { return JSON.parse(localStorage.getItem("historial-patients")) || seedPatients; }
  catch { return seedPatients; }
}

function readShiftStart() {
  const stored = localStorage.getItem("historial-shift-start");
  const parsed = stored ? new Date(stored).getTime() : NaN;
  if (Number.isFinite(parsed)) return new Date(parsed).toISOString();
  const started = new Date().toISOString();
  localStorage.setItem("historial-shift-start", started);
  return started;
}

function makeBrief(fields, bed) {
  const who = fields.nombre || "Paciente sin identificar";
  const stage = fields.gestacional ? `, ${fields.gestacional}` : "";
  const diagnosis = fields.diagnostico ? ` ${fields.diagnostico}.` : " Diagnóstico pendiente.";
  const vitals = fields.vitales ? ` Signos vitales: ${fields.vitales}.` : "";
  const plan = fields.plan ? ` Plan: ${fields.plan}.` : "";
  return `Paciente ${bed || "sin cama"} — ${who}${stage}.${diagnosis}${vitals}${plan}`.replace(/\.\./g, ".");
}

function inferUrgency(fields) {
  const data = Object.values(fields).filter(Boolean).join(" ").toLowerCase();
  if (/160\s*\/\s*110|convul|hemorrag|inestable|severa|shock/.test(data)) return "rojo";
  if (/vigilar|trabajo de parto|oxitocina|hipertens|plaquetas/.test(data)) return "amarillo";
  return "verde";
}

async function copyToClipboard(text) {
  if (navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return;
    } catch {
      // Some embedded browsers expose the Clipboard API but deny it. Fall back
      // to the selection-based copy path so the resident can still copy text.
    }
  }
  const textarea = document.createElement("textarea");
  textarea.value = text;
  textarea.style.position = "fixed";
  textarea.style.opacity = "0";
  document.body.appendChild(textarea);
  textarea.select();
  const copied = document.execCommand("copy");
  textarea.remove();
  if (!copied) throw new Error("No se pudo copiar");
}

function PatientCard({ patient, onEdit, onDelete, onAction, onRecordVisit, now }) {
  const [expanded, setExpanded] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [speechPaused, setSpeechPaused] = useState(false);
  const [swipeOffset, setSwipeOffset] = useState(0);
  const [copyState, setCopyState] = useState("");
  const [exporting, setExporting] = useState(false);
  const dragRef = useRef(null);
  const suppressClickUntilRef = useRef(0);
  const config = URGENCY[patient.urgency] || URGENCY.amarillo;
  const exactUpdate = new Intl.DateTimeFormat("es", { dateStyle: "medium", timeStyle: "short" }).format(new Date(patient.updatedAt));
  const speak = () => {
    if (!patient.brief || !("speechSynthesis" in window)) return;
    speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(patient.brief);
    const spanishVoices = speechSynthesis.getVoices().filter((voice) => voice.lang.toLowerCase().startsWith("es"));
    utterance.voice = spanishVoices.find((voice) => voice.lang.toLowerCase() === "es-ve")
      || spanishVoices.find((voice) => voice.lang.toLowerCase() === "es-419")
      || spanishVoices.find((voice) => voice.lang.toLowerCase() === "es-es")
      || spanishVoices[0]
      || null;
    utterance.lang = utterance.voice?.lang || "es-VE";
    utterance.rate = .72;
    utterance.pitch = 1.08;
    utterance.volume = 1;
    utterance.onstart = () => { setSpeaking(true); setSpeechPaused(false); };
    utterance.onpause = () => setSpeechPaused(true);
    utterance.onresume = () => setSpeechPaused(false);
    utterance.onend = () => { setSpeaking(false); setSpeechPaused(false); };
    utterance.onerror = () => { setSpeaking(false); setSpeechPaused(false); };
    setSpeaking(true);
    setSpeechPaused(false);
    speechSynthesis.speak(utterance);
  };
  const toggleSpeechPause = () => {
    if (!speaking) return;
    if (speechPaused) speechSynthesis.resume();
    else speechSynthesis.pause();
  };

  function startSwipe(event) {
    if (event.button !== undefined && event.button !== 0) return;
    if (event.target.closest("[data-no-swipe]")) return;
    dragRef.current = { startX: event.clientX, startY: event.clientY, origin: swipeOffset, offset: swipeOffset, horizontal: false };
    event.currentTarget.setPointerCapture?.(event.pointerId);
  }
  function moveSwipe(event) {
    const drag = dragRef.current;
    if (!drag) return;
    const dx = event.clientX - drag.startX;
    const dy = event.clientY - drag.startY;
    if (!drag.horizontal && Math.abs(dx) > 8 && Math.abs(dx) > Math.abs(dy)) drag.horizontal = true;
    if (!drag.horizontal) return;
    event.preventDefault();
    drag.offset = Math.max(-156, Math.min(0, drag.origin + dx));
    setSwipeOffset(drag.offset);
  }
  function endSwipe() {
    const drag = dragRef.current;
    if (!drag) return;
    if (drag.horizontal) {
      suppressClickUntilRef.current = Date.now() + 300;
      setSwipeOffset(drag.offset < -58 ? -148 : 0);
    }
    dragRef.current = null;
  }
  function toggleExpanded() {
    if (Date.now() < suppressClickUntilRef.current) return;
    if (swipeOffset) { setSwipeOffset(0); return; }
    setExpanded((value) => !value);
  }
  function triggerAction(type) {
    suppressClickUntilRef.current = 0;
    setSwipeOffset(0);
    onAction(type, patient);
  }
  function toggleFromChevron(event) {
    event.stopPropagation();
    suppressClickUntilRef.current = 0;
    setSwipeOffset(0);
    setExpanded((value) => !value);
  }
  async function copyPatient(kind) {
    try {
      await copyToClipboard(kind === "summary" ? patientSummaryText(patient) : patientDetailedText(patient));
      setCopyState(kind);
      window.setTimeout(() => setCopyState(""), 1800);
    } catch {
      window.alert("No se pudo copiar el contenido. Revisa los permisos del navegador.");
    }
  }
  async function exportDocument() {
    try {
      setExporting(true);
      await downloadPatientDocument(patient);
    } catch (error) {
      console.error("Patient export failed", error);
      window.alert("No se pudo crear el documento de Word.");
    } finally {
      setExporting(false);
    }
  }

  const actionsOpen = swipeOffset < -20;
  return <div className="swipe-shell">
    <div className="swipe-actions" aria-hidden={!actionsOpen}>
      <button className="swipe-action status-action" aria-label="Estado" tabIndex={actionsOpen ? 0 : -1} onClick={() => triggerAction("status")}><Activity size={18} /><span>Estado</span></button>
      <button className="swipe-action discharge-action" aria-label="Dar de alta" tabIndex={actionsOpen ? 0 : -1} onClick={() => triggerAction("discharge")}><DoorOpen size={18} /><span>Dar de alta</span></button>
    </div>
    <article
      className={`patient-card ${dragRef.current?.horizontal ? "is-dragging" : ""}`}
      style={{ transform: `translateX(${swipeOffset}px)` }}
    >
    <div className="patient-card__header" onPointerDown={startSwipe} onPointerMove={moveSwipe} onPointerUp={endSwipe} onPointerCancel={endSwipe}>
      <button className="patient-card__summary" onClick={toggleExpanded} onKeyDown={(event) => { if (event.key === "ArrowLeft") setSwipeOffset(-148); if (event.key === "ArrowRight") setSwipeOffset(0); }} aria-expanded={expanded} aria-label={`${patient.bed || "Sin cama"} ${patient.fields.nombre || "Sin nombre"}. ${config.label}. ${patient.fields.diagnostico || "Sin diagnóstico"}. ${formatLastUpdate(patient.updatedAt, now)}. Desliza a la izquierda para acciones.`}>
        <span className="bed"><BedSingle size={15} strokeWidth={2.2} /><span>{patient.bed || "—"}</span></span>
        <span className="patient-main">
          <span className="patient-name-row"><span className="patient-name">{patient.fields.nombre || "Sin nombre"}</span><span className="pill" style={{ background: config.bg, color: config.color }}>{config.label}</span></span>
          <span className="diagnosis">{patient.fields.diagnostico || "Sin diagnóstico"}</span>
          <span className="last-update" title={exactUpdate} aria-label={`${formatLastUpdate(patient.updatedAt, now)}. ${exactUpdate}`}><Clock3 size={11} />{formatLastUpdate(patient.updatedAt, now)}</span>
        </span>
      </button>
      <button className="chevron" data-no-swipe onPointerDown={(event) => event.stopPropagation()} onClick={toggleFromChevron} aria-expanded={expanded} aria-label={`${expanded ? "Contraer" : "Expandir"} detalles de ${patient.fields.nombre || "paciente"}`}>{expanded ? <ChevronUp size={18} /> : <ChevronDown size={18} />}</button>
    </div>
    {expanded && <div className="patient-details">
      {patient.brief && <p className="brief">{patient.brief}</p>}
      {Object.entries(FIELD_LABELS).map(([key, label]) => patient.fields[key] ? <div className="field-row" key={key}><span className="field-label">{label}</span><span>{patient.fields[key]}</span></div> : null)}
      <div className="visit-panel"><span className="visit-icon"><Stethoscope size={17} /></span><span><strong>Última visita</strong><small>{patient.lastVisitedAt ? new Intl.DateTimeFormat("es", { dateStyle: "medium", timeStyle: "short" }).format(new Date(patient.lastVisitedAt)) : "Aún no se ha registrado"}</small></span><button className="visit-button" onClick={() => onRecordVisit(patient.id)}>{patient.lastVisitedAt ? "Actualizar" : "Registrar visita"}</button></div>
      <div className="card-actions">
        <button className="secondary-button button-with-icon" onClick={speak}><Volume2 size={14} />{speaking ? "Leyendo…" : "Leer resumen"}</button>
        <button className="secondary-button button-with-icon" disabled={!speaking} onClick={toggleSpeechPause}>{speechPaused ? <Play size={14} /> : <Pause size={14} />}{speechPaused ? "Continuar" : "Pausar"}</button>
        <button className="secondary-button button-with-icon" onClick={() => copyPatient("summary")}>{copyState === "summary" ? <ClipboardCheck size={14} /> : <Clipboard size={14} />}{copyState === "summary" ? "Copiado" : "Copiar resumen"}</button>
        <button className="secondary-button button-with-icon" onClick={() => copyPatient("details")}>{copyState === "details" ? <ClipboardCheck size={14} /> : <Clipboard size={14} />}{copyState === "details" ? "Copiado" : "Copiar detalle"}</button>
        <button className="secondary-button button-with-icon" disabled={exporting} onClick={exportDocument}><Download size={14} />{exporting ? "Creando…" : "Descargar Word"}</button>
        <button className="secondary-button button-with-icon" onClick={() => onEdit(patient)}><Pencil size={14} />Editar</button>
        <button className="danger-button button-with-icon" onClick={() => onDelete(patient.id)}><Trash2 size={14} />Eliminar</button>
      </div>
    </div>}
    </article>
  </div>;
}

function IntakeModal({ editingPatient, onClose, onSave }) {
  const [fields, setFields] = useState(editingPatient?.fields || { ...EMPTY_FIELDS });
  const [bed, setBed] = useState(editingPatient?.bed || "");
  const [recordingField, setRecordingField] = useState(null);
  const [notice, setNotice] = useState("");
  const recognition = useRef(null);
  const requiredCount = Object.entries(fields).filter(([key, value]) => key !== "notas" && value).length;
  const brief = makeBrief(fields, bed);

  useEffect(() => () => recognition.current?.stop(), []);
  function stopDictation() {
    const active = recognition.current;
    recognition.current = null;
    active?.stop();
    setRecordingField(null);
  }
  function updateDictatedValue(key, value) {
    if (key === "bed") setBed(value);
    else setFields((current) => ({ ...current, [key]: value || null }));
  }
  function toggleDictation(key) {
    if (recordingField === key) { stopDictation(); return; }
    recognition.current?.stop();
    const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!Recognition) { setNotice("Este navegador no ofrece dictado por campo. Puedes escribir directamente en cada espacio."); return; }
    const rec = new Recognition();
    rec.lang = "es-VE"; rec.continuous = true; rec.interimResults = true;
    const existingValue = key === "bed" ? bed : fields[key] || "";
    let committedText = "";
    rec.onresult = (event) => {
      let interim = "";
      for (let i = event.resultIndex; i < event.results.length; i++) {
        if (event.results[i].isFinal) committedText += `${event.results[i][0].transcript} `;
        else interim += event.results[i][0].transcript;
      }
      const nextValue = [existingValue.trim(), committedText.trim(), interim.trim()].filter(Boolean).join(" ");
      updateDictatedValue(key, nextValue);
    };
    rec.onerror = () => {
      if (recognition.current !== rec) return;
      recognition.current = null; setRecordingField(null);
      setNotice("No pude acceder al micrófono. Revisa el permiso del navegador o escribe en el campo.");
    };
    rec.onend = () => {
      if (recognition.current === rec) { recognition.current = null; setRecordingField(null); }
    };
    recognition.current = rec; setRecordingField(key); setNotice("");
    try { rec.start(); }
    catch { recognition.current = null; setRecordingField(null); setNotice("No se pudo iniciar el micrófono. Intenta de nuevo."); }
  }
  const close = () => { stopDictation(); onClose(); };
  const save = () => {
    stopDictation();
    onSave({ ...editingPatient, id: editingPatient?.id || Date.now(), bed: bed.trim(), fields, brief, urgency: editingPatient?.urgency || inferUrgency(fields), updatedAt: new Date().toISOString() });
  };

  function DictationButton({ fieldKey, label }) {
    const active = recordingField === fieldKey;
    return <button type="button" className={`field-mic ${active ? "is-recording" : ""}`} onClick={() => toggleDictation(fieldKey)} aria-pressed={active} aria-label={`${active ? "Detener dictado de" : "Dictar"} ${label}`} title={`${active ? "Detener" : "Dictar"} ${label}`}>{active ? <Square size={16} fill="currentColor" /> : <Mic size={18} />}</button>;
  }

  return <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label={editingPatient ? "Editar paciente" : "Nueva paciente"}>
    <section className="modal-sheet intake-sheet">
      <header className="modal-head"><div><h2 className="modal-title">{editingPatient ? "Editar paciente" : "Nueva paciente"}</h2><p className="modal-copy">Completa cada dato por separado. Toca el micrófono del campo que quieras dictar.</p></div><button className="icon-button" onClick={close} aria-label="Cerrar">×</button></header>
      <section className="capture-progress" aria-label={`${requiredCount} de 8 campos requeridos completos`}><div><strong>{requiredCount}/8</strong><span>campos requeridos</span></div><div className="progress-track"><span style={{ width: `${requiredCount * 12.5}%` }} /></div><small>{recordingField ? `Escuchando: ${recordingField === "bed" ? "Cama / habitación" : FIELD_LABELS[recordingField]}` : "Selecciona un micrófono para dictar solo ese campo"}</small></section>
      {notice && <p className="notice" role="status">{notice}</p>}
      <div className="dictation-form">
        <div className={`dictation-field ${recordingField === "bed" ? "is-recording" : ""}`}><label className="dictation-label" htmlFor="bed"><span>Cama / habitación</span><small>Identificador de cama</small></label><div className="dictation-control"><input id="bed" className="control" value={bed} onChange={(event) => setBed(event.target.value)} placeholder="Ej. 7B" /><DictationButton fieldKey="bed" label="Cama / habitación" /></div></div>
        {Object.entries(FIELD_LABELS).map(([key, label]) => <div className={`dictation-field ${recordingField === key ? "is-recording" : ""}`} key={key}><label className="dictation-label" htmlFor={`field-${key}`}><span>{label}</span><small>{key === "notas" ? "Opcional" : "Requerido"}</small></label><div className="dictation-control"><textarea id={`field-${key}`} className="control field-textarea" value={fields[key] || ""} onChange={(event) => setFields((current) => ({ ...current, [key]: event.target.value || null }))} placeholder={FIELD_PLACEHOLDERS[key]} /><DictationButton fieldKey={key} label={label} /></div></div>)}
      </div>
      <div className="review-brief"><span className="form-label">RESUMEN DE RONDA · VISTA PREVIA</span>{brief}</div>
      <div className="save-row"><button className="secondary-button" onClick={close}>Cancelar</button><button className="primary-button" disabled={!bed.trim() && requiredCount === 0} onClick={save}>{editingPatient ? "Guardar cambios" : "Guardar paciente"}</button></div>
    </section>
  </div>;
}

function LoginScreen() {
  const { signIn, signUp, requestPasswordReset, isDemo } = useAuth();
  const [mode, setMode] = useState("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [fullName, setFullName] = useState("");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event) {
    event.preventDefault(); setBusy(true); setError(""); setMessage("");
    try {
      const result = mode === "reset" ? await requestPasswordReset(email) : mode === "login" ? await signIn(email, password) : await signUp(email, password, fullName);
      if (result) setMessage(result);
    } catch (err) { setError(err.message || "No se pudo iniciar sesión."); }
    finally { setBusy(false); }
  }

  return <main className="auth-page">
    <section className="auth-card">
      <div className="auth-mark">H</div>
      <span className="brand-kicker">Pase de guardia</span>
      <h1 className="auth-title">{mode === "login" ? "Bienvenida a Historial" : mode === "signup" ? "Crear una cuenta" : "Recuperar contraseña"}</h1>
      <p className="auth-copy">{mode === "reset" ? "Te enviaremos un enlace seguro para elegir una contraseña nueva." : "Accede al tablero seguro de tu servicio y continúa donde lo dejaste."}</p>
      {isDemo && <p className="demo-banner"><strong>Modo demostración.</strong> Usa cualquier correo y contraseña. Conecta Supabase para autenticación real.</p>}
      <form onSubmit={submit} className="auth-form">
        {mode === "signup" && <label><span className="form-label">Nombre completo</span><input className="control" value={fullName} onChange={(e) => setFullName(e.target.value)} autoComplete="name" required /></label>}
        <label><span className="form-label">Correo institucional</span><input className="control" type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" placeholder="nombre@hospital.org" required /></label>
        {mode !== "reset" && <label><span className="form-label">Contraseña</span><input className="control" type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete={mode === "login" ? "current-password" : "new-password"} minLength="8" required /></label>}
        {error && <p className="auth-error" role="alert">{error}</p>}
        {message && <p className="notice">{message}</p>}
        <button className="primary-button auth-submit" disabled={busy}>{busy ? "Procesando…" : mode === "login" ? "Iniciar sesión" : mode === "signup" ? "Crear cuenta" : "Enviar enlace"}</button>
      </form>
      {mode === "login" && <button className="auth-switch" onClick={() => { setMode("reset"); setError(""); setMessage(""); }}>¿Olvidaste tu contraseña?</button>}
      <button className="auth-switch" onClick={() => { setMode(mode === "login" ? "signup" : "login"); setError(""); setMessage(""); }}>{mode === "login" ? "¿No tienes cuenta? Crear cuenta" : "Volver a iniciar sesión"}</button>
    </section>
  </main>;
}

function PasswordUpdateScreen() {
  const { updatePassword, signOut } = useAuth();
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit(event) {
    event.preventDefault(); setError("");
    if (password.length < 8) return setError("La contraseña debe tener al menos 8 caracteres.");
    if (password !== confirmation) return setError("Las contraseñas no coinciden.");
    setBusy(true);
    try { await updatePassword(password); window.history.replaceState({}, "", "/"); }
    catch (err) { setError(err.message || "No se pudo actualizar la contraseña."); }
    finally { setBusy(false); }
  }
  return <main className="auth-page"><section className="auth-card"><div className="auth-mark">H</div><span className="brand-kicker">Cuenta segura</span><h1 className="auth-title">Nueva contraseña</h1><p className="auth-copy">Elige una contraseña nueva para terminar la recuperación.</p><form className="auth-form" onSubmit={submit}><label><span className="form-label">Nueva contraseña</span><input className="control" type="password" autoComplete="new-password" value={password} onChange={(event) => setPassword(event.target.value)} required /></label><label><span className="form-label">Confirmar contraseña</span><input className="control" type="password" autoComplete="new-password" value={confirmation} onChange={(event) => setConfirmation(event.target.value)} required /></label>{error && <p className="auth-error" role="alert">{error}</p>}<button className="primary-button auth-submit" disabled={busy}>{busy ? "Guardando…" : "Guardar contraseña"}</button></form><button className="auth-switch" onClick={signOut}>Cancelar y cerrar sesión</button></section></main>;
}

function ProfileSheet({ onClose }) {
  const { user, signOut, isDemo } = useAuth();
  const metadata = user.user_metadata || {};
  const fullName = metadata.full_name || user.email?.split("@")[0] || "Usuario";
  const initials = fullName.split(" ").slice(0, 2).map((part) => part[0]).join("").toUpperCase();
  const [profile, setProfile] = useState(null);
  const [services, setServices] = useState([]);
  const [professionalTitle, setProfessionalTitle] = useState("");
  const [primaryWardId, setPrimaryWardId] = useState("");
  const [editingProfile, setEditingProfile] = useState(false);
  const [profileNotice, setProfileNotice] = useState("");
  const [profileError, setProfileError] = useState("");
  const [profileBusy, setProfileBusy] = useState(false);
  useEffect(() => {
    loadProfile(user).then(({ profile: loaded, services: available }) => {
      setProfile(loaded); setServices(available); setProfessionalTitle(loaded.professional_title || ""); setPrimaryWardId(loaded.primary_ward_id || "");
    }).catch((error) => setProfileError(error.message || "No se pudo cargar el perfil."));
  }, [user]);
  const selectedService = services.find((service) => service.id === (profile?.primary_ward_id || primaryWardId));
  async function submitProfile(event) {
    event.preventDefault(); setProfileBusy(true); setProfileError(""); setProfileNotice("");
    try {
      const saved = await saveProfile(user, { professionalTitle, primaryWardId, serviceName: services.find((service) => service.id === primaryWardId)?.name });
      setProfile(isDemo ? { ...profile, professional_title: professionalTitle, primary_ward_id: primaryWardId } : saved);
      setEditingProfile(false); setProfileNotice("Perfil actualizado.");
    } catch (error) { setProfileError(error.message || "No se pudo guardar el perfil."); }
    finally { setProfileBusy(false); }
  }
  return <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Perfil de cuenta">
    <section className="profile-sheet">
      <header className="modal-head"><div><span className="brand-kicker">Mi cuenta</span><h2 className="modal-title">Perfil</h2></div><button className="icon-button" onClick={onClose} aria-label="Cerrar perfil">×</button></header>
      <div className="profile-identity"><div className="avatar avatar-large">{initials}</div><div><h3>{fullName}</h3><p>{user.email}</p></div></div>
      {!editingProfile ? <><dl className="profile-list"><div><dt>Rol</dt><dd>{profile?.professional_title || metadata.role || "Pendiente"}</dd></div><div><dt>Servicio</dt><dd>{selectedService?.name || metadata.ward || "Pendiente de asignación"}</dd></div><div><dt>Estado</dt><dd><span className="status-badge">● Sesión activa</span></dd></div><div><dt>Almacenamiento</dt><dd>{isDemo ? "Solo en este dispositivo" : "Sincronización segura"}</dd></div></dl><button className="secondary-button profile-edit-button button-with-icon" onClick={() => setEditingProfile(true)}><Pencil size={14} />Editar perfil</button></> : <form className="profile-form" onSubmit={submitProfile}><label><span className="form-label">Rol profesional</span><input className="control" value={professionalTitle} maxLength={100} onChange={(event) => setProfessionalTitle(event.target.value)} placeholder="Ej. Residente de segundo año" /></label><label><span className="form-label">Servicio</span><select className="control" value={primaryWardId} onChange={(event) => setPrimaryWardId(event.target.value)} disabled={!services.length}><option value="">Pendiente de asignación</option>{services.map((service) => <option key={service.id} value={service.id}>{service.name}{service.facility_name ? ` · ${service.facility_name}` : ""}</option>)}</select></label>{!services.length && <p className="profile-help">Un administrador debe asignarte a un servicio antes de que puedas seleccionarlo.</p>}<div className="row-actions"><button type="button" className="secondary-button" onClick={() => setEditingProfile(false)}>Cancelar</button><button className="primary-button" disabled={profileBusy}>{profileBusy ? "Guardando…" : "Guardar cambios"}</button></div></form>}
      {profileNotice && <p className="notice">{profileNotice}</p>}{profileError && <p className="auth-error" role="alert">{profileError}</p>}
      {isDemo && <p className="demo-banner">Este perfil es local y sirve para probar el flujo. No protege datos reales.</p>}
      <button className="signout-button" onClick={signOut}>Cerrar sesión</button>
    </section>
  </div>;
}

function PatientActionSheet({ action, onClose, onStatusChange, onDischarge }) {
  if (!action) return null;
  const { patient, type } = action;
  const patientName = patient.fields.nombre || "esta paciente";
  return <div className="modal-backdrop action-backdrop" role="dialog" aria-modal="true" aria-label={type === "status" ? "Cambiar estado" : "Dar de alta"} onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <section className="action-sheet">
      <div className="action-sheet-handle" />
      <div className={`action-sheet-icon ${type === "discharge" ? "discharge" : "status"}`}>{type === "discharge" ? <DoorOpen size={23} /> : <Activity size={23} />}</div>
      <h2>{type === "status" ? "Cambiar estado" : "Dar de alta"}</h2>
      <p>{type === "status" ? `Selecciona el nuevo nivel de atención para ${patientName}.` : `¿Confirmas el alta de ${patientName}? La paciente saldrá de la lista activa.`}</p>
      {type === "status" ? <div className="urgency-options">{[
        ["rojo", AlertTriangle, "Atención inmediata"], ["amarillo", Eye, "Seguimiento cercano"], ["verde", CheckCircle2, "Evolución estable"],
      ].map(([key, Icon, detail]) => <button key={key} className={`urgency-option ${patient.urgency === key ? "selected" : ""}`} style={{ "--option-color": URGENCY[key].dot, "--option-bg": URGENCY[key].bg }} onClick={() => onStatusChange(patient.id, key)}><span className="urgency-option-icon"><Icon size={18} /></span><span><strong>{URGENCY[key].label}</strong><small>{detail}</small></span>{patient.urgency === key && <CheckCircle2 className="option-check" size={17} />}</button>)}</div> : <div className="discharge-note"><CheckCircle2 size={17} /><span>El registro se conservará en el historial y podrá sincronizarse.</span></div>}
      <div className="action-sheet-buttons"><button className="secondary-button" onClick={onClose}>Cancelar</button>{type === "discharge" && <button className="confirm-discharge button-with-icon" onClick={() => onDischarge(patient.id)}><DoorOpen size={16} />Dar de alta</button>}</div>
    </section>
  </div>;
}

export default function Historial() {
  const { user, loading, passwordRecovery } = useAuth();
  const [patients, setPatients] = useState(readPatients);
  const [editing, setEditing] = useState(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [sort, setSort] = useState("urgency");
  const [query, setQuery] = useState("");
  const [profileOpen, setProfileOpen] = useState(false);
  const [patientAction, setPatientAction] = useState(null);
  const [shiftStartedAt, setShiftStartedAt] = useState(readShiftStart);
  const [now, setNow] = useState(Date.now());
  useEffect(() => localStorage.setItem("historial-patients", JSON.stringify(patients)), [patients]);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, []);
  const activePatients = useMemo(() => patients.filter((patient) => !patient.dischargedAt), [patients]);
  const dischargedThisShift = useMemo(() => patients.filter((patient) => patient.dischargedAt && new Date(patient.dischargedAt) >= new Date(shiftStartedAt)).length, [patients, shiftStartedAt]);
  const counts = Object.fromEntries(Object.keys(URGENCY).map((key) => [key, activePatients.filter((p) => p.urgency === key).length]));
  const visiblePatients = useMemo(() => {
    const order = { rojo: 0, amarillo: 1, verde: 2 };
    return [...activePatients].filter((patient) => [patient.bed, patient.fields.nombre, patient.fields.diagnostico].some((value) => value?.toLowerCase().includes(query.toLowerCase()))).sort((a, b) => sort === "urgency" ? order[a.urgency] - order[b.urgency] : sort === "bed" ? (a.bed || "").localeCompare(b.bed || "", undefined, { numeric: true }) : new Date(b.updatedAt) - new Date(a.updatedAt));
  }, [activePatients, query, sort]);
  const openNew = () => { setEditing(null); setModalOpen(true); };
  const savePatient = (patient) => { setPatients((current) => current.some((item) => item.id === patient.id) ? current.map((item) => item.id === patient.id ? { ...item, ...patient } : item) : [...current, patient]); setModalOpen(false); setEditing(null); };
  const deletePatient = (id) => { if (window.confirm("¿Eliminar esta paciente del dispositivo?")) setPatients((current) => current.filter((patient) => patient.id !== id)); };
  const changeStatus = (id, urgency) => { setPatients((current) => current.map((patient) => patient.id === id ? { ...patient, urgency, urgencyOverridden: true, updatedAt: new Date().toISOString() } : patient)); setPatientAction(null); };
  const dischargePatient = (id) => { setPatients((current) => current.map((patient) => patient.id === id ? { ...patient, dischargedAt: new Date().toISOString(), updatedAt: new Date().toISOString() } : patient)); setPatientAction(null); };
  const recordVisit = (id) => { const timestamp = new Date().toISOString(); setPatients((current) => current.map((patient) => patient.id === id ? { ...patient, lastVisitedAt: timestamp, updatedAt: timestamp } : patient)); };
  const startNewShift = () => { if (!window.confirm("¿Iniciar un nuevo turno? El contador de altas volverá a cero.")) return; const started = new Date().toISOString(); localStorage.setItem("historial-shift-start", started); setShiftStartedAt(started); };
  if (loading) return <main className="auth-page"><div className="processing"><div className="spinner" />Abriendo sesión…</div></main>;
  if (passwordRecovery) return <PasswordUpdateScreen />;
  if (!user) return <LoginScreen />;
  const fullName = user.user_metadata?.full_name || user.email?.split("@")[0] || "Usuario";
  const initials = fullName.split(" ").slice(0, 2).map((part) => part[0]).join("").toUpperCase();
  return <main className="app-shell">
    <header className="topbar"><div className="brand-block"><span className="brand-icon"><HeartPulse size={18} /></span><div><span className="brand-kicker">Pase de guardia</span><h1 className="brand-title">Historial</h1><p className="brand-subtitle">Ginecología y Obstetricia · Datos locales</p></div></div><div className="topbar-actions"><button className="primary-button desktop-add button-with-icon" onClick={openNew}><Plus size={16} />Nueva paciente</button><button className="profile-button" onClick={() => setProfileOpen(true)} aria-label="Abrir perfil"><span className="avatar">{initials}</span><span className="profile-button-copy"><strong>{fullName}</strong><small>Mi perfil</small></span></button></div></header>
    <section className="summary-grid" aria-label="Resumen de pacientes">{[
      ["rojo", "Críticas", AlertTriangle, "#f2cc8f", "#3d405b", URGENCY.rojo.dot], ["amarillo", "En vigilancia", Eye, "#e07a5f", "#f4f1de", "#3d405b"], ["verde", "Estables", CheckCircle2, "#81b29a", "#3d405b", "#3d405b"],
    ].map(([key, label, Icon, tileBg, tileColor, iconColor]) => <div className="summary-card" key={key} style={{ background: tileBg, color: tileColor, "--icon-color": iconColor }}><div className="summary-card-top"><span className="summary-icon"><Icon size={17} strokeWidth={2.1} /></span><span className="summary-number">{counts[key]}</span></div><div className="summary-label">{label}</div><div className="summary-caption">{key === "rojo" ? "Atención prioritaria" : key === "amarillo" ? "Seguimiento cercano" : "Evolución favorable"}</div></div>)}</section>
    <section className="shift-metric" aria-label={`${dischargedThisShift} altas durante el turno`}><span className="shift-metric-icon"><DoorOpen size={21} /></span><div className="shift-metric-copy"><span>Altas durante el turno</span><strong>{dischargedThisShift}</strong><small>Turno iniciado a las {new Intl.DateTimeFormat("es", { hour: "numeric", minute: "2-digit" }).format(new Date(shiftStartedAt))}</small></div><button onClick={startNewShift} aria-label="Iniciar nuevo turno"><RotateCcw size={14} />Nuevo turno</button></section>
    <div className="toolbar"><label className="control-shell search-shell"><Search size={17} /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Buscar nombre, diagnóstico o cama…" aria-label="Buscar pacientes" /></label><label className="control-shell sort-shell"><SlidersHorizontal size={16} /><select value={sort} onChange={(event) => setSort(event.target.value)} aria-label="Ordenar pacientes"><option value="urgency">Por urgencia</option><option value="bed">Por cama</option><option value="recent">Más reciente</option></select></label></div>
    <section>{visiblePatients.length ? visiblePatients.map((patient) => <PatientCard key={patient.id} patient={patient} now={now} onEdit={(value) => { setEditing(value); setModalOpen(true); }} onDelete={deletePatient} onAction={(type, value) => setPatientAction({ type, patient: value })} onRecordVisit={recordVisit} />) : <div className="empty">No se encontraron pacientes.</div>}</section>
    <button className="fab" onClick={openNew} aria-label="Nueva paciente"><Plus size={27} /></button>
    {modalOpen && <IntakeModal editingPatient={editing} onClose={() => { setModalOpen(false); setEditing(null); }} onSave={savePatient} />}
    {profileOpen && <ProfileSheet onClose={() => setProfileOpen(false)} />}
    <PatientActionSheet action={patientAction} onClose={() => setPatientAction(null)} onStatusChange={changeStatus} onDischarge={dischargePatient} />
  </main>;
}

