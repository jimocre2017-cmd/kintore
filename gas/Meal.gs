/**
 * 食事（カロリー・たんぱく質・脂質・炭水化物）の記録 - バックエンド
 * スプレッドシート：食事ログ（初回の呼び出し時に自動で作られる）
 * 食事の内容をざっくり文章で書くと、Gemini が栄養を見積もる（mealEstimate）。見積もりは画面で直してから保存する。
 * 保存は ID で上書きされるので、オフライン中の操作を何度送り直しても安全。
 */

var MSH = '食事ログ';
var MHEAD = ['ID', '日付', '時刻', '区分', '内容', 'kcal', 'たんぱく質g', '脂質g', '炭水化物g', '内訳', '見積もりメモ', '登録日時'];
var MEAL_TYPES = ['朝食', '昼食', '夕食', '間食', '飲酒', 'その他'];
var MFSH = '食事品目';
var MFHEAD = ['ID', '名前', '内容', 'kcal', 'たんぱく質g', '脂質g', '炭水化物g', '内訳', '登録日時', '1回分g']; // 1回分g：【名前】65g のようにグラムで書いたときの換算に使う（空＝名前の「（180g）」から読む）
var MEAL_READY = false;

function ensureMeal_() {
  if (MEAL_READY) return;
  var ss = ss_();
  var sh = ss.getSheetByName(MSH), created = false;
  if (!sh) { sh = ss.insertSheet(MSH); created = true; }
  sh.getRange(1, 1, 1, MHEAD.length).setValues([MHEAD]).setFontWeight('bold').setBackground('#1f2937').setFontColor('#ffffff');
  sh.setFrozenRows(1);
  if (created) [1, 2, 3, 12].forEach(function (c) { sh.getRange(1, c, sh.getMaxRows(), 1).setNumberFormat('@'); });
  var fs = ss.getSheetByName(MFSH);
  if (!fs) fs = ss.insertSheet(MFSH);
  fs.getRange(1, 1, 1, MFHEAD.length).setValues([MFHEAD]).setFontWeight('bold').setBackground('#1f2937').setFontColor('#ffffff');
  fs.setFrozenRows(1);
  MEAL_READY = true;
}

/* ============================================================
 * 品目（よく食べるもの・オリジナルの組み合わせ）：名前で内容と栄養を覚えておく
 * 例：「オリジナルプロテインシェイク」＝プロテイン30g＋牛乳150g＋ヨーグルト100g＋ポカリ粉末12g
 * ============================================================ */

function foodObj_(r) {
  return { id: String(r[0]), name: String(r[1] || ''), text: String(r[2] || ''), kcal: mNum_(r[3]), protein: mNum_(r[4]), fat: mNum_(r[5]), carbs: mNum_(r[6]), items: String(r[7] || ''), grams: mNum_(r[9]) };
}

function mealFoods_() {
  ensureMeal_();
  return rows_(MFSH).filter(function (r) { return String(r[0]).trim() !== ''; }).map(foodObj_)
    .sort(function (a, b) { return a.name < b.name ? -1 : (a.name > b.name ? 1 : 0); });
}

function mealFoodSave(p) {
  ensureMeal_();
  p = p || {};
  var id = String(p.id || '').trim();
  if (!id) throw new Error('IDがありません');
  var name = String(p.name || '').replace(/\s+/g, ' ').trim().slice(0, 30);
  if (!name) throw new Error('品目の名前を入力してください');
  function n(v, label, max) {
    var x = v === '' || v === null || v === undefined ? 0 : Number(v);
    if (isNaN(x) || x < 0 || x > max) throw new Error(label + 'は0〜' + max + 'で入力してください');
    return Math.round(x * 1000) / 1000; // 1gあたりの登録（たんぱく質0.04gなど）でも丸めすぎないよう、小数3桁まで
  }
  var kcal = n(p.kcal, 'カロリー', 6000); // 1gあたりの登録もできるよう、小数1桁まで残す
  if (!kcal) throw new Error('カロリーを入力してください（先にAIで見積もるか、数値を入れてください）');
  var row = [id, name, String(p.text || '').replace(/\r\n?/g, '\n').trim().slice(0, 600), kcal,
    n(p.protein, 'たんぱく質', 500), n(p.fat, '脂質', 500), n(p.carbs, '炭水化物', 1000), String(p.items || '').slice(0, 1500), '', n(p.grams, '1回分の重さ', 5000) || ''];
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var sh = sheet_(MFSH), last = sh.getLastRow(), rowIdx = 0, sameName = 0;
    if (last >= 2) {
      var vs = sh.getRange(2, 1, last - 1, 2).getValues();
      for (var i = 0; i < vs.length; i++) {
        if (String(vs[i][0]) === id) rowIdx = i + 2;
        else if (String(vs[i][1]) === name && !sameName) sameName = i + 2;
      }
    }
    // 同じ名前の品目があれば、そこを上書きする（名前が品目の識別になる）
    if (!rowIdx && sameName) { rowIdx = sameName; row[0] = String(sh.getRange(sameName, 1).getValue()); }
    row[8] = rowIdx ? sh.getRange(rowIdx, 9).getValue() || Utilities.formatDate(new Date(), TZ, 'yyyy/MM/dd HH:mm:ss') : Utilities.formatDate(new Date(), TZ, 'yyyy/MM/dd HH:mm:ss');
    if (rowIdx) sh.getRange(rowIdx, 1, 1, row.length).setValues([row]);
    else sh.getRange(Math.max(last, 1) + 1, 1, 1, row.length).setValues([row]);
    invalidate_(MFSH);
    id = row[0];
  } finally {
    lock.releaseLock();
  }
  return id;
}

