// Vizsgaeredmény PDF: az adatokat a sablonba írja, és a felhasználó által választott helyre menti.
// A sablon ideiglenes, a cég saját PDF-je kerül a helyére.
const { BrowserWindow, dialog, shell } = require('electron');
const fs = require('fs/promises');

// Ugyanezek a kulcsok: server-api/office.php EXAM_TYPES és src/data/exams.js
const TYPE_NAMES = {
  sofor: 'Sofőr',
  ov_flotta: 'Operatív vezető – Flottakezelő',
  ov_vizsga: 'Operatív vezető – Vizsga és betanítás',
  ov_ellenor: 'Operatív vezető – Belsőellenőr',
};

const escapeHtml = (text) => String(text).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

function resultText(passed, score) {
  if (passed === null) return 'Nincs gyakorlati vizsga';
  return `${passed ? 'Sikeres' : 'Sikertelen'}${score === null ? '' : ` (${score}%)`}`;
}

function examHtml(exam) {
  const passed = Boolean(exam.theory_passed) && exam.practical_passed !== 0;
  const date = exam.exam_date.slice(0, 16).replace(/^(\d+)-(\d+)-(\d+) /, '$1. $2. $3. ');
  const rows = [
    ['Vizsgázó neve', exam.examinee_name],
    ['Vizsga időpontja', date],
    ['Vizsga típusa', TYPE_NAMES[exam.exam_type]],
    ['Elméleti vizsga', resultText(exam.theory_passed, exam.theory_score)],
    ['Gyakorlati vizsga', resultText(exam.practical_passed, exam.practical_score)],
    ['Vizsgáztató', exam.examiner_name],
  ];
  return `<!doctype html><html lang="hu"><meta charset="utf-8"><title>Vizsgaeredmény</title><style>
    body { margin: 0; padding: 22mm 20mm; font: 12pt "Segoe UI", sans-serif; color: #1b1d1e; }
    header { border-bottom: 3px solid #d8131b; padding-bottom: 6mm; }
    header p { margin: 0; color: #54595c; }
    h1 { margin: 2mm 0 0; font-size: 26pt; }
    table { width: 100%; margin: 12mm 0; border-collapse: collapse; }
    th, td { padding: 4mm 0; border-bottom: 1px solid #c5c9cb; text-align: left; vertical-align: top; }
    th { width: 55mm; font-weight: normal; color: #54595c; }
    td { font-weight: 600; overflow-wrap: anywhere; }
    .result { font-size: 20pt; font-weight: 700; margin: 0; }
    .sign { width: 70mm; margin: 35mm 0 0 auto; border-top: 1px solid #1b1d1e; padding-top: 2mm; text-align: center; }
  </style><header><p>SCKK Taxi &amp; Fuvar</p><h1>Vizsgaeredmény</h1></header>
  <table>${rows.map(([name, value]) => `<tr><th>${name}</th><td>${escapeHtml(value)}</td></tr>`).join('')}</table>
  <p class="result">Eredmény: ${passed ? 'SIKERES' : 'SIKERTELEN'}</p>
  <p class="sign">${escapeHtml(exam.examiner_name)}<br>vizsgáztató</p></html>`;
}

async function renderExamPdf(exam) {
  const win = new BrowserWindow({ show: false, webPreferences: { javascript: false } });
  try {
    await win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(examHtml(exam))}`);
    return await win.webContents.printToPDF({ pageSize: 'A4', printBackground: true });
  } finally {
    win.destroy();
  }
}

async function saveExamPdf(parent, exam) {
  try {
    const pdf = await renderExamPdf(exam);
    const name = exam.examinee_name.replace(/[<>:"/\\|?*\p{Cc}]/gu, '').trim();
    const { canceled, filePath } = await dialog.showSaveDialog(parent, {
      title: 'Vizsgaeredmény mentése',
      defaultPath: `Vizsgaeredmény ${name} ${exam.exam_date.slice(0, 10)}.pdf`,
      filters: [{ name: 'PDF', extensions: ['pdf'] }],
    });
    if (canceled) return { success: true, saved: false };
    await fs.writeFile(filePath, pdf);
    shell.openPath(filePath);
    return { success: true, saved: true };
  } catch (error) {
    console.error('[exam-pdf]', error.message);
    return { success: false, error: `A PDF nem készült el: ${error.message}` };
  }
}

module.exports = { saveExamPdf, renderExamPdf };
