import { requireAdmin } from "./_auth.js";

const MIME_MAP = {
  pdf: "application/pdf",
  html: "text/html; charset=utf-8",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
};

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
  if (!(await requireAdmin(request, env))) {
    return Response.json({ success: false, error: "Unauthorized" }, { status: 401 });
  }

  const supabaseUrl = (env.SUPABASE_URL || "").trim().replace(/\/+$/, "");
  if (!supabaseUrl) {
    return Response.json({ success: false, error: "Missing migration source SUPABASE_URL." }, { status: 500 });
  }
  if (!env.DOCS_BUCKET) {
    return Response.json({ success: false, error: "Missing DOCS_BUCKET." }, { status: 500 });
  }

  const body = await request.json().catch(() => ({}));
  const start = Math.max(0, Number(body.start || 0));
  const count = Math.max(1, Number(body.count || 11));
  const batch = FILES.slice(start, start + count);
  const copied = [];
  const failed = [];

  for (const name of batch) {
    const ext = name.split(".").pop().toLowerCase();
    const r2Key = `docs/${name}`;
    try {
      if (await env.DOCS_BUCKET.head(r2Key)) {
        copied.push({ name, r2_key: r2Key, skipped: true });
        continue;
      }
      const res = await fetch(`${supabaseUrl}/storage/v1/object/public/post-assets/${encodeURIComponent(name)}`);
      if (!res.ok) {
        failed.push({ name, status: res.status });
        continue;
      }
      const stored = await env.DOCS_BUCKET.put(r2Key, res.body, {
        onlyIf: { etagDoesNotMatch: "*" },
        httpMetadata: { contentType: MIME_MAP[ext] || "application/octet-stream" },
      });
      copied.push({ name, r2_key: r2Key, skipped: !stored });
    } catch (err) {
      failed.push({ name, error: String(err?.message || err) });
    }
  }

  return Response.json({ total: FILES.length, start, copied, failed });
}