function mealFoodDelete(id) {
  ensureMeal_();
  id = String(id || '');
  if (!id) return true;
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var sh = sheet_(MFSH), last = sh.getLastRow();
    if (last >= 2) {
      var ids = sh.getRange(2, 1, last - 1, 1).getValues();
      for (var i = ids.length - 1; i >= 0; i--) if (String(ids[i][0]) === id) sh.deleteRow(i + 2);
    }
    invalidate_(MFSH);
  } finally {
    lock.releaseLock();
  }
  return true;
}

function mNum_(v) { var n = Number(v); return isNaN(n) ? 0 : n; }

function mealObj_(r) {
  return {
    id: String(r[0]), date: ymd_(r[1]), time: String(r[2] || ''), type: String(r[3] || ''), text: String(r[4] || ''),
    kcal: mNum_(r[5]), protein: mNum_(r[6]), fat: mNum_(r[7]), carbs: mNum_(r[8]), items: String(r[9] || ''), note: String(r[10] || '')
  };
}

/** raw＝true のときは、自動の値を重ねずに保存済みの値だけを返す（手入力の保存で、送られなかった項目を今のままにするため） */
function mealGoals_(raw) {
  var p = PropertiesService.getScriptProperties();
  // 減量計画で「来週から」採用した目標カロリーは、その日になったら反映する
  var nx = p.getProperty('MEAL_GOAL_KCAL_NEXT');
  if (nx) {
    try { var o = JSON.parse(nx); if (o.from <= today_()) { mealShiftKcalRange_(p, p.getProperty('MEAL_GOAL_KCAL'), o.kcal); p.setProperty('MEAL_GOAL_KCAL', String(o.kcal)); p.deleteProperty('MEAL_GOAL_KCAL_NEXT'); } }
    catch (e) { p.deleteProperty('MEAL_GOAL_KCAL_NEXT'); }
  }
  function g(k) { var v = Number(p.getProperty(k)); return v > 0 ? v : 0; }
  // kcal・protein・fat＝目安。〜Min＝下限（アンダー）、〜Max＝上限（トップ）。0＝設定なし
  var out = {
    kcal: g('MEAL_GOAL_KCAL'), protein: g('MEAL_GOAL_P'), fat: g('MEAL_GOAL_F'),
    kcalMin: g('MEAL_GOAL_KCAL_MIN'), kcalMax: g('MEAL_GOAL_KCAL_MAX'),
    proteinMin: g('MEAL_GOAL_P_MIN'), proteinMax: g('MEAL_GOAL_P_MAX'),
    fatMin: g('MEAL_GOAL_F_MIN'), fatMax: g('MEAL_GOAL_F_MAX')
  };
  // 自動（体組成＋マスタープラン）。既定はオン。手で保存すると '0'（手入力）になり、「自動」に戻すまで保存した値を使う。自動で出せない項目は保存済みの値のまま
  out.auto = p.getProperty('MEAL_GOAL_AUTO') !== '0';
  if (out.auto && !raw) {
    var a = mealAutoGoals_();
    if (a) { Object.keys(a.goals).forEach(function (k) { if (a.goals[k] > 0) out[k] = a.goals[k]; }); out.autoInfo = a.summary; }
  }
  return out;
}

/** 目標カロリーを変えるとき、下限・上限も同じ幅だけずらす（範囲の幅は保つ）。減量計画の採用で目安だけ変わって範囲とずれるのを防ぐ */
function mealShiftKcalRange_(pr, oldKcal, newKcal) {
  var d = Number(newKcal) - Number(oldKcal);
  if (!(Number(oldKcal) > 0) || !d) return;
  ['MEAL_GOAL_KCAL_MIN', 'MEAL_GOAL_KCAL_MAX'].forEach(function (k) {
    var v = Number(pr.getProperty(k));
    if (v > 0) pr.setProperty(k, String(Math.max(1, Math.round(v + d))));
  });
}

/** 体組成の最新値から、目標の目安を出す（たんぱく質＝体重×1.8g、維持カロリー＝消費の見積もり planEnergy_ と同じ）。体組成が無ければ null */
function mealSuggest_() {
  // 以前の固定の目安（体重×1.8g・消費−500kcal）はやめ、自動の目標（マスタープランの計算）と同じ値を返す
  try {
    var a = mealAutoGoals_(), g = a && a.goals;
    if (!g) return null;
    return { protein: g.protein || null, kcal: g.kcal || null, kcalMin: g.kcalMin || null, kcalMax: g.kcalMax || null, maintenanceKcal: a.energy ? a.energy.kcal : null, basis: a.energy ? a.energy.basis : null };
  } catch (e) { return null; }
}

/** 体組成の最新値とマスタープラン（期・モード）から、1日の目標を自動で出す。計算本体は RoadmapLib.autoMealGoals（画面と共通）。出せないときは null */
/** 減量計画で採用された、今日に効いている1日の目標kcal（減量調整履歴の「採用＝はい」のうち、開始週が今日以前で最新のもの）。
 *  手入力の目標（MEAL_GOAL_KCAL）は手入力モードの値なので、自動計算の目安には使わない（採用の記録が1件も無いときだけ使う） */
