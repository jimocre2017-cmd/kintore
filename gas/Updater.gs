/**
 * アプリ更新の受け取り（全アプリ共通の部品。正本は haifu-center/client/Updater.gs）
 * - 渡した先のGASに入れておくと、配布センターから新しい版を受け取り、貼り替えなしで動く
 * - 導入コードが入っていないGAS（持ち主の本番など）では何もしない。今までどおり、置いてあるコードで動く
 * - 新しい版が壊れている・受け取れないときは、前の版 → 最初に入っていたコードの順に戻る
 */
var UPD_SHEET = 'アプリ更新';
var UPD_CHUNK_CACHE = 90000, UPD_CHUNK_CELL = 45000;
var UPD_LOADED_ = null; // 1回の実行の中で読み直さない

/* ---- 入口：各アプリの関数の先頭から呼ぶ。null のときは、置いてあるコードで続ける ---- */
function updDispatch_(name, args) {
  var pr = PropertiesService.getScriptProperties();
  if (!pr.getProperty('UPD_KEY')) return null;
  if (pr.getProperty('UPD_STOPPED') === '1') return { value: updStoppedValue_(name) };
  var app = updLoad_();
  if (!app && updCheckSoon_()) app = updLoad_();
  if (!app || typeof app[name] !== 'function') return null;
  var list = Array.prototype.slice.call(args || []);
  var value = app[name].apply(null, list);
  // 画面が先に新しくなり、サーバーがまだ知らない操作だったとき：すぐ更新を取りに行って1回だけやり直す
  // （知らない操作は何も実行されていないので、やり直しても二重にはならない）
  if (name === 'doPost' && updUnknownOp_(value) && updCheckSoon_()) {
    app = updLoad_();
    if (app && typeof app.doPost === 'function') value = app.doPost.apply(null, list);
  }
  return { value: value };
}

function updUnknownOp_(out) {
  try { var j = JSON.parse(out.getContent()); return j.ok === false && /^不明な操作：/.test(String(j.error)); } catch (e) { return false; }
}

function updStoppedValue_(name) {
  if (name !== 'doPost') return undefined;
  return ContentService.createTextOutput(JSON.stringify({ ok: false, error: 'このアプリの利用は停止されています。提供元に連絡してください（記録はスプレッドシートに残っています）' })).setMimeType(ContentService.MimeType.JSON);
}

/* ---- 導入（最初に1回） ---- */
function menuUpdSetup() {
  var ui = SpreadsheetApp.getUi();
  var r = ui.prompt('導入コードを入れる', '提供元から受け取った導入コードを貼り付けてください。\n以後、提供元が配る新しいプログラムが自動で入り、このスプレッドシートの上で動きます。', ui.ButtonSet.OK_CANCEL);
  if (r.getSelectedButton() !== ui.Button.OK) return;
  ui.alert(updSetup(r.getResponseText()));
}

function updSetup(code) {
  var c;
  try { c = JSON.parse(Utilities.newBlob(Utilities.base64DecodeWebSafe(String(code).replace(/\s/g, ''))).getDataAsString('UTF-8')); } catch (e) { c = null; }
  if (!c || !/^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(c.u) || !/^[0-9a-f]{64}$/.test(c.k) || !/^[\w-]+$/.test(c.a)) throw new Error('導入コードが正しくありません。最初から最後まで貼り付けてください');
  var pr = PropertiesService.getScriptProperties();
  var set = { UPD_URL: c.u, UPD_KEY: c.k, UPD_APP: c.a };
  if (/^https:\/\//.test(c.w || '')) set.APP_URL = c.w;
  pr.setProperties(set);
  pr.deleteProperty('UPD_STOPPED');
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'updTick') ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('updTick').timeBased().everyHours(1).create();
  var res = updCheck_();
  return res.error ? '導入コードを保存しました。更新の確認はできませんでした（1時間ごとにやり直します）：' + res.error : '設定しました。いまの版：' + (pr.getProperty('UPD_VER') || '最初に入っていた版');
}

/* ---- 更新の確認 ---- */
/** 1時間ごとのトリガー */
function updTick() {
  var r = updCheck_();
  if (r.error) Logger.log('更新の確認に失敗：' + r.error);
}

/** 5分に1回までに抑えて、すぐ確認する。新しい版が入ったら true */
function updCheckSoon_() {
  var ca = CacheService.getScriptCache();
  if (ca.get('upd_soon')) return false;
  ca.put('upd_soon', '1', 300);
  return updCheck_().updated === true;
}

function updCheck_() {
  var lock = LockService.getUserLock();
  if (!lock.tryLock(5000)) return { updated: false, error: 'ほかの確認が動いています' };
  try {
    var pr = PropertiesService.getScriptProperties(), have = pr.getProperty('UPD_VER') || '';
    var j = updCall_({ act: 'check', have: have });
    if (j.stopped) { pr.setProperty('UPD_STOPPED', '1'); return { updated: false }; }
    pr.deleteProperty('UPD_STOPPED');
    if (!j.ver || j.ver === have || j.ver === pr.getProperty('UPD_BAD')) return { updated: false };
    var g = updCall_({ act: 'get', ver: j.ver });
    try {
      if (updSha_(g.code) !== g.sha) throw new Error('受け取ったプログラムが途中で欠けています');
      updSelfTest_(updCompile_(updUnzip_(g.code)));
    } catch (e) {
      // 途中で欠けただけなら次回やり直す。中身が動かない版は、同じ版を取りに行き続けない
      if (!/欠けています/.test(e.message)) { pr.setProperty('UPD_BAD', j.ver); try { updCall_({ act: 'fail', ver: j.ver, msg: String(e.message).slice(0, 200) }); } catch (e2) {} }
      throw e;
    }
    updSave_(j.ver, g.code, g.sha);
    UPD_LOADED_ = null;
    try { updCall_({ act: 'check', have: j.ver }); } catch (e3) {} // 入ったことを知らせる
    return { updated: true };
  } catch (err) {
    return { updated: false, error: String(err && err.message || err) };
  } finally {
    lock.releaseLock();
  }
}

