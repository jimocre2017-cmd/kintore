/* 配布用の画面（stable/）がそろっていて、自分用の画面とキャッシュを消し合わないか。node test/stable.test.js */
var fs = require('fs'), path = require('path'), assert = require('assert');
var root = path.join(__dirname, '..'), sw = fs.readFileSync(root + '/sw.js', 'utf8'), st = fs.readFileSync(root + '/stable/sw.js', 'utf8');
var files = JSON.parse(st.match(/var FILES = (\[[^\]]*\])/)[1].replace(/'/g, '"'));
files.forEach(function (f) { if (f !== './') assert(fs.existsSync(path.join(root, 'stable', f)), 'stable に無い：' + f); });
var p = function (s) { return s.match(/var PREFIX = '([^']+)'/)[1]; };
assert(p(sw).indexOf(p(st)) !== 0 && p(st).indexOf(p(sw)) !== 0);
assert(/indexOf\(PREFIX\) === 0/.test(sw));
console.log('ok 配布用の画面');