function mealAdoptedKcal_(today) {
  try {
    var best = null;
    planTargets_().forEach(function (t) { if (t.from <= today && (!best || t.from > best.from)) best = t; });
    return best ? best.kcal : 0;
  } catch (e) { return 0; }
}

var MEAL_AUTO_MEMO_ = null; // 1回の実行の中で同じ計算を繰り返さない（体組成・計画の読み込みが重いため）
function mealAutoGoals_() {
  if (MEAL_AUTO_MEMO_) return MEAL_AUTO_MEMO_.v;
  var v = mealAutoGoalsCalc_();
  MEAL_AUTO_MEMO_ = { v: v };
  return v;
}
function mealAutoGoalsCalc_() {
  try {
    var logs = bodyGet().logs, bmr = null, p = PropertiesService.getScriptProperties(), today = today_();
    var st = RoadmapLib.bodyState(logs, today), w = st.weightKg != null ? st.weightKg : null, bf = st.fatPct != null ? st.fatPct : null; // 全画面共通の「今の体」
    logs.forEach(function (l) { if (bmr === null && l.bmr !== null) bmr = l.bmr; });
    var en = planEnergy_(bmr), lt = null;
    try { lt = planLatestAdvice_(); } catch (e) {}
    return RoadmapLib.autoMealGoals({
      date: today, decision: roadmapDecisionRead_(), planPhase: p.getProperty('PLAN_PHASE') === 'maintain' ? 'maintain' : 'cut',
      fat7: RoadmapLib.fat7(logs, today), fatPct: bf, weightKg: w, bmr: bmr, activity: en.activity, tdeeKcal: en.tdeeKcal, tdeeBasis: en.tdeeBasis,
      adoptedKcal: mealAdoptedKcal_(today) || Number(p.getProperty('MEAL_GOAL_KCAL')) || 0, adoptedMode: lt && lt.adopted && lt.adjust ? lt.adjust.mode : ''
    });
  } catch (e) { return null; }
}

function mealGet() {
  ensureMeal_();
  var from = addDays_(today_(), -120);
  var logs = rows_(MSH).filter(function (r) { return String(r[0]).trim() !== '' && ymd_(r[1]) >= from; }).map(mealObj_);
  logs.sort(function (a, b) { return a.date === b.date ? (a.time < b.time ? 1 : -1) : (a.date < b.date ? 1 : -1); });
  var ap = mealAutoGoals_(), gl = mealGoals_();
  return { today: today_(), logs: logs, goals: gl, suggest: mealSuggest_(), autoPreview: ap ? { goals: ap.goals, summary: ap.summary, phaseLabel: ap.phaseLabel } : null, foods: mealFoods_(), morning: morningBrief_(logs, gl, ap) };
}

function mealSave(p) {
  ensureMeal_();
  p = p || {};
  var id = String(p.id || '').trim();
  if (!id) throw new Error('IDがありません');
  var date = ymd_(p.date);
  if (!date) throw new Error('日付が正しくありません');
  if (toDays_(date) > toDays_(today_())) throw new Error('未来の日付は記録できません');
  var time = String(p.time || '').trim();
  if (time && !/^([01]?\d|2[0-3]):[0-5]\d$/.test(time)) throw new Error('時刻が正しくありません');
  if (time && time.length === 4) time = '0' + time;
  var type = MEAL_TYPES.indexOf(p.type) >= 0 ? p.type : 'その他';
  function n(v, label, max) {
    var x = v === '' || v === null || v === undefined ? 0 : Number(v);
    if (isNaN(x) || x < 0 || x > max) throw new Error(label + 'は0〜' + max + 'で入力してください');
    return Math.round(x * 10) / 10;
  }
  var kcal = Math.round(n(p.kcal, 'カロリー', 6000));
  var protein = n(p.protein, 'たんぱく質', 500), fat = n(p.fat, '脂質', 500), carbs = n(p.carbs, '炭水化物', 1000);
  var text = String(p.text || '').replace(/\r\n?/g, '\n').trim().slice(0, 600);
  if (!text && !kcal) throw new Error('食事の内容かカロリーを入力してください');
  var items = String(p.items || '').slice(0, 1500), note = String(p.note || '').slice(0, 300);

  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var sh = sheet_(MSH), last = sh.getLastRow(), rowIdx = 0, created = '';
    if (last >= 2) {
      var ids = sh.getRange(2, 1, last - 1, 1).getValues();
      for (var i = 0; i < ids.length; i++) if (String(ids[i][0]) === id) { rowIdx = i + 2; break; }
      if (rowIdx) created = sh.getRange(rowIdx, 12).getValue();
    }
    if (!created) created = Utilities.formatDate(new Date(), TZ, 'yyyy/MM/dd HH:mm:ss');
    var row = [id, date, time, type, text, kcal, protein, fat, carbs, items, note, created];
    if (rowIdx) sh.getRange(rowIdx, 1, 1, row.length).setValues([row]);
    else sh.getRange(Math.max(last, 1) + 1, 1, 1, row.length).setValues([row]);
    invalidate_(MSH);
  } finally {
    lock.releaseLock();
  }
  return id;
}

