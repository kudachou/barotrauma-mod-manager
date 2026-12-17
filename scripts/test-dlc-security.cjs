/**
 * DLC 与安全检查后端自检（合成样本，只写系统临时目录或 TEMP 指定的目录）。
 *
 * 运行：node scripts/test-dlc-security.cjs
 * 建议把 TEMP / TMP 指到一个专门且已加白名单的目录。
 * 所有样本都在临时目录里生成，结束时删除；不会碰真实游戏目录。
 */
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { freshDir } = require('./_tmpdir.cjs');
const config = require('../electron/services/config');
const security = require('../electron/services/security');
const securityWhitelist = require('../electron/services/securitywhitelist');

let failures = 0;
function ok(cond, msg) {
  console.log('  ' + (cond ? 'PASS' : 'FAIL') + '  ' + msg);
  if (!cond) failures++;
}

function put(root, rel, data) {
  const abs = path.join(root, rel);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, data);
  return abs;
}

async function main() {
  const TMP = freshDir(path.join(__dirname, '..', 'tmp-test'));
  try {
    /* =============================== DLC =============================== */
    console.log('\n[dlc] DLC 识别、读取与合集保留');
    const gameDir = path.join(TMP, 'game');
    const localDir = path.join(gameDir, 'LocalMods');
    const installedDir = path.join(TMP, 'installed');
    const dlcDir = path.join(gameDir, 'DLC', 'Home & Harbor');
    put(gameDir, 'DLC/Home & Harbor/filelist.xml',
      '<contentpackage name="Home &amp; Harbor Expansion" modversion="1.28.1.0" gameversion="1.15.34.1" corepackage="False">\n' +
      '  <Item file="%ModDir%/x.xml" />\n' +
      '</contentpackage>');
    put(gameDir, 'DLC/Home & Harbor/Content/x.xml', '<Infrastructure />');
    put(gameDir, 'LocalMods/MyMod/filelist.xml', '<contentpackage name="My Mod" modversion="1.0" />');
    put(gameDir, 'LocalMods/DLC/Trap/filelist.xml', '<contentpackage name="Trap Mod" modversion="1.0" />');
    put(installedDir, '1234567890/filelist.xml', '<contentpackage name="WS Sample" modversion="2.0" />');

    const settings = {
      gameDir,
      localModsDir: localDir,
      installedWorkshopDir: installedDir,
      configPlayerPath: path.join(gameDir, 'config_player.xml')
    };

    ok(config.classifyDlcPath('DLC/Home & Harbor/filelist.xml', settings) === 'Home & Harbor',
      '相对 DLC 路径可识别并取出文件夹名');
    ok(config.classifyDlcPath('DLC/Home &amp; Harbor/filelist.xml', settings) === 'Home & Harbor',
      '带 XML 实体的 DLC 路径也可识别');
    ok(config.classifyDlcPath('DLC/Home & Harbor/filelist.xml', {}) === 'Home & Harbor',
      '没有 gameDir 时退回路径形状判断');
    ok(config.classifyDlcPath('D:/x/LocalMods/DLC/Trap/filelist.xml', {}) === null,
      'LocalMods 里的同名 DLC 文件夹不算 DLC');
    ok(config.classifyDlcPath('D:/x/WorkshopMods/Installed/DLC/Trap/filelist.xml', {}) === null,
      'Installed 里的同名 DLC 文件夹不算 DLC');
    ok(config.classifyDlcPath('DLC/Home & Harbor/other.xml', settings) === null,
      '只认 DLC/<文件夹>/filelist.xml');

    fs.writeFileSync(settings.configPlayerPath, [
      '<?xml version="1.0" encoding="utf-8"?>',
      '<settings>',
      '  <contentpackages>',
      '    <!--Vanilla-->',
      '    <corepackage',
      '      path="Content/ContentPackages/Vanilla.xml" />',
      '    <regularpackages>',
      '      <package',
      '        path="LocalMods/OldMod/filelist.xml" />',
      '      <!-- <package path="DLC/Home &amp; Harbor/filelist.xml" /> -->',
      '      <package',
      '        path="DLC/Home &amp; Harbor/filelist.xml" />',
      '      <package',
      '        path="LocalMods/DLC/Trap/filelist.xml" />',
      '      <package',
      '        path="DLC/Home &amp; Harbor/filelist.xml" />',
      '    </regularpackages>',
      '  </contentpackages>',
      '  <language>zh</language>',
      '</settings>',
      ''
    ].join('\n'), 'utf8');

    const before = config.readAppliedPackages(settings);
    ok(before.available === true, '读取含 DLC 的 config 可用');
    const dlcsBefore = before.entries.filter((e) => e.type === 'dlc');
    ok(dlcsBefore.length === 2 &&
      dlcsBefore.every((e) => e.folder === 'Home & Harbor' && e.name === 'Home & Harbor Expansion'),
      '读取 DLC 条目：文件夹名与 filelist 真名（XML 实体已还原）');
    ok(before.entries.some((e) => e.type === 'local' && e.name === 'Trap') &&
      !dlcsBefore.some((e) => e.folder === 'Trap'),
      'LocalMods/DLC/Trap 仍按本地 mod 读取，没有混入 DLC');
    ok(!before.entries.some((e) => e.type === 'local' && e.name === 'Home & Harbor'),
      'DLC 没有混进本地 mod 条目');

    const originalConfig = fs.readFileSync(settings.configPlayerPath, 'utf8');
    const entries = [
      { type: 'workshop', id: '1234567890', name: 'WS 样本' },
      { type: 'local', name: 'MyMod' }
    ];
    const apply1 = config.applyToGame(settings, entries);
    ok(apply1.changed === true && apply1.count === 2 && apply1.dlcCount === 1,
      '应用合集：count 只算用户条目，DLC 另行统计');
    ok(apply1.missing.length === 0, '合成样本的工坊 / 本地条目都存在，不报 missing');
    ok(apply1.preservedDlcs.length === 1 && apply1.preservedDlcs[0] === 'Home & Harbor Expansion',
      '保留当前已启用的 DLC，并带上真实名称');

    const afterRaw = fs.readFileSync(settings.configPlayerPath, 'utf8');
    const after = config.readAppliedPackages(settings);
    const sig = after.entries
      .map((e) => (e.type === 'dlc' ? 'dlc:' + e.folder : e.type + ':' + (e.id || e.name)))
      .join('|');
    ok(sig === 'workshop:1234567890|local:MyMod|dlc:Home & Harbor',
      '用户条目按合集替换，DLC 追加在最后且只留一份（实际 ' + sig + '）');
    ok(!afterRaw.includes('OldMod') && !afterRaw.includes('LocalMods/DLC/Trap'),
      '旧的合集条目与本地 mod 被替换掉');
    ok(afterRaw.includes('path="DLC/Home &amp; Harbor/filelist.xml"'),
      '写回的 DLC 路径沿用相对写法并正确转义 &');
    ok(afterRaw.includes('<language>zh</language>'), 'contentpackages 之外的设置原样保留');
    ok(fs.existsSync(settings.configPlayerPath + '.bak') &&
      fs.readFileSync(settings.configPlayerPath + '.bak', 'utf8') === originalConfig,
      '应用前已备份原 config（.bak）');

    const apply2 = config.applyToGame(settings, entries);
    ok(apply2.changed === false && apply2.dlcCount === 1 &&
      fs.readFileSync(settings.configPlayerPath, 'utf8') === afterRaw,
      '再次应用同样内容：文件不变，DLC 仍保留一份');
    ok(fs.readFileSync(settings.configPlayerPath + '.bak', 'utf8') === originalConfig,
      '内容没变时不覆盖原始备份');

    fs.writeFileSync(settings.configPlayerPath,
      '<settings><contentpackages><regularpackages></regularpackages></contentpackages></settings>', 'utf8');
    const notEnabled = config.applyToGame(settings, [{ type: 'local', name: 'MyMod' }]);
    const afterNone = config.readAppliedPackages(settings);
    ok(notEnabled.dlcCount === 0 && !afterNone.entries.some((e) => e.type === 'dlc'),
      '原本没启用的 DLC 不会被自动启用（目录存在也不加入）');

    /* ============================ 安全检查 ============================ */
    console.log('\n[security] 离线静态扫描（合成样本）');
    const secDir = path.join(TMP, 'sec');
    const sg = path.join(secDir, 'game');
    const sl = path.join(sg, 'LocalMods');
    const sInstalled = path.join(secDir, 'installed');
    const badDir = path.join(sl, 'BadMod');
    const cleanDir = path.join(sl, 'CleanMod');
    const pluginDir = path.join(sl, 'PluginMod');

    put(sg, 'LocalMods/BadMod/filelist.xml', [
      '<contentpackage name="Bad Sample" modversion="1.0" gameversion="1.15.40.0">',
      '  <Item file="%ModDir%/Scripts/evil.lua" />',
      '  <Item path="../Outside/evil.lua" />',
      '</contentpackage>'
    ].join('\n'));

    const luaText = [
      '-- synthetic sample only, never executed',
      'os' + '.execute("echo one")',
      'local out = io' + '.popen("echo two"):read("*a")',
      'local p = CL' + '.System.Diagnostics.Process',
      'local loader = load' + 'string("return 1")',
      'local f = io' + '.open("C:/Temp/sample.txt", "w")',
      'os' + '.remove("C:/Temp/sample.txt")',
      'os' + '.execute("echo three")',
      'local lib = package' + '.loadlib("foo.dll", "luaopen_foo")',
      'local asm = CL' + '.System.Reflection.Assembly',
      'local http = CL' + '.System.Net.Http.HttpClient',
      'local reg = CL' + '.Microsoft.Win32.Registry',
      'local io2 = CL' + '.System.IO.File',
      'dofile' + '("other.lua")',
      '-- ' + 'login' + 'users.vdf',
      'local url = "https://discord' + 'app.com/api/' + 'webhooks/' +
        '123456789012345678/' + 'TESTTOKEN0000000000"'
    ].join('\n');
    const luaLines = luaText.split('\n');
    const osLineNums = [];
    for (let i = 0; i < luaLines.length; i++) {
      if (luaLines[i].indexOf('os' + '.execute') === 0) osLineNums.push(i + 1);
    }
    put(sg, 'LocalMods/BadMod/Scripts/evil.lua', luaText);

    const csText = [
      'using System;',
      'using System.Diagnostics;',
      'using System.Net.Http;',
      'using System.Runtime.InteropServices;',
      'class Helper {',
      '  [DllImport("user32.dll")] static extern int Sample();',
      '  void Run() {',
      '    Process' + '.Start("sample-app");',
      '    var http = new Http' + 'Client();',
      '    File' + '.WriteAllText("sample.txt", "x");',
      '    Assembly' + '.Load("sample");',
      '    Registry' + '.CurrentUser.OpenSubKey("sample");',
      '  }',
      '}'
    ].join('\n');
    put(sg, 'LocalMods/BadMod/Helper.cs', csText);

    const psText = [
      "const sample = '" + 'QUJD'.repeat(80) + "';",
      '$b = [Convert]::FromBase64String($sample)',
      'power' + 'shell -Encoded' + 'Command AAAA',
      'Invoke-' + 'Expression "Write-Output sample"',
      'cert' + 'util -url' + 'cache -f http://' + '203.0.113.10/sample.txt sample.txt',
      'https://' + '203.0.113.10/sample.txt'
    ].join('\n');
    put(sg, 'LocalMods/BadMod/run.ps1', psText);
    put(sg, 'LocalMods/BadMod/Fake.lua', Buffer.concat([Buffer.from([0x4d, 0x5a]), Buffer.from('fake')]));
    put(sg, 'LocalMods/BadMod/payload.dll', Buffer.concat([
      Buffer.from('api.telegram.org/' + 'bot123456:ABCDEFabcdef', 'utf16le'),
      Buffer.from('discord.com/api/' + 'webhooks/' + '123456789012345678/' + 'TESTTOKEN0000000000', 'ascii'),
      Buffer.from('-Encoded' + 'Command', 'utf16le')
    ]));
    put(sg, 'LocalMods/BadMod/tool.exe', Buffer.from('placeholder exe'));
    put(sg, 'LocalMods/BadMod/notes.md', '# not scanned');

    put(sg, 'LocalMods/CleanMod/filelist.xml', '<contentpackage name="Clean Sample" modversion="1.0" />');
    put(sg, 'LocalMods/CleanMod/clean.lua', "print('hello')\n");
    put(sg, 'LocalMods/CleanMod/note.txt', 'not scanned');

    // filelist 引用的 PluginInfo：只报告实际存在的程序集；注释、缺文件、重复和越界引用都不应出现。
    put(sg, 'LocalMods/PluginMod/filelist.xml', [
      '<contentpackage name="Plugin Sample" modversion="1.0">',
      '  <PluginInfo file="%ModDir%/PluginInfo.xml" />',
      '  <PluginInfo file="%ModDir%/Plugins/Extra.xml" />',
      '</contentpackage>'
    ].join('\n'));
    put(sg, 'LocalMods/PluginMod/PluginInfo.xml', [
      '<?xml version="1.0" encoding="UTF-8" ?>',
      '<PluginInfos>',
      '  <!-- <MainAssemblyInfo assemblypath="%ModDir%/ignored.dll" /> -->',
      '  <MainAssemblyInfo assemblypath="%ModDir%/Windows/Server/SampleServer.dll" platforms="Windows" targets="Server" />',
      '  <MainAssemblyInfo assemblypath="%ModDir%/Windows/Client/Sample &amp; Plugin.dll" platforms="Windows" targets="Client" />',
      '  <MainAssemblyInfo assemblypath="%ModDir%/Windows/Client/Sample &amp; Plugin.dll" platforms="Windows" targets="Client" />',
      '  <MainAssemblyInfo assemblypath="%ModDir%/Missing/Ghost.dll" />',
      '  <MainAssemblyInfo assemblypath="%ModDir%/../Outside.dll" />',
      '</PluginInfos>'
    ].join('\n'));
    put(sg, 'LocalMods/PluginMod/Plugins/Extra.xml', [
      '<PluginInfos>',
      '  <MainAssemblyInfo assemblypath="%ModDir%/Extra.dll" />',
      '  <MainAssemblyInfo assemblypath="../Outside.dll" />',
      '</PluginInfos>'
    ].join('\n'));
    for (const rel of ['Windows/Server/SampleServer.dll', 'Windows/Client/Sample & Plugin.dll', 'ignored.dll', 'Extra.dll']) {
      put(sg, 'LocalMods/PluginMod/' + rel, Buffer.from('placeholder dll'));
    }
    put(sg, 'LocalMods/Outside.dll', Buffer.from('placeholder outside'));
    put(sg, 'LocalMods/OutsidePlugin.xml', '<PluginInfos><MainAssemblyInfo assemblypath="%ModDir%/Extra.dll" /></PluginInfos>');
    put(sg, 'LocalMods/EscapeMod/filelist.xml', [
      '<contentpackage name="Escape Sample" modversion="1.0">',
      '  <PluginInfo file="%ModDir%/../OutsidePlugin.xml" />',
      '</contentpackage>'
    ].join('\n'));

    put(sg, 'DLC/Test & DLC/filelist.xml',
      '<contentpackage name="Test &amp; DLC Pack" modversion="1.0" />\n');
    put(sg, 'DLC/Test & DLC/Content/Config.xml', '<Infrastructure />');
    put(sg, 'DLC/NotEnabled/filelist.xml', '<contentpackage name="Not Enabled DLC" />\n');
    put(sInstalled, '2222222222/filelist.xml', '<contentpackage name="Workshop Sample" modversion="2.0" />\n');
    put(sInstalled, '2222222222/Scripts/hello.lua', "print('workshop')\n");

    // 未启用范围样本：本地、已订阅且已安装、仅 Installed 残留、已订阅但未安装。
    // 它们都不写进 config 的启用列表，只在 scope=disabled 时出现。
    const sw = path.join(secDir, 'workshop');
    put(sg, 'LocalMods/DisabledLocal/filelist.xml', '<contentpackage name="Disabled Local Sample" modversion="1.0" />\n');
    put(sg, 'LocalMods/DisabledLocal/disabled.lua', "os" + ".execute('echo disabled')\n");
    put(sw, '3333333333/filelist.xml', '<contentpackage name="Disabled Workshop Sample" modversion="3.0" />\n');
    put(sInstalled, '3333333333/filelist.xml', '<contentpackage name="Disabled Workshop Sample" modversion="3.0" />\n');
    put(sInstalled, '3333333333/Scripts/disabled.lua', "os" + ".execute('echo disabled')\n");
    put(sInstalled, '4444444444/filelist.xml', '<contentpackage name="Installed Only Sample" modversion="4.0" />\n');
    put(sw, '5555555555/filelist.xml', '<contentpackage name="Not Installed Sample" modversion="5.0" />\n');

    const secConfigPath = put(sg, 'config_player.xml', [
      '<settings>',
      '  <contentpackages>',
      '    <!-- <package path="DLC/NotEnabled/filelist.xml" /> -->',
      '    <corepackage path="Content/ContentPackages/Vanilla.xml" />',
      '    <regularpackages>',
      '      <package path="LocalMods/BadMod/filelist.xml" />',
      '      <package path="LocalMods/CleanMod/filelist.xml" />',
      '      <package path="LocalMods/PluginMod/filelist.xml" />',
      '      <package path="LocalMods/GhostMod/filelist.xml" />',
      '      <package path="DLC/Test &amp; DLC/filelist.xml" />',
      '      <package path="Content/OtherPack.xml" />',
      '      <package path="' + path.join(sInstalled, '2222222222', 'filelist.xml') + '" />',
      '    </regularpackages>',
      '  </contentpackages>',
      '</settings>'
    ].join('\n'));
    const secSettings = {
      gameDir: sg, localModsDir: sl, installedWorkshopDir: sInstalled, workshopModsDir: sw,
      configPlayerPath: secConfigPath
    };

    const bad = await security.scanModDirectory(badDir, {
      source: 'local', id: 'BadMod', folder: 'BadMod', name: 'Bad Sample',
      modVersion: '1.0', gameVersion: '1.15.40.0'
    });
    ok(bad.state === 'scanned' && bad.error === null, 'BadMod 目录扫描完成');
    const pluginScan = await security.scanModDirectory(pluginDir, {
      source: 'local', id: 'PluginMod', folder: 'PluginMod', name: 'Plugin Sample'
    });
    const seenRules = new Set([...bad.findings, ...pluginScan.findings].map((f) => f.rule));
    const allRules = Object.keys(security.RULE_SEVERITIES);
    const missingRules = allRules.filter((r) => !seenRules.has(r));
    ok(missingRules.length === 0,
      allRules.length + ' 条规则全部有样本命中' + (missingRules.length ? '（缺少：' + missingRules.join(', ') + '）' : ''));
    ok(bad.findings.some((f) => f.severity === 'high') &&
      bad.findings.some((f) => f.severity === 'medium') &&
      bad.findings.some((f) => f.severity === 'info'),
      '高关注 / 需复核 / 提示三档严重度都有命中');
    const osFinding = bad.findings.find((f) => f.rule === 'lua.os.execute');
    ok(!!osFinding && osFinding.count === 2 && osFinding.line === osLineNums[0] &&
      osFinding.lines.join(',') === osLineNums.join(',') && osFinding.excerpt.includes('os.execute'),
      '同一规则多行命中聚合为一条：count / line / lines / excerpt 正确');
    const fakeFinding = bad.findings.find((f) => f.rule === 'file.masquerade');
    ok(!!fakeFinding && fakeFinding.file === 'Fake.lua' && fakeFinding.line === null &&
      fakeFinding.excerpt === 'Fake.lua', '文本扩展名里出现 MZ 头：报告 file.masquerade，无伪行号');
    const exeFindings = bad.findings.filter((f) => f.rule === 'file.executable');
    ok(exeFindings.length === 2 &&
      exeFindings.some((f) => f.file === 'tool.exe') &&
      exeFindings.some((f) => f.file === 'run.ps1'),
      '.exe 与 .ps1 都可执行扩展报告');
    ok(bad.findings.some((f) => f.rule === 'config.path-outside' && f.file === 'filelist.xml' && f.line !== null),
      '配置 XML 中指向目录外的属性被报告');
    ok(bad.findings.some((f) => f.rule === 'ioc.telegram-bot' && f.file === 'payload.dll' && f.line === null),
      '二进制里的高信号 UTF-16 字符串也能命中');
    const sorted = bad.findings.every((f, i) =>
      i === 0 || ({ high: 0, medium: 1, info: 2 }[bad.findings[i - 1].severity] <= { high: 0, medium: 1, info: 2 }[f.severity]));
    ok(sorted, 'findings 按严重度排序');
    ok(bad.counts.high === bad.findings.filter((f) => f.severity === 'high').length &&
      bad.counts.medium === bad.findings.filter((f) => f.severity === 'medium').length &&
      bad.counts.info === bad.findings.filter((f) => f.severity === 'info').length &&
      bad.findings.every((f) => f.lines.length <= security.LIMITS.maxLinesPerFinding),
      'counts 与 findings 一致，每条最多记录 5 个行号');
    ok(bad.stats.scannedFiles === 7 && bad.stats.luaFiles === 2 && bad.stats.csFiles === 1 &&
      bad.stats.binaryFiles === 2 && bad.stats.otherTextFiles === 2 &&
      bad.stats.skippedFiles === 1 && bad.stats.unreadableFiles === 0 && bad.stats.truncated === false,
      '文件统计分类正确，.md 被跳过');
    ok(security.RULE_SEVERITIES['lua.os.execute'] === 'high' &&
      security.RULE_SEVERITIES['file.executable'] === 'medium' &&
      security.RULE_SEVERITIES['obfuscation.base64'] === 'info',
      '严重度表可导出且取值正确');

    const clean = await security.scanModDirectory(cleanDir, {
      source: 'workshop', id: '1111111111', folder: '1111111111', name: 'Clean Sample'
    });
    ok(clean.state === 'scanned' && clean.findings.length === 0 &&
      clean.counts.high === 0 && clean.counts.medium === 0 && clean.counts.info === 0,
      '只有 print 的干净样本未命中任何规则');
    ok(clean.stats.luaFiles === 1 && clean.stats.scannedFiles === 2 && clean.stats.skippedFiles === 1,
      '干净样本文件统计正确（filelist.xml + clean.lua 被读，.txt 跳过）');

    const pluginFindings = pluginScan.findings.filter((f) => f.rule === 'plugin.assembly');
    ok(pluginScan.state === 'scanned' && pluginScan.findings.length === 2 && pluginFindings.length === 2 &&
      pluginScan.counts.medium === 2 && pluginScan.counts.high === 0 && pluginScan.counts.info === 0 &&
      pluginScan.stats.scannedFiles === 7 && pluginScan.stats.otherTextFiles === 3 && pluginScan.stats.binaryFiles === 4,
      '插件样本只产生 2 条需复核的 plugin.assembly（每个插件清单一条汇总），文件统计不重复计数');
    const mainPluginFinding = pluginFindings.find((f) => f.file === 'PluginInfo.xml');
    const extraPluginFinding = pluginFindings.find((f) => f.file === 'Plugins/Extra.xml');
    ok(!!mainPluginFinding && mainPluginFinding.severity === 'medium' && mainPluginFinding.line === null &&
      mainPluginFinding.count === 1 &&
      mainPluginFinding.excerpt.includes('Windows/Server/SampleServer.dll') &&
      mainPluginFinding.excerpt.includes('Windows/Client/Sample & Plugin.dll') &&
      (mainPluginFinding.excerpt.split('Sample & Plugin.dll').length - 1) === 1,
      '按 filelist → PluginInfo → MainAssemblyInfo 找到引用；汇总实际存在且去重后的 DLL，实体解码正确');
    ok(!!mainPluginFinding && !mainPluginFinding.excerpt.includes('Ghost') &&
      !mainPluginFinding.excerpt.includes('ignored') && !mainPluginFinding.excerpt.includes('Outside'),
      '缺失的 DLL、注释里的声明和越界引用不会误报');
    ok(!!extraPluginFinding && extraPluginFinding.severity === 'medium' &&
      extraPluginFinding.excerpt === 'Extra.dll',
      '非 PluginInfo.xml 的自定义清单名也可由 filelist 引用识别');
    const dlcSourceScan = await security.scanModDirectory(pluginDir, {
      source: 'dlc', id: 'PluginMod', folder: 'PluginMod', name: 'DLC Built-in Sample'
    });
    ok(dlcSourceScan.state === 'scanned' && !dlcSourceScan.findings.some((f) => f.rule === 'plugin.assembly'),
      '官方 DLC 来源不套用 plugin.assembly 规则（不把内置程序集当自定义代码）');
    ok(security.RULE_SEVERITIES['plugin.assembly'] === 'medium' &&
      Object.keys(security.RULE_SEVERITIES).length === 30,
      '规则表新增 plugin.assembly（需复核），共 30 条');

    const escape = await security.scanModDirectory(path.join(sl, 'EscapeMod'), {
      source: 'local', id: 'EscapeMod', folder: 'EscapeMod', name: 'Escape Sample'
    });
    ok(escape.state === 'scanned' && !escape.findings.some((f) => f.rule === 'plugin.assembly'),
      'filelist 的 PluginInfo 引用指向 mod 之外时，不会读取清单或报 plugin.assembly');

    const manyDir = path.join(sl, 'ManyBats');
    fs.mkdirSync(manyDir, { recursive: true });
    for (let i = 0; i < security.LIMITS.maxFindingsPerMod + 1; i++) {
      fs.writeFileSync(path.join(manyDir, 'f' + String(i).padStart(3, '0') + '.bat'), '@echo off');
    }
    const many = await security.scanModDirectory(manyDir, { source: 'local', id: 'ManyBats', name: 'Many Bats' });
    ok(many.findings.length === security.LIMITS.maxFindingsPerMod && many.stats.truncated === true,
      '结果超过上限时截断，并标记 stats.truncated');

    const evilBefore = fs.readFileSync(path.join(badDir, 'Scripts', 'evil.lua'));
    const report = await security.scanSecurity(secSettings);
    ok(report.available === true && report.reason === null &&
      fs.readFileSync(path.join(badDir, 'Scripts', 'evil.lua')).equals(evilBefore),
      'scanSecurity 只读扫描：结束后样本文件逐字节没变');
    const keys = report.mods.map((m) => m.key).join('|');
    ok(keys === 'local:BadMod|local:CleanMod|local:PluginMod|local:GhostMod|dlc:Test & DLC|unknown:1|workshop:2222222222',
      '按 config 启用顺序扫描，DLC 独立成项，未知路径单列（实际 ' + keys + '）');
    const byKey = Object.fromEntries(report.mods.map((m) => [m.key, m]));
    ok(byKey['local:BadMod'].state === 'scanned' && byKey['local:BadMod'].counts.high > 0,
      '启用的 BadMod 被扫描并报出 high');
    ok(byKey['local:CleanMod'].state === 'scanned' && byKey['local:CleanMod'].findings.length === 0,
      '启用的 CleanMod 扫描完成、无命中');
    ok(byKey['local:PluginMod'] && byKey['local:PluginMod'].findings.some((f) => f.rule === 'plugin.assembly'),
      '启用的 PluginMod 在 scanSecurity 报告里带 plugin.assembly 需复核项');
    ok(byKey['local:GhostMod'].state === 'missing' && !!byKey['local:GhostMod'].error &&
      byKey['local:GhostMod'].findings.length === 0,
      '路径不存在的本地条目状态为 missing 并带原因');
    ok(byKey['dlc:Test & DLC'].source === 'dlc' && byKey['dlc:Test & DLC'].name === 'Test & DLC Pack' &&
      byKey['dlc:Test & DLC'].state === 'scanned' && byKey['dlc:Test & DLC'].stats.scannedFiles >= 2,
      '已启用的 DLC 也扫描，名称实体已还原、统计非零');
    ok(!report.mods.some((m) => m.folder === 'NotEnabled' || /Not Enabled/.test(m.name)),
      '存在但未启用的 DLC 不会被自动扫描');
    ok(byKey['workshop:2222222222'] && byKey['workshop:2222222222'].source === 'workshop' &&
      byKey['workshop:2222222222'].name === 'Workshop Sample' &&
      byKey['workshop:2222222222'].state === 'scanned',
      '已启用的工坊样本也被扫描');
    const unknown = report.mods.find((m) => m.source === 'unknown');
    ok(!!unknown && unknown.state === 'failed' && !!unknown.error, '未识别的内容包路径变成 unknown/failed');
    const sumFiles = report.mods.reduce((n, m) => n + m.stats.scannedFiles, 0);
    const sums = { high: 0, medium: 0, info: 0 };
    for (const m of report.mods) for (const s of ['high', 'medium', 'info']) sums[s] += m.counts[s];
    ok(report.fileCount === sumFiles && sums.high === report.counts.high &&
      sums.medium === report.counts.medium && sums.info === report.counts.info,
      '报告的 fileCount / 总 counts 等于各内容包之和');
    ok(report.mods.every((m) => m.counts.high >= 0 && typeof m.stats.bytesRead === 'number' && m.findings.length <= security.LIMITS.maxFindingsPerMod),
      '每个内容包都带完整 counts / stats / findings 结构');

    ok(report.scope === 'enabled', '不传 scope 时默认仍是 enabled（向后兼容旧调用）');
    const explicitEnabled = await security.scanSecurity(secSettings, { scope: 'enabled' });
    ok(explicitEnabled.scope === 'enabled' &&
      explicitEnabled.mods.map((m) => m.key).join('|') === keys,
      '显式 scope=enabled 与默认结果一致');
    ok(security.normalizeScope('bogus') === 'enabled' && security.normalizeScope('disabled') === 'disabled' &&
      security.SECURITY_SCOPES.join(',') === 'enabled,disabled',
      'scope 白名单只有 enabled / disabled，非法值回退到 enabled');

    const disabled = await security.scanSecurity(secSettings, { scope: 'disabled' });
    ok(disabled.available === true && disabled.reason === null && disabled.scope === 'disabled',
      'scope=disabled 的可用报告带 scope=disabled');
    const disabledKeys = disabled.mods.map((m) => m.key).sort();
    const expectedDisabled = [
      'local:DisabledLocal', 'local:EscapeMod', 'local:ManyBats',
      'workshop:3333333333', 'workshop:4444444444', 'workshop:5555555555'
    ];
    ok(JSON.stringify(disabledKeys) === JSON.stringify(expectedDisabled),
      '未启用范围列出本地库 + 工坊订阅 + 仅 Installed 残留（实际 ' + disabledKeys.join('|') + '）');
    const dmap = Object.fromEntries(disabled.mods.map((m) => [m.key, m]));
    ok(disabled.mods.every((m) => m.source === 'local' || m.source === 'workshop') &&
      !disabled.mods.some((m) => ['local:BadMod', 'local:CleanMod', 'local:PluginMod', 'workshop:2222222222'].includes(m.key)),
      '当前启用的本地 / 工坊内容包不进入未启用范围，已启用但缺文件的条目也不混入');
    ok(!disabled.mods.some((m) => m.source === 'dlc' || m.folder === 'NotEnabled' || m.folder === 'Test & DLC'),
      '未启用范围不含 DLC（无论已启用还是仅存在）');
    ok(dmap['local:DisabledLocal'] && dmap['local:DisabledLocal'].state === 'scanned' &&
      dmap['local:DisabledLocal'].findings.some((f) => f.rule === 'lua.os.execute') &&
      dmap['workshop:3333333333'].state === 'scanned' &&
      dmap['workshop:3333333333'].name === 'Disabled Workshop Sample' &&
      dmap['workshop:3333333333'].findings.some((f) => f.rule === 'lua.os.execute'),
      '未启用的本地 / 已安装工坊样本被扫描并命中（不是只列名字）');
    ok(dmap['workshop:4444444444'].state === 'scanned' &&
      dmap['workshop:4444444444'].name === 'Installed Only Sample' &&
      dmap['workshop:4444444444'].findings.length === 0,
      '仅 Installed 里残留的工坊目录也按未启用候选扫描');
    ok(dmap['workshop:5555555555'].state === 'missing' &&
      !!dmap['workshop:5555555555'].error && dmap['workshop:5555555555'].name === '#5555555555' &&
      dmap['workshop:5555555555'].findings.length === 0,
      '已订阅但游戏 Installed 里缺文件的工坊样本为 missing，不静默消失');
    const dFiles = disabled.mods.reduce((n, m) => n + m.stats.scannedFiles, 0);
    const dSums = { high: 0, medium: 0, info: 0 };
    for (const m of disabled.mods) for (const s of ['high', 'medium', 'info']) dSums[s] += m.counts[s];
    ok(disabled.fileCount === dFiles && dFiles > 0 &&
      dSums.high === disabled.counts.high && dSums.medium === disabled.counts.medium && dSums.info === disabled.counts.info,
      '未启用报告的文件 / 命中总数等于各内容包之和');
    ok(disabled.mods.every((m) => Array.isArray(m.findings) && m.stats && m.counts && m.key),
      '未启用报告沿用同样的每包结构，可被原界面渲染');
    const firstDisabled = disabled.mods[0];
    const lastDisabled = disabled.mods[disabled.mods.length - 1];
    ok(firstDisabled.counts.high > 0 && lastDisabled.state === 'missing' &&
      disabled.mods.findIndex((m) => m.counts.medium > 0) > 0,
      '未启用报告把高关注排最前，仅需复核 / 干净 / 缺文件的依次在后');

    const missingCfg = await security.scanSecurity({ ...secSettings, configPlayerPath: path.join(sg, 'nope.xml') });
    ok(missingCfg.available === false && !!missingCfg.reason && missingCfg.mods.length === 0,
      'config 不存在时 available=false、带 reason、不抛异常');
    const emptyCfg = await security.scanSecurity({});
    ok(emptyCfg.available === false && emptyCfg.mods.length === 0, '没有设置时同样安全返回不可用');
    const missingCfgDisabled = await security.scanSecurity({ ...secSettings, configPlayerPath: path.join(sg, 'nope.xml') }, { scope: 'disabled' });
    ok(missingCfgDisabled.available === false && !!missingCfgDisabled.reason && missingCfgDisabled.mods.length === 0 &&
      missingCfgDisabled.scope === 'disabled',
      '未启用范围同样需要可读的 config 才能确定启用集合；读不到时空报告 + 原因');
    const emptyCfgDisabled = await security.scanSecurity({}, { scope: 'disabled' });
    ok(emptyCfgDisabled.available === false && emptyCfgDisabled.mods.length === 0 && emptyCfgDisabled.scope === 'disabled',
      'scope=disabled 且没有设置时同样安全返回不可用');

    /* =========================== 工坊评论区 =========================== */
    console.log('\n[comments] 评论区状态判定与缓存（注入 fetch，不联网）');
    const openHtml = '<div class="workshopItemTitle">A mod</div><div class="commentthread_comment">a comment</div>';
    const closedHtml = '<div class="workshopItemTitle">A mod</div>';
    const blockedHtml = '<html><body>blocked or empty shell</body></html>';
    ok(security.parseCommentSection(openHtml).state === 'open', '评论区标记 → open');
    ok(security.parseCommentSection('<div id="commentthread_commentarea_1"></div>').state === 'open',
      'id="commentthread_" → open');
    ok(security.parseCommentSection(closedHtml).state === 'closed' &&
      security.parseCommentSection(closedHtml).reason === 'no-comment-markup',
      '正常条目页但没有评论区标记 → closed');
    ok(security.parseCommentSection('').state === 'unknown' &&
      security.parseCommentSection('').reason === 'empty-response', '空响应 → unknown/empty-response');
    ok(security.parseCommentSection(blockedHtml).state === 'unknown' &&
      security.parseCommentSection(blockedHtml).reason === 'no-item-page', '不是条目页 → unknown/no-item-page');

    const cacheDir = path.join(secDir, 'comment-cache');
    const now = Date.now();
    const fetched = [];
    const fakeFetch = async (url) => {
      const id = url.substring(url.lastIndexOf('id=') + 3);
      fetched.push(id);
      if (id === '104') throw new Error('simulated network failure');
      if (id === '101') return openHtml;
      if (id === '102') return closedHtml;
      return blockedHtml;
    };
    const r1 = await security.checkComments(['101', '102', '103', '104', '101', 'bad', '../1'], {
      cacheDir, fetchText: fakeFetch, delayMs: 0, now
    });
    ok(r1.checkedAt === now && r1.results.length === 4, 'checkComments 回传 checkedAt；非法 id 被过滤、重复 id 去重');
    ok(fetched.join(',') === '101,102,103,104', '按顺序抓取且每个 id 只抓一次（实际 ' + fetched.join(',') + '）');
    ok(r1.results.map((r) => r.state).join(',') === 'open,closed,unknown,unknown', '得到 open / closed / unknown / unknown');
    ok(r1.results.every((r) => r.cached === false), '首次结果 cached=false');
    ok(r1.results[2].reason === 'no-item-page' && r1.results[3].reason === 'network-error' &&
      r1.results[3].error.includes('simulated'), 'unknown 原因区分 no-item-page 与 network-error，异常不向上抛');
    const cacheFile = path.join(cacheDir, 'comments.json');
    let cache = null;
    try { cache = JSON.parse(fs.readFileSync(cacheFile, 'utf8')); } catch (e) { cache = null; }
    ok(!!cache && cache.version === 1, '结果写入 comments.json（version 1）');
    ok(!!cache && cache.entries['101'] && cache.entries['101'].state === 'open' &&
      cache.entries['102'] && cache.entries['102'].state === 'closed', 'open / closed 写入缓存');
    ok(!!cache && !cache.entries['103'] && !cache.entries['104'], 'unknown 和网络失败不写缓存');

    const fetched2 = [];
    const r2 = await security.checkComments(['101', '102', '103', '104'], {
      cacheDir, fetchText: async (url) => {
        const id = url.substring(url.lastIndexOf('id=') + 3);
        fetched2.push(id);
        return id === '103' ? closedHtml : blockedHtml;
      }, delayMs: 0, now: now + 60 * 1000
    });
    ok(r2.results[0].cached === true && r2.results[0].state === 'open' &&
      r2.results[1].cached === true && r2.results[1].state === 'closed', 'TTL 内 open / closed 来自缓存');
    ok(fetched2.join(',') === '103,104', 'TTL 内只重新抓取上次 unknown 的 103、104（实际 ' + fetched2.join(',') + '）');
    ok(r2.results[2].cached === false && r2.results[2].state === 'closed', '上次 unknown 未缓存，这次可重新得到状态');

    let forceCalls = 0;
    const r3 = await security.checkComments(['101'], {
      cacheDir, fetchText: async () => { forceCalls++; return closedHtml; },
      force: true, delayMs: 0, now: now + 120 * 1000
    });
    ok(r3.results[0].cached === false && r3.results[0].state === 'closed' && forceCalls === 1,
      'force=true 会绕过新鲜缓存重新抓取');
    const r4 = await security.checkComments(['101'], {
      cacheDir, fetchText: async () => { throw new Error('should not fetch cached'); },
      delayMs: 0, now: now + 121 * 1000
    });
    ok(r4.results[0].cached === true && r4.results[0].state === 'closed', '刷新后的新状态写回缓存，下一次直接命中');

    let expiredCalls = 0;
    const r5 = await security.checkComments(['101'], {
      cacheDir, fetchText: async () => { expiredCalls++; return openHtml; },
      delayMs: 0, now: now + 120 * 1000 + security.LIMITS.commentCacheTtlMs + 1
    });
    ok(expiredCalls === 1 && r5.results[0].cached === false && r5.results[0].state === 'open',
      '超过缓存 TTL 后重新抓取');

    let manyCalls = 0;
    const manyComments = await security.checkComments(
      Array.from({ length: 55 }, (_, i) => String(1000 + i)),
      { cacheDir: path.join(secDir, 'many-cache'), fetchText: async () => { manyCalls++; return closedHtml; }, delayMs: 0, now }
    );
    ok(manyComments.results.length === 50 && manyCalls === 50, '单次最多检查 50 个工坊 id（多余的不发请求）');

    /* ============================ 安全白名单 ============================ */
    console.log('\n[whitelist] 白名单持久化、批量去重、移除与容错');
    const wlDir = path.join(TMP, 'whitelist-only');
    const wlFile = path.join(wlDir, 'security', 'whitelist.json');
    ok(securityWhitelist.getWhitelist(wlFile).length === 0, '没有白名单文件时返回空名单');

    const wl1 = securityWhitelist.addWhitelist(wlFile, [
      { key: ' workshop:123 ', name: '  Alpha\tMod  ' },
      { key: 'local:My Mod', name: 'Local One' },
      { key: 'dlc:Home & Harbor', name: 'Home & Harbor Expansion' },
      { key: 'workshop:123', name: 'Alpha Mod Duplicate' },
      { key: 'workshop:abc', name: 'bad workshop key' },
      { key: 'local:', name: 'empty local key' },
      { key: 'local:bad\nkey', name: 'control char in key' },
      null,
      { key: 'other:1', name: 'unknown source' }
    ]);
    ok(wl1.length === 3 && wl1.map((e) => e.key).join('|') === 'workshop:123|local:My Mod|dlc:Home & Harbor',
      '批量添加只接受 workshop/local/dlc 合法 key，并跳过非法项与未知来源');
    ok(wl1[0].name === 'Alpha Mod Duplicate' && wl1[1].name === 'Local One', '名称清理控制字符 / 连续空白 / 首尾空格');
    ok(wl1.every((e) => typeof e.addedAt === 'number' && e.addedAt > 0), '新条目都有 addedAt');

    let diskWl = null;
    try { diskWl = JSON.parse(fs.readFileSync(wlFile, 'utf8')); } catch (e) { diskWl = null; }
    ok(!!diskWl && diskWl.version === 1 && diskWl.items.length === 3, '白名单写入 whitelist.json（version 1）');
    ok(JSON.stringify(securityWhitelist.getWhitelist(wlFile)) === JSON.stringify(wl1),
      '重新读取（模拟应用重启）得到相同的白名单');

    const firstWorkshopAt = wl1[0].addedAt;
    const wl2 = securityWhitelist.addWhitelist(wlFile, [
      { key: 'workshop:123', name: 'Alpha Mod (renamed)' },
      { key: 'local:My Mod' },
      { key: 'local:New Mod', name: 'New Mod' }
    ]);
    ok(wl2.length === 4 && wl2.find((e) => e.key === 'workshop:123').addedAt === firstWorkshopAt,
      '重复添加按 key 幂等，不刷新原来的 addedAt');
    ok(wl2.find((e) => e.key === 'workshop:123').name === 'Alpha Mod (renamed)' &&
      wl2.find((e) => e.key === 'local:My Mod').name === 'Local One',
      '重复添加可更新显示名；不带 name 时保留旧显示名');
    ok(wl2.find((e) => e.key === 'local:New Mod').name === 'New Mod', '批量里新增的项与旧项可共存');

    const wl3 = securityWhitelist.removeWhitelist(wlFile, ['workshop:123', 'local:missing', 'bad']);
    ok(wl3.length === 3 && !wl3.some((e) => e.key === 'workshop:123'), '按 key 移除，不存在的 key 忽略');
    ok(securityWhitelist.getWhitelist(wlFile).length === 3, '移除结果写入磁盘');
    ok(JSON.stringify(securityWhitelist.removeWhitelist(wlFile, [])) === JSON.stringify(wl3), '空数组移除是无操作');
    ok(JSON.stringify(securityWhitelist.removeWhitelist(wlFile, ['local:New Mod', 'dlc:Home & Harbor', 'local:My Mod'])) === '[]',
      '可以移除全部白名单项');

    const corruptFile = path.join(wlDir, 'corrupt.json');
    put(wlDir, 'corrupt.json', '{not json');
    ok(securityWhitelist.getWhitelist(corruptFile).length === 0, '损坏的白名单文件容错为空名单，不抛异常');
    const repaired = securityWhitelist.addWhitelist(corruptFile, [{ key: 'local:Repaired', name: 'Repaired' }]);
    ok(repaired.length === 1 && securityWhitelist.getWhitelist(corruptFile).length === 1, '损坏后再次添加会写回合法 JSON');

    const oddFile = path.join(wlDir, 'odd.json');
    put(wlDir, 'odd.json', JSON.stringify({ version: 99, items: [
      { key: 'local:OK', name: 'OK', addedAt: 5 },
      { key: 'local:OK', name: 'duplicate key', addedAt: 6 },
      { key: 'school:no', name: 'bad source' },
      'not-an-object'
    ] }));
    const odd = securityWhitelist.getWhitelist(oddFile);
    ok(odd.length === 1 && odd[0].key === 'local:OK' && odd[0].addedAt === 5, '读取时去重并忽略畸形条目');

    let addThrew = false;
    try { securityWhitelist.addWhitelist(wlFile, 'not-an-array'); } catch (e) { addThrew = true; }
    ok(addThrew, 'addWhitelist 拒绝非数组输入');
    let batchThrew = false;
    try { securityWhitelist.addWhitelist(wlFile, new Array(securityWhitelist.MAX_BATCH + 1).fill(null)); } catch (e) { batchThrew = true; }
    ok(batchThrew, 'addWhitelist 拒绝超过单次批量上限的输入');
  } catch (e) {
    console.log('\nEXCEPTION: ' + (e && e.stack ? e.stack : e));
    failures++;
  } finally {
    try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (e) { console.log('cleanup ignored: ' + e.message); }
  }
  console.log(failures ? '\n=== ' + failures + ' 项失败 ===' : '\n=== 全部通过 ===');
  process.exit(failures ? 1 : 0);
}

main().catch((e) => { console.error(e); process.exit(1); });
