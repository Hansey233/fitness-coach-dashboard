/**
 * Google Apps Script Web App: Read-only JSON export for 每日减脂饮食与卡路里记录表.
 * Setup:
 * 1. Open your Google Sheet -> Extensions -> Apps Script -> paste this code.
 * 2. Project Settings -> Script Properties -> add `SYNC_TOKEN` (a random secret string).
 * 3. Deploy -> New deployment -> Web app -> Execute as: Me, Who has access: Anyone.
 */
function doGet(e) {
  var token = (e && e.parameter && e.parameter.token) ? String(e.parameter.token) : "";
  var expected = PropertiesService.getScriptProperties().getProperty("SYNC_TOKEN") || "";

  if (!expected || token !== expected) {
    return ContentService
      .createTextOutput(JSON.stringify({ error: "Unauthorized" }))
      .setMimeType(ContentService.MimeType.JSON);
  }

  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var tabNames = ["每日数据总览", "每餐饮食明细", "减脂方案配置"];
  var result = {};

  for (var i = 0; i < tabNames.length; i++) {
    var name = tabNames[i];
    var sheet = ss.getSheetByName(name);
    result[name] = sheet ? sheet.getDataRange().getDisplayValues() : [];
  }

  return ContentService
    .createTextOutput(JSON.stringify(result))
    .setMimeType(ContentService.MimeType.JSON);
}
