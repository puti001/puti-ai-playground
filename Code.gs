const FOLDER_ID = '1ZC-6E-4lRL8iNNK9zSs5Tdfc103R74st';

function doGet(e) {
  try {
    const id = e && e.parameter && e.parameter.id;
    if (id) {
      const file = DriveApp.getFileById(id);
      return ContentService
        .createTextOutput(file.getBlob().getDataAsString('UTF-8'))
        .setMimeType(ContentService.MimeType.JSON);
    }

    const folder = DriveApp.getFolderById(FOLDER_ID);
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
    return ContentService
      .createTextOutput(JSON.stringify({ files: list }))
      .setMimeType(ContentService.MimeType.JSON);
  } catch (err) {
    return ContentService
      .createTextOutput(JSON.stringify({ error: err.message }))
      .setMimeType(ContentService.MimeType.JSON);
  }
}

function doPost(e) {
  try {
    const body = JSON.parse(e.postData.contents);
    const fileName = (body.fileName || '未命名題庫.json').replace(/[\\/:*?"<>|]/g, '_');
    const jsonStr = JSON.stringify(body.content, null, 2);
    const folder = DriveApp.getFolderById(FOLDER_ID);

    const existing = folder.getFilesByName(fileName);
    if (existing.hasNext()) {
      existing.next().setContent(jsonStr);
    } else {
      folder.createFile(fileName, jsonStr, MimeType.PLAIN_TEXT);
    }
    return ContentService
      .createTextOutput(JSON.stringify({ ok: true }))
      .setMimeType(ContentService.MimeType.JSON);
  } catch (err) {
    return ContentService
      .createTextOutput(JSON.stringify({ ok: false, error: err.message }))
      .setMimeType(ContentService.MimeType.JSON);
  }
}