function mealDelete(id) {
  ensureMeal_();
  id = String(id || '');
  if (!id) return true;
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var sh = sheet_(MSH), last = sh.getLastRow();
    if (last >= 2) {
      var ids = sh.getRange(2, 1, last - 1, 1).getValues();
      for (var i = ids.length - 1; i >= 0; i--) if (String(ids[i][0]) === id) sh.deleteRow(i + 2);
    }
    invalidate_(MSH);
  } finally {
    lock.releaseLock();
  }
  return true;
}

function mealSetGoals(g) {
  g = g || {};
  var pr = PropertiesService.getScriptProperties();
  // 「自動」に戻すだけ：数値は保存しない（自動のあいだは体組成とマスタープランから毎回出す）
  if (g.auto === true) { pr.setProperty('MEAL_GOAL_AUTO', '1'); return mealGoals_(); }
  pr.deleteProperty('MEAL_GOAL_KCAL_NEXT'); // 手で目標を直した時は、予約中の変更を取り消す
  var defs = [
    ['kcal', 'MEAL_GOAL_KCAL', 6000], ['protein', 'MEAL_GOAL_P', 500], ['fat', 'MEAL_GOAL_F', 500],
    ['kcalMin', 'MEAL_GOAL_KCAL_MIN', 6000], ['kcalMax', 'MEAL_GOAL_KCAL_MAX', 6000],
    ['proteinMin', 'MEAL_GOAL_P_MIN', 500], ['proteinMax', 'MEAL_GOAL_P_MAX', 500],
    ['fatMin', 'MEAL_GOAL_F_MIN', 500], ['fatMax', 'MEAL_GOAL_F_MAX', 500]
  ];
  var cur = mealGoals_(true), next = {};
  defs.forEach(function (d) {
    if (!Object.prototype.hasOwnProperty.call(g, d[0])) { next[d[0]] = cur[d[0]]; return; } // 送られなかった項目は今のまま（古いアプリ版との互換）
    var raw = g[d[0]], v = raw === '' || raw === null || raw === undefined ? 0 : Number(raw);
    if (isNaN(v) || v < 0 || v > d[2]) throw new Error('目標は0〜' + d[2] + 'で入力してください（0＝設定なし）');
    next[d[0]] = Math.round(v);
  });
  // 下限 ≤ 目安 ≤ 上限（設定されている項目だけ確認）
  [['kcal', 'カロリー'], ['protein', 'たんぱく質'], ['fat', '脂質']].forEach(function (k) {
    var lo = next[k[0] + 'Min'], t = next[k[0]], hi = next[k[0] + 'Max'];
    if (lo && hi && lo > hi) throw new Error(k[1] + 'の下限が上限より大きくなっています');
    if (lo && t && lo > t) throw new Error(k[1] + 'の下限が目安より大きくなっています');
    if (hi && t && t > hi) throw new Error(k[1] + 'の目安が上限より大きくなっています');
  });
  defs.forEach(function (d) { pr.setProperty(d[1], String(next[d[0]])); });
  pr.setProperty('MEAL_GOAL_AUTO', '0'); // 手で保存した＝手入力モード
  return mealGoals_();
}

/* ============================================================
 * 食事内容 → 栄養の見積もり（Gemini）
 * ============================================================ */

function mealEstimateSystem_() {
  return [
    'あなたは管理栄養士です。ユーザーが書いた「ざっくりした食事の内容」から、日本の一般的な食事を想定して、カロリーとたんぱく質・脂質・炭水化物を見積もります。',
    '',
    '## ルール',
    '- 食品ごとに分けて見積もる（items）。主食・主菜・副菜・汁物・飲み物・調味料や調理油も別の行にする。',
    '- 量が書かれていない場合は、日本の標準的な1人前（ご飯茶碗1杯＝150g、食パン6枚切り1枚＝60g、卵1個＝50g など）で見積もり、amount に想定した量を書く。量が書かれていればそれに従う。',
    '- 外食・コンビニ・市販品は、一般的な値を目安にする。ブランド名が分かる場合はそのおおよその値を使う。',
    '- 調理油・マヨネーズ・ドレッシング・バターなど、見えにくい脂質を見落とさない。揚げ物は衣と吸油を含める。',
    '- お酒は alcohol にアルコール量(g)を入れる（ビール350ml≒14g、ワイン1杯120ml≒11g、日本酒1合≒22g、焼酎・ウイスキー水割り1杯≒10〜12g）。糖質を含む酒は carbs にも入れる。',
    '- 各行の kcal は、たんぱく質×4＋脂質×9＋炭水化物×4＋アルコール×7 に近い値にする（食物繊維などの誤差は許容）。',
    '- 数値は小数1桁まで。たんぱく質・脂質・炭水化物はグラム。',
    '- 推定の確からしさ confidence は「高」「中」「低」のいずれか。量が曖昧、外食、品名が不明なら「中」または「低」にし、note に、何がぶれやすいか（例：油の量、ご飯の量）を1〜2文で書く。',
    '- 食事と無関係な内容や、読み取れない内容のときは items を空にし、note に理由を書く。',
    '- 「登録済みの品目」が渡された場合、食事の内容にその名前（またはほぼ同じ呼び名）が出てきたら、その品目に登録された栄養をそのまま使う（推測し直さない）。「半分」「2杯」「1.5倍」など量の指定があれば、その倍率で栄養を掛ける。登録済みの品目の行は name に品目名を使い、amount に量（例：1回分、×2）を書く。登録済みの品目と、それ以外の食品が混ざっていれば、それ以外だけを見積もる。',
    '- 日本語で、簡潔に。'
  ].join('\n');
}

