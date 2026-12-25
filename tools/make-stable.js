/* 配布用の画面（stable/）を、いまの画面から作り直す。自分で試し終わり、新しい版を配ると決めたときだけ実行する：node tools/make-stable.js
 * 渡した先は stable/ を開く。自分用（ルート）を直しても、これを実行するまで渡した先の画面は変わらない */
var fs = require('fs'), path = require('path');
var root = path.join(__dirname, '..'), out = path.join(root, 'stable');
var sw = fs.readFileSync(path.join(root, 'sw.js'), 'utf8');
var files = JSON.parse(sw.match(/var FILES = (\[[^\]]*\])/)[1].replace(/'/g, '"')).filter(function (f) { return f !== './'; });
fs.rmSync(out, { recursive: true, force: true }); fs.mkdirSync(out);
files.forEach(function (f) { fs.copyFileSync(path.join(root, f), path.join(out, f)); });
var sw2 = sw.replace("var PREFIX = 'kt-v'", "var PREFIX = 'kt-stable-v'");
if (sw2 === sw) throw new Error('sw.js の PREFIX が見つかりません');
fs.writeFileSync(path.join(out, 'sw.js'), sw2);
console.log('stable/ を作り直しました（' + (files.length + 1) + 'ファイル）');
