import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, SafeAreaView, StyleSheet, Text, TextInput, View } from 'react-native';
import NetInfo from '@react-native-community/netinfo';
import { StatusBar } from 'expo-status-bar';
import { randomUUID } from 'expo-crypto';
import type { Session } from '@supabase/supabase-js';
import { listPatients, migrateDatabase, savePatientLocally } from './src/db/database';
import { isCloudConfigured, supabase } from './src/lib/supabase';
import { registerBackgroundSync } from './src/sync/backgroundSync';
import { isGoodSyncConnection, syncNow } from './src/sync/syncService';
import type { PatientRecord } from './src/types';

const wardId = process.env.EXPO_PUBLIC_WARD_ID ?? 'demo-ward';

function formatLastUpdate(value: string, now: number) {
  const seconds = Math.max(0, Math.floor((now - new Date(value).getTime()) / 1000));
  if (seconds < 45) return 'Actualizado ahora';
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `Actualizado hace ${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `Actualizado hace ${hours} h`;
  const days = Math.floor(hours / 24);
  return `Actualizado hace ${days} d`;
}

export default function App() {
  const [ready, setReady] = useState(false);
  const [session, setSession] = useState<Session | null>(null);
  const [patients, setPatients] = useState<PatientRecord[]>([]);
  const [connection, setConnection] = useState('Sin conexión');
  const [syncLabel, setSyncLabel] = useState('Todo guardado en el iPhone');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [authError, setAuthError] = useState('');
  const [now, setNow] = useState(Date.now());

  const refresh = useCallback(async () => setPatients(await listPatients(wardId)), []);
  const runSync = useCallback(async () => {
    setSyncLabel('Sincronizando…');
    try {
      const result = await syncNow(wardId);
      setSyncLabel(result.skipped ? 'Cambios guardados localmente' : `Sincronizado · ${result.pushed + result.pulled} cambios`);
      await refresh();
    } catch { setSyncLabel('Pendiente · se reintentará automáticamente'); }
  }, [refresh]);

  useEffect(() => {
    migrateDatabase().then(async () => {
      await refresh();
      if (isCloudConfigured) {
        const { data } = await supabase.auth.getSession();
        setSession(data.session);
        await registerBackgroundSync();
      }
      setReady(true);
    });
    const { data } = supabase.auth.onAuthStateChange((_event, next) => setSession(next));
    return () => data.subscription.unsubscribe();
  }, [refresh]);

  useEffect(() => NetInfo.addEventListener((state) => {
    const suitable = isGoodSyncConnection(state);
    setConnection(!state.isConnected ? 'Sin señal' : suitable ? (state.type === 'wifi' ? 'Wi‑Fi' : 'Conexión fuerte') : 'Señal débil');
    if (suitable && session) void runSync();
  }), [runSync, session]);

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(timer);
  }, []);

  async function signIn() {
    setAuthError('');
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) setAuthError(error.message);
  }

  async function addOfflineExample() {
    await savePatientLocally({
      id: randomUUID(), wardId, bed: 'Nueva', fields: { nombre: 'Paciente pendiente', diagnostico: 'Por completar' },
      brief: null, urgency: 'amarillo', urgencyOverridden: false, version: 0,
      lastVisitedAt: null, dischargedAt: null, deletedAt: null,
    });
    setSyncLabel('Guardado en el iPhone · pendiente de sincronizar');
    await refresh();
    void runSync();
  }

  if (!ready) return <SafeAreaView style={styles.center}><ActivityIndicator color="#183c34" /></SafeAreaView>;
  if (isCloudConfigured && !session) return <SafeAreaView style={styles.auth}>
    <StatusBar style="dark" /><Text style={styles.kicker}>PASE DE GUARDIA</Text><Text style={styles.title}>Historial</Text>
    <Text style={styles.copy}>Inicia sesión para acceder al servicio. Los datos ya descargados permanecen disponibles sin señal.</Text>
    <TextInput style={styles.input} value={email} onChangeText={setEmail} autoCapitalize="none" keyboardType="email-address" placeholder="Correo institucional" />
    <TextInput style={styles.input} value={password} onChangeText={setPassword} secureTextEntry placeholder="Contraseña" />
    {authError ? <Text style={styles.error}>{authError}</Text> : null}
    <Pressable style={styles.primary} onPress={signIn}><Text style={styles.primaryText}>Iniciar sesión</Text></Pressable>
  </SafeAreaView>;

  return <SafeAreaView style={styles.container}>
    <StatusBar style="dark" />
    <View style={styles.header}><View><Text style={styles.kicker}>PASE DE GUARDIA</Text><Text style={styles.title}>Historial</Text></View><View style={styles.network}><Text style={styles.networkText}>● {connection}</Text></View></View>
    <Text style={styles.sync}>{syncLabel}</Text>
    {!isCloudConfigured && <Text style={styles.demo}>Modo local: configura Supabase para activar cuentas y sincronización.</Text>}
    <FlatList data={patients} keyExtractor={(item) => item.id} contentContainerStyle={styles.list}
      ListEmptyComponent={<Text style={styles.empty}>No hay pacientes guardadas.</Text>}
      renderItem={({ item }) => <View style={styles.card}><View style={styles.bed}><Text style={styles.bedText}>{item.bed || '—'}</Text></View><View style={styles.cardCopy}><Text style={styles.name}>{item.fields.nombre || 'Sin nombre'}</Text><Text style={styles.diagnosis}>{item.fields.diagnostico || 'Sin diagnóstico'}</Text><View style={styles.metaRow}><Text style={styles.updated}>● {formatLastUpdate(item.updatedAt, now)}</Text><Text style={styles.pending}>{item.syncStatus === 'synced' ? '✓ Sincronizado' : '↻ Guardado localmente'}</Text></View></View></View>} />
    <Pressable style={styles.primary} onPress={addOfflineExample}><Text style={styles.primaryText}>+ Guardar paciente de prueba</Text></Pressable>
  </SafeAreaView>;
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: '#f4f7f3' },
  container: { flex: 1, backgroundColor: '#f4f7f3', paddingHorizontal: 16 }, auth: { flex: 1, backgroundColor: '#f4f7f3', padding: 24, justifyContent: 'center' },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 14 }, kicker: { color: '#2b7770', fontSize: 11, fontWeight: '800', letterSpacing: 1.5 },
  title: { color: '#18312f', fontSize: 30, fontWeight: '800', letterSpacing: -1 }, copy: { color: '#536b67', lineHeight: 20, marginVertical: 20 },
  network: { backgroundColor: '#e2f2ed', borderRadius: 20, paddingHorizontal: 10, paddingVertical: 7 }, networkText: { color: '#246a61', fontSize: 11, fontWeight: '700' },
  sync: { color: '#68736f', fontSize: 11, marginTop: 5 }, demo: { backgroundColor: '#fff7df', color: '#674c14', padding: 10, borderRadius: 10, marginTop: 14, fontSize: 11 },
  list: { paddingVertical: 18, gap: 9 }, empty: { textAlign: 'center', color: '#7b8582', marginTop: 50 },
  card: { flexDirection: 'row', gap: 12, backgroundColor: 'white', borderRadius: 17, padding: 13, shadowColor: '#1c453f', shadowOpacity: 0.06, shadowRadius: 14, shadowOffset: { width: 0, height: 6 } }, bed: { width: 44, height: 44, borderRadius: 13, backgroundColor: '#e7f2ee', alignItems: 'center', justifyContent: 'center' }, bedText: { color: '#285f59', fontSize: 11, fontWeight: '800' },
  cardCopy: { flex: 1 }, name: { fontWeight: '800', color: '#18312f' }, diagnosis: { color: '#536b67', fontSize: 12, marginTop: 3 }, metaRow: { flexDirection: 'row', gap: 10, flexWrap: 'wrap', marginTop: 7 }, updated: { color: '#5d8e85', fontSize: 10, fontWeight: '700' }, pending: { color: '#397062', fontSize: 10 },
  input: { minHeight: 48, borderWidth: 1, borderColor: '#c7ceca', backgroundColor: 'white', borderRadius: 12, paddingHorizontal: 13, marginBottom: 10 },
  primary: { minHeight: 50, marginBottom: 14, borderRadius: 14, backgroundColor: '#0f5b57', alignItems: 'center', justifyContent: 'center', shadowColor: '#115c56', shadowOpacity: 0.22, shadowRadius: 12, shadowOffset: { width: 0, height: 7 } }, primaryText: { color: 'white', fontWeight: '800' }, error: { color: '#a32d2d', marginBottom: 10 },
});