function mealEstimateSchema_() {
  return {
    type: 'OBJECT',
    properties: {
      items: {
        type: 'ARRAY',
        items: {
          type: 'OBJECT',
          properties: {
            name: { type: 'STRING' },
            amount: { type: 'STRING', description: '想定した量。例：1杯(150g)、2個' },
            kcal: { type: 'NUMBER' }, protein: { type: 'NUMBER' }, fat: { type: 'NUMBER' }, carbs: { type: 'NUMBER' },
            alcohol: { type: 'NUMBER', description: 'アルコール量(g)。無ければ0' }
          },
          required: ['name', 'amount', 'kcal', 'protein', 'fat', 'carbs', 'alcohol']
        }
      },
      confidence: { type: 'STRING' },
      note: { type: 'STRING' }
    },
    required: ['items', 'confidence', 'note']
  };
}

/** AIの出力を整える：数値を丸め、kcal が三大栄養素の計算と大きく食い違う場合は計算値にそろえ、合計を出す */
function mealNormalize_(r) {
  r = r || {};
  function f(v, max) { var x = Number(v); if (isNaN(x) || x < 0) x = 0; return Math.round(Math.min(x, max) * 10) / 10; }
  var items = (r.items || []).slice(0, 30).map(function (it) {
    var p = f(it.protein, 300), fa = f(it.fat, 300), c = f(it.carbs, 600), al = f(it.alcohol, 300), k = f(it.kcal, 4000);
    var calc = p * 4 + fa * 9 + c * 4 + al * 7;
    if (!k || (calc > 0 && Math.abs(k - calc) > Math.max(30, calc * 0.2))) k = calc;
    return { name: String(it.name || '').slice(0, 40), amount: String(it.amount || '').slice(0, 40), kcal: Math.round(k), protein: p, fat: fa, carbs: c, alcohol: al };
  }).filter(function (it) { return it.name; });
  var t = { kcal: 0, protein: 0, fat: 0, carbs: 0 };
  items.forEach(function (it) { t.kcal += it.kcal; t.protein += it.protein; t.fat += it.fat; t.carbs += it.carbs; });
  t.protein = Math.round(t.protein * 10) / 10; t.fat = Math.round(t.fat * 10) / 10; t.carbs = Math.round(t.carbs * 10) / 10;
  var conf = ['高', '中', '低'].indexOf(r.confidence) >= 0 ? r.confidence : '中';
  return { items: items, total: t, confidence: conf, note: String(r.note || '').slice(0, 300) };
}

function mealEstimate(req) {
  req = req || {};
  var text = String(req.text || '').replace(/\r\n?/g, '\n').trim();
  if (text.length < 2) throw new Error('食事の内容を入力してください');
  if (text.length > 600) throw new Error('食事の内容は600文字以内で入力してください');
  var type = MEAL_TYPES.indexOf(req.type) >= 0 ? req.type : 'その他';
  var foods = mealFoods_().slice(0, 60);
  // 【品目名】×N で書いた覚えた品目は、登録値をそのまま足す（AIに推測させない）。【】以外の部分だけAIで見積もる
  var parsed = typeof MealLib !== 'undefined' && MealLib.parseFoods ? MealLib.parseFoods(text, mealFoods_()) : { known: [], free: [] };
  if (parsed.known.length) {
    if (!parsed.free.length) return MealLib.mergeKnown(parsed, null);
    text = parsed.free.join('\n');
  }
  var foodTxt = foods.length ? '\n\n登録済みの品目（1回分の栄養）：\n' + foods.map(function (f) {
    return '- ' + f.name + '：' + f.kcal + 'kcal、たんぱく質' + f.protein + 'g、脂質' + f.fat + 'g、炭水化物' + f.carbs + 'g' + (f.text ? '（内容：' + f.text.replace(/\n/g, ' ').slice(0, 120) + '）' : '');
  }).join('\n') : '';
  var estUser = '区分：' + type + '\n食事の内容：\n' + text + foodTxt;
  // 同じ日に同じ内容を見積もるときは、保存済みの結果を使う（req.force で作り直し）
  // 内訳が空の結果は1回だけ作り直し、それでも空なら保存しない（保存すると、その日は何度押しても同じエラーになるため）
  // 文章の見積もりは軽量モデル（Flash-Lite）を先に使う（メインより数倍速く、混雑もしにくい）。混雑・失敗時は gemini_ がメインへ切り替える
  // 内訳が空のときだけ、メインのモデルでもう1回見積もる
  var estimate = function () {
    var r = gemini_(mealEstimateSystem_(), estUser, mealEstimateSchema_(), null, { lite: true, fast: true });
    if (!mealNormalize_(r).items.length) {
      // 作り直しが上限などで失敗しても、そのエラーではなく「見積もれなかった理由」を返す
      try { var r2 = gemini_(mealEstimateSystem_(), estUser, mealEstimateSchema_(), null, { fast: true }); if (mealNormalize_(r2).items.length) r = r2; } catch (e2) {}
    }
    var nr = mealNormalize_(r);
    if (!nr.items.length) throw new Error(nr.note || '食事の内容から栄養を見積もれませんでした。食べたものをもう少し具体的に書いてください');
    return r;
  };
  var res = aiCached_('mealEst', { u: estUser }, !!req.force, estimate);
  if (!mealNormalize_(res).items.length) res = aiCached_('mealEst', { u: estUser }, true, estimate); // 修正前に保存された空の結果は使わない
  var out = mealNormalize_(res);
  if (!out.items.length) throw new Error(out.note || '食事の内容から栄養を見積もれませんでした。食べたものをもう少し具体的に書いてください');
  out.items.forEach(function (it) { it.line = it.name + (it.amount ? '（' + it.amount + '）' : '') + ' ' + it.kcal + 'kcal P' + it.protein + ' F' + it.fat + ' C' + it.carbs; });
  return parsed.known.length ? MealLib.mergeKnown(parsed, out) : out;
}

