const MIME_MAP = {
  pdf: "application/pdf",
  html: "text/html; charset=utf-8",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
};

const ADMIN_EMAIL = "rwandapastpapers@gmail.com";

const FILES = [
  "1795794453098-2igpqnc3dpi-Urban_Economic_Development_Exam.html",
  "1795692211325-pkxe1f5r94c-Gasabo_Exam_Most_Asked_2024.html",
  "1795692160465-z6j8sdkeez-Gatsibo_Exam_Most_Asked_2024_Tests3and4.html",
  "1795627747068-0pdvavurymal-Rusizi_NST1_Exam.html",
  "1795538355150-kltf1e80iea-huye-exam-2024.html",
  "1795449737035-he8c0heepof-gasabo-exam-2024-kinyarwanda.html",
  "1795250431438-ud19j2ysnxe-Nyanza_exam.html",
  "1795175926767-fc5gv5d8dq8-KIGALI_CITY_RECRUITMENT_EXAM_2025_FINAL.html",
  "1795085348389-tkrr6oq9cf-BURERA_MIFOTRA_STYLE_SEDO_EXECUTIVE_SECRETARY_EXAM.html",
  "1794992929090-yt9opje0wz-GICUMBI_TEACHER_PRIVATE.html",
  "1794912414226-wn1jrflcsu-komite_ninama_muyoborere_yu_rwanda.html",
  "1794814870978-ylos4oxtf4-kirehe_cell_level_exam.html",
  "1794814067795-rqygbjbkt2-Deputy_Head_Teacher_MCQs.docx",
  "1794813835816-jzfdwi3ohdf-HEAD_TEACHER_s_Vacancy_Announcement.pdf",
  "1794813643975-prq8pebe3o-Deputy_Head_Teacher_Discipline_100_MCQs_RED.docx",
  "1794813470663-eqidmbog2w-Roles__duties_and_responsibilities_for_the_Deputy_Head_Teacher_in_charge_of_studies__1_.pdf",
  "1794813178971-szl227pg3mb-HEAD-TEACHER-DOS-DOD-MIFOTRA-1__5_.pdf",
  "1794812824265-x0dfh8a07on-Teacher_Training_Manual.pdf",
  "1794812638472-li4bhegovvp-HEAD_TEACHER_DOS___DOD_MIFOTRA_1.pdf",
  "1794811130418-25elpnk7wox-TVET_Bursary_Application_Form_Final.docx",
  "1794769581694-90h3aiaslju-nyaruguru_corrected.html",
  "1794682007627-50nuni47p1x-SEDO_KIGALI_CITY_2025_Economic_and_Human_capital___1_.pdf",
  "1794681741593-26e7rp8pas6-Provision_Quiz_by_Teacher_Jean.html",
  "1794681376925-cit7m4gqjbk-EHCDO_Full_50_Question_Exam.html",
  "1794681031654-9ek4oozyeuo-2024_Nyagatare_Executive_Secretary_Interactive_Exam_Updated.html",
  "1794680813648-gdqc2527wsr-nyamagabe.html",
  "1794680636698-hoown9wj9fs-2024_Musanze_Cell_Executive_Secretary_Interactive_Exam.html",
  "1794680371275-38vovyqxvzr-nyaruguru_corrected.html",
  "1794580573768-pc5vkgrh8qb-Rulindo_NST2_Exam.html",
  "1794578965696-eheadu6mgxg-Rulindo_NST2_Exam.html",
  "1794578964872-llccxo5ct2q-Rulindo_NST2_Exam.html",
  "1794578935120-gl2hmeh36oa-Rulindo_NST2_Exam.html",
  "1794578933691-mh2ixz5tbas-Rulindo_NST2_Exam.html",
];

export async function onRequestPost({ request, env }) {
  const supabaseUrl = (env.SUPABASE_URL || "").trim().replace(/\/+$/, "");
  const supabaseKey = (env.SUPABASE_ANON_KEY || env.SUPABASE_SERVICE_ROLE_KEY || "").trim();

  if (!supabaseUrl || !supabaseKey) {
    return Response.json(
      { error: "Missing SUPABASE_URL or Supabase key in Cloudflare env" },
      { status: 500 }
    );
  }
  if (!env.DOCS_BUCKET) {
    return Response.json(
      { error: "Missing R2 binding DOCS_BUCKET" },
      { status: 500 }
    );
  }

  const authHeader = request.headers.get("Authorization") || "";
  const token = authHeader.replace(/^Bearer\s+/i, "").trim();
  const migrateSecret = (env.MIGRATE_SECRET || "").trim();

  let authorized = false;

  // Inzira 1: niba washyizeho MIGRATE_SECRET muri Cloudflare, uyikoresha utagombye gutegereza token ya login
  if (migrateSecret && token && token === migrateSecret) {
    authorized = true;
  }

  // Inzira 2: kugenzura session ya Supabase Auth y'umuyobozi
  if (!authorized) {
    if (!token) {
      return Response.json({ error: "Admin login required" }, { status: 401 });
    }
    const userRes = await fetch(`${supabaseUrl}/auth/v1/user`, {
      headers: {
        Authorization: `Bearer ${token}`,
        apikey: supabaseKey,
      },
    });
    if (!userRes.ok) {
      const detail = await userRes.text().catch(() => "");
      return Response.json(
        { error: "Invalid session", status: userRes.status, detail },
        { status: 401 }
      );
    }
    const user = await userRes.json();
    if ((user.email || "").toLowerCase() !== ADMIN_EMAIL) {
      return Response.json({ error: "Admin only" }, { status: 403 });
    }
  }

  const body = await request.json().catch(() => ({}));
  const start = Math.max(0, Number(body.start || 0));
  const count = Math.max(1, Number(body.count || 11));
  const batch = FILES.slice(start, start + count);
  const copied = [];
  const failed = [];

  for (const name of batch) {
    const ext = name.split(".").pop().toLowerCase();
    const r2_key = `docs/${name}`;
    try {
      const exists = await env.DOCS_BUCKET.head(r2_key);
      if (exists) {
        copied.push({ name, r2_key, skipped: true });
        continue;
      }

      const srcUrl = `${supabaseUrl}/storage/v1/object/public/post-assets/${encodeURIComponent(name)}`;
      const res = await fetch(srcUrl);
      if (!res.ok) {
        failed.push({ name, status: res.status });
        continue;
      }

      await env.DOCS_BUCKET.put(r2_key, res.body, {
        httpMetadata: {
          contentType: MIME_MAP[ext] || "application/octet-stream",
        },
      });
      copied.push({ name, r2_key, skipped: false });
    } catch (err) {
      failed.push({ name, error: String(err?.message || err) });
    }
  }

  const nextStart = start + batch.length;
  return Response.json({
    total: FILES.length,
    start,
    nextStart,
    done: nextStart >= FILES.length,
    copied,
    failed,
  });
}