function updCall_(body) {
  var pr = PropertiesService.getScriptProperties();
  body.key = pr.getProperty('UPD_KEY'); body.app = pr.getProperty('UPD_APP');
  var res = UrlFetchApp.fetch(pr.getProperty('UPD_URL'), { method: 'post', contentType: 'application/json', payload: JSON.stringify(body), muteHttpExceptions: true });
  if (res.getResponseCode() !== 200) throw new Error('配布センターにつながりません（' + res.getResponseCode() + '）');
  var j;
  try { j = JSON.parse(res.getContentText()); } catch (e) { throw new Error('配布センターの返事を読めません'); }
  if (!j.ok) throw new Error(j.error || '配布センターのエラー');
  return j;
}

/* ---- 保存と読み込み（code は gzip → base64 の文字列） ---- */
function updSpread_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  return ss || SpreadsheetApp.openById(PropertiesService.getScriptProperties().getProperty('SPREADSHEET_ID'));
}

function updSave_(ver, code, sha) {
  var ss = updSpread_(), sh = ss.getSheetByName(UPD_SHEET);
  if (!sh) { sh = ss.insertSheet(UPD_SHEET); sh.hideSheet(); }
  // 1行目＝いまの版、2行目＝1つ前の版。A:版 B:指紋 C以降:本体（先頭の b は、数式と間違われないための印）
  var prev = sh.getLastRow() ? sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0] : null;
  var row = [ver, sha];
  for (var i = 0; i < code.length; i += UPD_CHUNK_CELL) row.push('b' + code.slice(i, i + UPD_CHUNK_CELL));
  var rows = prev && String(prev[0]) !== ver && prev[0] ? [row, prev.slice()] : [row];
  var w = Math.max.apply(null, rows.map(function (r) { return r.length; }));
  rows.forEach(function (r) { while (r.length < w) r.push(''); });
  if (sh.getMaxColumns() < w) sh.insertColumnsAfter(sh.getMaxColumns(), w - sh.getMaxColumns());
  sh.clearContents();
  sh.getRange(1, 1, rows.length, w).setNumberFormat('@').setValues(rows);
  SpreadsheetApp.flush();
  PropertiesService.getScriptProperties().setProperty('UPD_VER', ver);
  updCachePut_(ver, code);
}

function updCachePut_(ver, code) {
  var o = {}, n = Math.ceil(code.length / UPD_CHUNK_CACHE);
  for (var i = 0; i < n; i++) o['upd_' + ver + '_' + i] = code.slice(i * UPD_CHUNK_CACHE, (i + 1) * UPD_CHUNK_CACHE);
  o['upd_' + ver + '_n'] = String(n);
  try { CacheService.getScriptCache().putAll(o, 21600); } catch (e) {}
}

function updCacheGet_(ver) {
  var ca = CacheService.getScriptCache(), n = Number(ca.get('upd_' + ver + '_n') || 0), keys = [];
  if (!n) return null;
  for (var i = 0; i < n; i++) keys.push('upd_' + ver + '_' + i);
  var got = ca.getAll(keys), out = '';
  for (i = 0; i < n; i++) { if (!got[keys[i]]) return null; out += got[keys[i]]; }
  return out;
}

function updLoad_() {
  if (UPD_LOADED_) return UPD_LOADED_;
  var ver = PropertiesService.getScriptProperties().getProperty('UPD_VER');
  if (!ver) return null;
  var code = updCacheGet_(ver);
  if (code) { try { return (UPD_LOADED_ = updCompile_(updUnzip_(code))); } catch (e) { Logger.log('控えの読み込みに失敗：' + e); } }
  var sh = updSpread_().getSheetByName(UPD_SHEET);
  if (!sh || !sh.getLastRow()) return null;
  var rows = sh.getRange(1, 1, sh.getLastRow(), sh.getLastColumn()).getValues();
  for (var i = 0; i < rows.length; i++) {
    try {
      code = rows[i].slice(2).filter(String).map(function (s) { return String(s).slice(1); }).join('');
      if (updSha_(code) !== String(rows[i][1])) throw new Error('指紋が合いません');
      var app = updCompile_(updUnzip_(code));
      if (i === 0) updCachePut_(ver, code);
      return (UPD_LOADED_ = app);
    } catch (e2) { Logger.log('版 ' + rows[i][0] + ' を読めません：' + e2); }
  }
  return null;
}

function updUnzip_(b64) { return Utilities.ungzip(Utilities.newBlob(Utilities.base64Decode(b64), 'application/x-gzip')).getDataAsString('UTF-8'); }
function updSha_(s) { return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(s), Utilities.Charset.UTF_8).map(function (b) { return ('0' + (b & 255).toString(16)).slice(-2); }).join(''); }
function updCompile_(src) { return new Function(src)(); }

/** 受け取った版が最低限動くか：合言葉なしの呼び出しを、エラーとして正しく断れること */
function updSelfTest_(app) {
  if (!app || typeof app.doPost !== 'function') throw new Error('doPost がありません');
  var j = JSON.parse(app.doPost({ postData: { contents: '{"fn":"ping","token":"x"}' } }).getContent());
  if (j.ok !== false || !/^AUTH/.test(j.error)) throw new Error('自己点検に失敗しました');
}