/* ============================================================
 * 食事の相談（Gemini）：「今日は同窓会で中華。お酒なしでたくさん食べたい。どうしたらいい？」のような質問に答える
 * 画面から、今日の目標・合計（週平均から割り戻した値）と質問文が届く。ここで直近7日の記録と、今日食べたものを足して答えさせる
 * ============================================================ */

function mealAskSystem_() {
  return [
    'あなたは、減量・筋トレをしている人を支える管理栄養士兼パーソナルトレーナーです。ユーザーの質問に、今日の状況と目標に合わせて、実行できる具体策で答えます。',
    '',
    '## ルール',
    '- 最初に結論を1〜2文（summary）。「食べていい」「控える」の方向をはっきり書く。',
    '- そのあと、場面ごとに短い箇条書き（sections）。外食・会食なら「行く前」「食べるとき（選び方・順番）」「食べたあと」の3つを基本にする。質問に合わせて増減してよい。',
    '- 渡された「今日の目標・ここまでの合計」と「直近7日」を踏まえる。たんぱく質は足りているか、脂質は多めか、など数字に触れて具体的に。',
    '- たくさん食べたい気持ちを否定しない。我慢で押さえるのではなく、「選び方・順番・前後の調整」で満足と目標を両立する案を出す。',
    '- 極端な絶食や食事抜き、「その日だけ0kcal」のような案は出さない。調整は前後の食事で緩やかに（目安：前後で合計200〜300kcal程度）。',
    '- 店の具体的なメニューは分からないので、断定しない。中華なら一般的な料理（例：蒸し鶏、海鮮と野菜の炒め、スープ、春巻き、炒飯、麻婆豆腐、酢豚、唐揚げ）の傾向で書き、「店のメニューに合わせて読み替えて」と添える。存在しない料理名を店の名物として書かない。',
    '- お酒を飲まない前提のときは、飲み物は無糖のお茶・水・炭酸水を勧める（甘い飲料は控える）。',
    '- estimate には、想定される食事の概算（例：「1,200〜1,600kcal、脂質50〜70g前後」）を書く。ぶれが大きいことも一言添える。',
    '- 体調や持病が絡みそうなときは断定せず、医師に相談するよう一言添える。',
    '- 日本語で、簡潔に。各項目は1文で。全体で800字以内。'
  ].join('\n');
}

function mealAskSchema_() {
  return {
    type: 'OBJECT',
    properties: {
      summary: { type: 'STRING' },
      sections: { type: 'ARRAY', items: { type: 'OBJECT', properties: { title: { type: 'STRING' }, points: { type: 'ARRAY', items: { type: 'STRING' } } }, required: ['title', 'points'] } },
      estimate: { type: 'STRING' }
    },
    required: ['summary', 'sections', 'estimate']
  };
}

/** 相談AIに渡す「マスタープランの1日の範囲」。食事画面の自動の目標と同じ計算（RoadmapLib.autoMealGoals）。出せないときは空 */
function mealAskPlanLine_() {
  var a = mealAutoGoals_(), g = a && a.goals;
  if (!g || !g.kcal) return '';
  function r(k, u) { return g[k] ? g[k + 'Min'] + '〜' + g[k + 'Max'] + u + '（目安' + g[k] + u + '）' : ''; }
  var parts = [['kcal', 'カロリー', 'kcal'], ['protein', 'たんぱく質', 'g'], ['fat', '脂質', 'g']].map(function (k) { var t = r(k[0], k[2]); return t ? k[1] + ' ' + t : ''; }).filter(function (x) { return x; });
  return '\n\nマスタープランの1日の範囲（' + (a.phaseLabel || '') + '。決定済みの値なので、別の数値を提案しない）：' + parts.join('、');
}

