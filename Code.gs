// Puti-AI 學習遊樂園 / 街機對戰 雲端題庫
// 開放上傳防護版 第一期：只新增不覆蓋、不提供刪除、格式與大小驗證、隱私掃描、頻率限制
const FOLDER_ID = '1ZC-6E-4lRL8iNNK9zSs5Tdfc103R74st';
const UPLOAD_PIN = 'puti2026'; // 防機器人門檻，非秘密；部署時填入原密碼
const MAX_ITEMS = 200;
const MIN_ITEMS = 2;
const MAX_BYTES = 200 * 1024;
const RATE_LIMIT_PER_MINUTE = 120; // 研習現場全班同時上傳也不擋，僅防機器人灌爆

function jsonOut_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function doGet(e) {
  try {
    const id = e && e.parameter && e.parameter.id;
    const folder = DriveApp.getFolderById(FOLDER_ID);
    if (id) {
      const file = DriveApp.getFileById(id);
      // 只允許讀取雲端題庫資料夾內的檔案，避免用 id 讀到其他檔案
      let inFolder = false;
      const parents = file.getParents();
      while (parents.hasNext()) {
        if (parents.next().getId() === FOLDER_ID) { inFolder = true; break; }
      }
      if (!inFolder) return jsonOut_({ error: '找不到這組題庫' });
      return ContentService
        .createTextOutput(file.getBlob().getDataAsString('UTF-8'))
        .setMimeType(ContentService.MimeType.JSON);
    }
    const files = folder.getFiles();
    const list = [];
    while (files.hasNext()) {
      const f = files.next();
      if (f.getName().toLowerCase().endsWith('.json')) {
        list.push({
          id: f.getId(),
          name: f.getName(),
          updated: Utilities.formatDate(f.getLastUpdated(), 'Asia/Taipei', 'yyyy-MM-dd HH:mm')
        });
      }
    }
    list.sort((a, b) => b.updated.localeCompare(a.updated));
    return jsonOut_({ files: list });
  } catch (err) {
    return jsonOut_({ error: err.message });
  }
}

function validateBank_(content) {
  if (!content || typeof content !== 'object') return '題庫格式不完整';
  if (content.type !== 'quiz' && content.type !== 'pairs') return '題庫類型必須是 quiz 或 pairs';
  if (!Array.isArray(content.items)) return '題庫缺少題目清單';
  if (content.items.length < MIN_ITEMS) return '題庫至少需 ' + MIN_ITEMS + ' 題';
  if (content.items.length > MAX_ITEMS) return '題庫最多 ' + MAX_ITEMS + ' 題，請拆成兩組上傳';
  for (let i = 0; i < content.items.length; i++) {
    const it = content.items[i];
    if (!it || typeof it !== 'object') return '第 ' + (i + 1) + ' 題格式不正確';
    if (content.type === 'quiz') {
      if (!String(it.question || '').trim() || !String(it.answer || '').trim()) {
        return '第 ' + (i + 1) + ' 題缺少題目或答案';
      }
      if (!Array.isArray(it.distractors) || it.distractors.length < 1) {
        return '第 ' + (i + 1) + ' 題缺少干擾選項';
      }
    } else {
      if (!String(it.term || '').trim() || !String(it.match || '').trim()) {
        return '第 ' + (i + 1) + ' 題缺少配對內容';
      }
    }
  }
  return null;
}

function privacyScan_(jsonStr) {
  // 台灣手機號碼、身分證字號格式：疑似個資先擋下，請老師檢查後再上傳
  if (/09\d{2}[- ]?\d{3}[- ]?\d{3}/.test(jsonStr)) return '內容疑似含手機號碼格式（09開頭10碼），若是個資請移除、若是題目數字範例請改寫後再上傳';
  if (/[A-Z][12]\d{8}/.test(jsonStr)) return '內容疑似含身分證字號格式（1碼英文+9碼數字），若是個資請移除、若是題目代碼範例請改寫後再上傳';
  return null;
}

function rateLimited_() {
  const cache = CacheService.getScriptCache();
  const key = 'upload_count_' + Utilities.formatDate(new Date(), 'Asia/Taipei', 'yyyyMMddHHmm');
  const count = Number(cache.get(key) || 0);
  if (count >= RATE_LIMIT_PER_MINUTE) return true;
  cache.put(key, String(count + 1), 120);
  return false;
}

function uniqueFileName_(folder, fileName) {
  // 只新增不覆蓋：同名自動加 _v2、_v3……
  if (!folder.getFilesByName(fileName).hasNext()) return { name: fileName, version: 1 };
  const base = fileName.replace(/\.json$/i, '');
  for (let v = 2; v <= 999; v++) {
    const candidate = base + '_v' + v + '.json';
    if (!folder.getFilesByName(candidate).hasNext()) return { name: candidate, version: v };
  }
  throw new Error('同名題庫版本太多，請換一個題庫名稱');
}

function doPost(e) {
  const lock = LockService.getScriptLock();
  try {
    const body = JSON.parse(e.postData.contents);
    if (!body || body.pin !== UPLOAD_PIN) {
      return jsonOut_({ ok: false, error: '上傳密碼錯誤，僅限老師上傳題庫' });
    }
    const invalid = validateBank_(body.content);
    if (invalid) return jsonOut_({ ok: false, error: invalid });

    const jsonStr = JSON.stringify(body.content, null, 2);
    if (Utilities.newBlob(jsonStr).getBytes().length > MAX_BYTES) {
      return jsonOut_({ ok: false, error: '題庫檔案太大（上限約 200KB），請減少題數或拆成兩組' });
    }
    const privacy = privacyScan_(jsonStr);
    if (privacy) return jsonOut_({ ok: false, error: privacy });
    if (rateLimited_()) {
      return jsonOut_({ ok: false, error: '上傳太頻繁，請等一分鐘後再試' });
    }

    let fileName = String(body.fileName || '未命名題庫.json').replace(/[\\/:*?"<>|]/g, '_').trim();
    if (!/\.json$/i.test(fileName)) fileName += '.json';
    if (fileName.length > 120) fileName = fileName.slice(0, 115) + '.json';

    lock.waitLock(10000);
    const folder = DriveApp.getFolderById(FOLDER_ID);
    const target = uniqueFileName_(folder, fileName);
    folder.createFile(target.name, jsonStr, MimeType.PLAIN_TEXT);
    return jsonOut_({
      ok: true,
      savedAs: target.name,
      version: target.version,
      message: target.version > 1
        ? '已有同名題庫，已存為新版本「' + target.name + '」，舊版本保留不覆蓋'
        : '已成功上傳「' + target.name + '」'
    });
  } catch (err) {
    return jsonOut_({ ok: false, error: err.message });
  } finally {
    try { lock.releaseLock(); } catch (e2) {}
  }
}
