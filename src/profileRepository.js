import { hasSupabaseConfig, supabase } from "./lib/supabase.js";

export async function loadProfile(user) {
  if (!hasSupabaseConfig || !supabase) {
    const metadata = user.user_metadata || {};
    return {
      profile: {
        full_name: metadata.full_name || "",
        professional_title: metadata.role || "Residente",
        primary_ward_id: null,
      },
      services: metadata.ward ? [{ id: "demo-ward", name: metadata.ward, facility_name: "Modo demostración" }] : [],
    };
  }

  const [profileResult, membershipsResult] = await Promise.all([
    supabase.from("profiles").select("full_name, professional_title, primary_ward_id").eq("id", user.id).single(),
    supabase.from("ward_memberships").select("ward_id, role, wards(id, name, facility_name)").eq("user_id", user.id),
  ]);
  if (profileResult.error) throw profileResult.error;
  if (membershipsResult.error) throw membershipsResult.error;

  const services = (membershipsResult.data || []).map((membership) => ({
    id: membership.ward_id,
    name: membership.wards?.name || "Servicio sin nombre",
    facility_name: membership.wards?.facility_name || "",
    accessRole: membership.role,
  }));
  return { profile: profileResult.data, services };
}

export async function saveProfile(user, values) {
  if (!hasSupabaseConfig || !supabase) {
    const updated = {
      ...user,
      user_metadata: {
        ...(user.user_metadata || {}),
        role: values.professionalTitle,
        ward: values.serviceName || "Pendiente de asignación",
      },
    };
    localStorage.setItem("historial-demo-user", JSON.stringify(updated));
    return updated;
  }

  const { data, error } = await supabase.from("profiles").update({
    professional_title: values.professionalTitle.trim() || null,
    primary_ward_id: values.primaryWardId || null,
    updated_at: new Date().toISOString(),
  }).eq("id", user.id).select("full_name, professional_title, primary_ward_id").single();
  if (error) throw error;
  return data;
}