function mealAsk(req) {
  req = req || {};
  var q = String(req.question || '').replace(/\r\n?/g, '\n').trim();
  if (q.length < 4) throw new Error('相談したい内容を入力してください');
  if (q.length > 800) throw new Error('相談の内容は800文字以内で入力してください');
  var today = today_(), c = req.ctx || {}, lines = [];
  function n(v) { v = Number(v); return isNaN(v) || v < 0 ? 0 : Math.round(v * 10) / 10; }
  var tg = c.targets || {}, tt = c.totals || {};
  [['kcal', 'カロリー', 'kcal'], ['protein', 'たんぱく質', 'g'], ['fat', '脂質', 'g'], ['carbs', '炭水化物', 'g']].forEach(function (k) {
    var x = tg[k[0]] || {}, ref = n(x.ref), lo = n(x.lo), hi = n(x.hi);
    if (!ref && !lo && !hi) return;
    lines.push('- ' + k[1] + '：今日の目標 ' + (ref || '–') + k[2] + (lo ? '（下限' + lo + '）' : '') + (hi ? '（上限' + hi + '）' : '') + '、ここまで ' + n(tt[k[0]]) + k[2]);
  });
  var d = mealGet(), eaten = d.logs.filter(function (l) { return l.date === today; }).map(function (l) { return l.type + '：' + String(l.text || '').replace(/\n/g, ' ').slice(0, 60) + '（' + l.kcal + 'kcal P' + l.protein + ' F' + l.fat + '）'; });
  var w = aiMeal_(today);
  var ctx = '今日（' + today + '）の目標と、ここまでの合計：\n' + (lines.join('\n') || '（目標未設定）')
    + '\n\n今日これまでに食べたもの：\n' + (eaten.join('\n') || '（まだ記録なし）')
    + (w ? '\n\n直近7日（記録した日だけ）：平均 ' + w.averagePerLoggedDay.kcal + 'kcal、たんぱく質' + w.averagePerLoggedDay.protein + 'g、脂質' + w.averagePerLoggedDay.fat + 'g、脂質エネルギー比' + w.fatEnergyPercent + '%' : '')
    + mealAskPlanLine_();
  var askUser = ctx + '\n\n## 相談\n' + q;
  var res = aiCached_('mealAsk', { u: askUser }, !!req.force, function () { return gemini_(mealAskSystem_(), askUser, mealAskSchema_(), null, { fast: true }); });
  var secs = (res.sections || []).slice(0, 6).map(function (s) {
    return { title: String(s.title || '').slice(0, 30), points: (s.points || []).slice(0, 8).map(function (x) { return String(x).slice(0, 200); }) };
  }).filter(function (s) { return s.points.length; });
  var summary = String(res.summary || '').slice(0, 400);
  if (!summary && !secs.length) throw new Error('回答を作れませんでした。もう少し具体的に書いてもう一度お試しください');
  return { summary: summary, sections: secs, estimate: String(res.estimate || '').slice(0, 200) };
}

/* ============================================================
 * 1日の食事のAI分析（Gemini）：その日に食べた物の内訳から、多い・少ないの原因と、減らす・増やす具体策を出す
 * 画面の「ルール判定のコメント」を、食べた物に合わせて具体化したもの
 * ============================================================ */

function mealReviewSystem_() {
  return [
    'あなたは、減量・筋トレをしている人を支える管理栄養士です。1日の食事記録と目標を見て、食べた物に合わせた具体的な助言をします。',
    '',
    '## ルール',
    '- summary：その日の状態を1〜2文で。カロリー・たんぱく質・脂質のどれが目標に対して多い／少ないか（数字つき）。',
    '- causes：多い栄養素（特に脂質・カロリー）の原因になっている食べ物を、記録に書かれた物だけから、寄与の大きい順に最大4件。例：「唐揚げ（昼食）：脂質18g。脂質全体の約3割」。記録にない物を原因にしない。',
    '- actions：減らす・増やす方法を、実際に食べた物に合わせて具体的に最大5件。置き換え案（例：唐揚げ→焼き鳥のむね・塩）、量の調整、調理法、足すべき食品（たんぱく質が少ないとき）を書く。1件1文。',
    '- nextMeal：「まだ今日が終わっていない」と渡された場合は、次の食事で何を選ぶと目標に近づくかを1〜2文で。終わった日・過去の日は、明日に向けた一言。',
    '- 「今日の目標」は週平均から割り戻した値なので、その数字を基準に評価する。下限・上限があればそれも使う。',
    '- 記録が少なく判断できないときは、その旨を summary に書き、無理に原因を作らない。',
    '- 極端な絶食・食事抜きは勧めない。体調や持病が絡みそうなときは断定しない。',
    '- 日本語で簡潔に。全体で700字以内。'
  ].join('\n');
}

function mealReviewSchema_() {
  return {
    type: 'OBJECT',
    properties: {
      summary: { type: 'STRING' },
      causes: { type: 'ARRAY', items: { type: 'STRING' } },
      actions: { type: 'ARRAY', items: { type: 'STRING' } },
      nextMeal: { type: 'STRING' }
    },
    required: ['summary', 'causes', 'actions', 'nextMeal']
  };
}

