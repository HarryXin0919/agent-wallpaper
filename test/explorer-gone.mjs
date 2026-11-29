// Explorer going away must not take the program with it. The wallpaper window is a child of Explorer's desktop
// window; when Explorer dies, Windows destroys ours with it. Here a small stand-in window plays Explorer's part
// (the real Explorer is not touched): the program is attached to it, the stand-in's process is killed, and the
// program has to stay alive and move to the next stand-in. Windows only.
// usage: node test/explorer-gone.mjs
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { writeAll } from './fixtures.mjs';

if (process.platform !== 'win32') { console.log('explorer-gone: Windows only, skipped'); process.exit(0); }

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'agent-wallpaper-explorer-'));
const P = writeAll(path.join(tmp, 'logs'));
const desktopFile = path.join(tmp, 'desktop.txt');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// a plain window in a process of its own; resolves with its handle
function standIn() {
  const ps = "Add-Type -AssemblyName System.Windows.Forms; $f = New-Object Windows.Forms.Form; $f.Text = 'stand-in desktop'; $f.Width = 900; $f.Height = 600; $f.ShowInTaskbar = $false; $f.add_Shown({ [Console]::Out.WriteLine([int64]$f.Handle); [Console]::Out.Flush() }); [Windows.Forms.Application]::Run($f)";
  const proc = spawn('powershell.exe', ['-NoProfile', '-Command', ps], { stdio: ['ignore', 'pipe', 'ignore'] });
  return new Promise((resolve, reject) => {
    proc.stdout.once('data', (d) => resolve({ proc, hwnd: Number(String(d).trim()) }));
    proc.once('exit', () => reject(new Error('the stand-in window did not open')));
    setTimeout(() => reject(new Error('the stand-in window took too long')), 30000);
  });
}
const kill = (proc) => { try { execFileSync('taskkill', ['/F', '/PID', String(proc.pid)], { stdio: 'ignore' }); } catch {} };

const electron = createRequire(import.meta.url)('electron');
const env = { ...process.env, WALL_TEST: path.join(tmp, 'user'), WALL_ROOT: P.claude, WALL_CODEX: P.codex, WALL_CURSOR: P.cursor, WALL_GEMINI: P.gemini, WALL_DEEPSEEK: P.deepseek,
  WALL_NOFOLLOW: '1', WALL_UNCOVERED: '1', WALL_LOG: '1', WALL_DESKTOP: desktopFile };
delete env.ELECTRON_RUN_AS_NODE;

let log = '', exited = null, app = null, first = null, second = null;
const seen = async (re, ms, from = 0) => { const end = Date.now() + ms; while (Date.now() < end) { if (re.test(log.slice(from)) || exited !== null) break; await sleep(200); } return re.test(log.slice(from)); };
const problems = [];
try {
  first = await standIn();
  fs.writeFileSync(desktopFile, String(first.hwnd));
  app = spawn(electron, [root], { env, stdio: ['ignore', 'pipe', 'pipe'] });
  app.stdout.on('data', (b) => { log += b; }); app.stderr.on('data', (b) => { log += b; });
  app.on('exit', (code) => { exited = code; });

  if (!await seen(new RegExp(`attach .*"ok":true.*"parent":${first.hwnd}\\b`), 30000)) problems.push(`the window was not placed in the first stand-in (stand-in still running: ${first.proc.exitCode === null}, handle ${first.hwnd}, file ${JSON.stringify(fs.readFileSync(desktopFile, 'utf8'))})`);
  else {
    await sleep(2000);
    const mark = log.length;
    kill(first.proc); // the stand-in dies the way a crashed Explorer does
    if (!await seen(/window destroyed from outside/, 15000, mark)) problems.push('the program did not notice its window being destroyed');
    await sleep(4000);
    if (exited !== null) problems.push(`the program went down with the stand-in (exit ${exited})`);
    else {
      second = await standIn(); // "Explorer" is back
      fs.writeFileSync(desktopFile, String(second.hwnd));
      if (!await seen(new RegExp(`attach .*"ok":true.*"parent":${second.hwnd}\\b`), 20000, mark)) problems.push('the window was not placed in the new stand-in');
      await sleep(1500);
      if (exited !== null) problems.push(`the program stopped after moving (exit ${exited})`);
    }
  }
} catch (e) { problems.push(String(e && e.message || e)); }
finally {
  if (app && exited === null) { try { execFileSync('taskkill', ['/F', '/T', '/PID', String(app.pid)], { stdio: 'ignore' }); } catch {} }
  for (const s of [first, second]) if (s) kill(s.proc);
}
fs.mkdirSync(path.join(root, 'out'), { recursive: true });
fs.writeFileSync(path.join(root, 'out', 'explorer-gone.log'), log);
if (problems.length) { console.error('EXPLORER-GONE CHECK FAILED:', problems.join('; ')); console.error(log.split('\n').filter((l) => /attach|destroyed|finishDestroy/.test(l)).slice(-12).join('\n')); process.exit(1); }
console.log('explorer-gone check passed: the program outlived its desktop window and moved to the new one');