function mealReview(req) {
  req = req || {};
  var date = /^\d{4}\/\d{2}\/\d{2}$/.test(String(req.date || '')) ? req.date : today_();
  var d = mealGet(), logs = d.logs.filter(function (l) { return l.date === date; }).sort(function (a, b) { return (a.time || '99') < (b.time || '99') ? -1 : 1; });
  if (!logs.length) throw new Error('この日の食事の記録がありません');
  function n(v) { v = Number(v); return isNaN(v) || v < 0 ? 0 : Math.round(v * 10) / 10; }
  var c = req.ctx || {}, tg = c.targets || {}, lines = [];
  [['kcal', 'カロリー', 'kcal'], ['protein', 'たんぱく質', 'g'], ['fat', '脂質', 'g'], ['carbs', '炭水化物', 'g']].forEach(function (k) {
    var x = tg[k[0]] || {}, ref = n(x.ref), lo = n(x.lo), hi = n(x.hi);
    if (ref || lo || hi) lines.push('- ' + k[1] + '：目標 ' + (ref || '–') + k[2] + (lo ? '（下限' + lo + '）' : '') + (hi ? '（上限' + hi + '）' : ''));
  });
  var tot = { kcal: 0, protein: 0, fat: 0, carbs: 0 };
  var rec = logs.map(function (l) {
    tot.kcal += l.kcal; tot.protein += l.protein; tot.fat += l.fat; tot.carbs += l.carbs;
    return '【' + l.type + (l.time ? ' ' + l.time : '') + '】' + String(l.text || '').replace(/\n/g, ' ').slice(0, 120) + '　合計 ' + l.kcal + 'kcal P' + l.protein + ' F' + l.fat + ' C' + l.carbs
      + (l.items ? '\n内訳：\n' + String(l.items).slice(0, 700) : '');
  });
  var partial = date === today_() && !!c.partial;
  var ctx = '日付：' + date + (partial ? '（まだ1日の途中）' : '（1日が終わった／過去の日）') + '\n\n目標：\n' + (lines.join('\n') || '（目標未設定）')
    + '\n\nここまでの合計：' + Math.round(tot.kcal) + 'kcal、たんぱく質' + n(tot.protein) + 'g、脂質' + n(tot.fat) + 'g、炭水化物' + n(tot.carbs) + 'g\n\n食事の記録：\n' + rec.join('\n\n');
  // コメント生成は軽量モデル。同じ日・同じ記録なら保存済みの分析を使う（req.force で作り直し）
  var res = aiCached_('mealReview', { u: ctx }, !!req.force, function () { return gemini_(mealReviewSystem_(), ctx, mealReviewSchema_(), null, { lite: true, fast: true }); });
  function arr(a, max) { return (a || []).slice(0, max).map(function (x) { return String(x).slice(0, 220); }).filter(function (x) { return x; }); }
  var out = { summary: String(res.summary || '').slice(0, 400), causes: arr(res.causes, 4), actions: arr(res.actions, 5), nextMeal: String(res.nextMeal || '').slice(0, 300) };
  if (!out.summary && !out.actions.length) throw new Error('分析を作れませんでした。もう一度お試しください');
  return out;
}

/** 動作確認用：エディタから実行して、シートが作られ読み書きできるか確かめる（テスト記録は削除される） */
function mealTest() {
  var id = 'meal-test-' + uuid_();
  mealSave({ id: id, date: today_(), time: '12:00', type: '昼食', text: 'テスト', kcal: 500, protein: 30, fat: 15, carbs: 60 });
  var g = mealGet().logs.filter(function (x) { return x.id === id; })[0];
  Logger.log('テスト記録: ' + JSON.stringify(g));
  mealDelete(id);
  Logger.log('テスト記録を削除しました');
}

/** 動作確認用：Gemini による見積もりを試す（実行ログに結果が出る。記録は作られない） */
function mealEstimateTest() {
  var r = mealEstimate({ type: '昼食', text: 'コンビニの鮭おにぎり2個とサラダチキン1個、野菜ジュース' });
  Logger.log(JSON.stringify(r));
}

/**
 * AIトレーナーに渡す食事の要約。記録が無い・読めない場合は null
 * 直近7日の1日ごとの合計、記録した日の平均、今日の合計、目標との差
 */
function aiMeal_(today) {
  try {
    var d = mealGet(), from = addDays_(today, -7), days = {}, tday = null;
    d.logs.forEach(function (l) {
      if (l.date === today) { tday = tday || { kcal: 0, protein: 0, fat: 0, carbs: 0, meals: 0 }; tday.kcal += l.kcal; tday.protein += l.protein; tday.fat += l.fat; tday.carbs += l.carbs; tday.meals++; return; }
      if (l.date < from || l.date >= today) return; // 平均は今日（途中）を除く直近7日。食事を記録した日はすべて数える（画面と同じ）
      var x = days[l.date] = days[l.date] || { kcal: 0, protein: 0, fat: 0, carbs: 0, meals: 0 };
      x.kcal += l.kcal; x.protein += l.protein; x.fat += l.fat; x.carbs += l.carbs; x.meals++;
    });
    var keys = Object.keys(days).sort();
    if (!keys.length) return null;
    var avg = { kcal: 0, protein: 0, fat: 0, carbs: 0 };
    keys.forEach(function (k) { ['kcal', 'protein', 'fat', 'carbs'].forEach(function (f) { avg[f] += days[k][f]; }); });
    ['kcal', 'protein', 'fat', 'carbs'].forEach(function (f) { avg[f] = r1_(avg[f] / keys.length); });
    keys.forEach(function (k) { ['kcal', 'protein', 'fat', 'carbs'].forEach(function (f) { days[k][f] = r1_(days[k][f]); }); });
    var fatPct = avg.kcal ? Math.round(avg.fat * 9 / avg.kcal * 100) : null;
    return {
      daysLogged: keys.length, perDay: days, averagePerLoggedDay: avg, fatEnergyPercent: fatPct,
      today: tday, goals: d.goals,
      note: '今日を除く直近7日のうち、記録した日だけの平均（「これで全部」と確認した、食べていない日は0kcalとして入る）。記録が抜けた日は、画面で利用者に確認している'
    };
  } catch (e) {
    return null;
  }
}
