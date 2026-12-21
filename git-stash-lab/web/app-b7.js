const h = htm.bind(React.createElement), {useState, useEffect} = React;

function parse(d) {
  const files = []; let f, a = 0, b = 0, inside = false;
  for (const t of (d || '').split('\n')) {
    if (t.startsWith('diff --git')) { files.push(f = {name: t.split(' b/').pop(), rows: [], plus: 0, minus: 0}); inside = false; continue; }
    if (!f) continue;
    const m = t.match(/^@@ -(\d+)\S* \+(\d+)/);
    if (m) { a = +m[1]; b = +m[2]; inside = true; f.rows.push(['hunk', '', '', t]); }
    else if (!inside) continue;
    else if (t[0] === '+') { f.plus++; f.rows.push(['add', '', b++, t]); }
    else if (t[0] === '-') { f.minus++; f.rows.push(['del', a++, '', t]); }
    else if (t[0] === ' ') f.rows.push(['', a++, b++, t]);
  }
  return files;
}
const Diff = ({d}) => parse(d).map(f => h`<div className="file" key=${f.name}>
  <h3>${f.name} <span style=${{color: 'var(--add)'}}>+${f.plus}</span> <span style=${{color: 'var(--del)'}}>−${f.minus}</span></h3>
  ${f.rows.map((r, i) => h`<div key=${i} className=${'l ' + r[0]}><i>${r[1]}</i><i>${r[2]}</i><span>${r[3]}</span></div>`)}</div>`);

const Btn = ({label, run, cls, off, why}) => h`<button className=${cls} disabled=${off} title=${off ? why : ''} onClick=${run}>${label}</button>`;

function App() {
  const [s, set] = useState(null), [step, setStep] = useState(1), [sel, pick] = useState(''), [msg, setMsg] = useState(''), [find, setFind] = useState(''),
    [busy, setBusy] = useState(false), [file, setFile] = useState(''), [text, setText] = useState(''), [newName, setNewName] = useState(''),
    [log, setLog] = useState(''), [note, setNote] = useState(''), [hide, setHide] = useState(false), [ti, setTi] = useState(0), [tourOn, setTourOn] = useState(true);
  async function call(op, extra) {
    setBusy(true); setHide(false);
    try {
      const r = await fetch('api/state', op ? {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({op, ...extra})} : {});
      const j = await r.json(); set(j); if (j.trail) setLog(j.trail); setBusy(false); return j;
    } catch (e) { alert('Cannot reach the server. Is it still up?'); setBusy(false); return {error: 'offline'}; }
  }
  async function act(op, extra, ok, go) { const j = await call(op, extra); if (!j.error) { setNote(ok); if (go) setStep(go); } return j; }
  useEffect(() => { call(); }, []);
  useEffect(() => { if (file && file !== '+new') fetch('api/file?name=' + encodeURIComponent(file)).then(r => r.text()).then(setText); else setText(''); }, [file, s && s.wt]);
  const all = s ? s.stashes : [], shown = all.filter(x => (x.Msg + x.Diff).toLowerCase().includes(find.toLowerCase()));
  const cur = all.find(x => x.Sha === sel) || shown[0];
  useEffect(() => {
    const key = e => {
      if (step !== 3 || /INPUT|SELECT|TEXTAREA/.test(e.target.tagName)) return;
      const d = {j: 1, ArrowDown: 1, k: -1, ArrowUp: -1}[e.key], i = shown.indexOf(cur);
      if (d && shown.length) { e.preventDefault(); pick(shown[Math.max(0, Math.min(shown.length - 1, i + d))].Sha); }
    };
    addEventListener('keydown', key); return () => removeEventListener('keydown', key);
  });
  if (!s) return h`<header><h1>Loading repository…</h1></header>`;
  const names = parse(s.wt).map(f => f.name), dirty = names.length > 0;
  const clash = cur ? parse(cur.Diff).map(f => f.name).filter(n => names.includes(n)) : [];
  const go = cur && (cur.Live ? 'pop' : 'recover'), Go = cur && (cur.Live ? 'Pop' : 'Recover');
  const done = go === 'pop' ? 'Popped: the changes are back in your files and the stash is deleted.' : 'Restored: the changes are back in your files.';
  const swap = async (discard) => { if (discard) await call('discard'); const j = await call(go, {sha: cur.Sha, swap: !discard}); if (!j.error) { setNote(done); setStep(1); } };
  const save = async () => { const name = file === '+new' ? newName : file; const j = await call('write', {name, content: text}); if (!j.error && file === '+new') setFile(name); };
  const tabs = [[1, 'Change', dirty ? names.length + ' file(s) changed' : 'nothing changed yet'], [2, 'Stash', 'save changes away'], [3, 'Restore', all.length + ' stash(es) saved']];

  const label = msg || 'wip: ' + names.join(', '), live = all.filter(x => x.Live).length, mine = all.find(x => x.Live && x.Msg.includes('tour: login work'));
  const tour = [
    ['Create some unfinished work', 'Pretend you are halfway through a task. This edits three files for you. Watch “Your files” above jump to 3.', () => act('edit', {}, 'Done. Your files now have unsaved changes.', 1)],
    ['Park it on the stash shelf', 'Stash saves your edits and returns your files to clean, so you can switch tasks without losing anything. Watch the shelf count go up.', () => act('push', {msg: 'tour: login work'}, 'Stashed. Your files are clean and the work sits on the shelf.', 2)],
    ['Pretend a teammate updated main', 'Meanwhile someone else added a commit to main. Your branch is now behind it.', () => act('upstream', {}, 'A new commit is on main.', 2)],
    ['Bring your branch up to date', 'Rebase replays your branch on top of the newest main. It needs clean files, which is why you stashed first.', () => act('rebase', {}, 'Your branch now sits on top of the newest main.', 2)],
    ['Take your work off the shelf', 'Pop puts the stashed changes back into your files and deletes the stash. You carry on, now on top of the newest main.', () => mine ? act('pop', {sha: mine.Sha}, 'Popped. Your work is back in your files. Tour finished.', 1) : null]];
  const T = tour[ti], next = () => ti + 1 >= tour.length ? setTourOn(false) : setTi(ti + 1);
  const doStep = async () => { const j = await T[2](); if (!j) setNote('Do the earlier tour steps first.'); else if (!j.error) next(); };
  const s1 = h`<div><details open><summary><strong>New to git stash? Read this first</strong></summary>
      <p><b>Stash</b>: a shelf for unfinished work. Your files go back to clean and the work is kept safe.<br/><b>Pop</b>: take work off the shelf into your files, and remove it from the shelf.<br/><b>Apply</b>: same as pop, but the work also stays on the shelf.<br/><b>Drop</b>: throw a stash away.<br/><b>Rebase</b>: move your branch on top of the newest main.<br/><b>Uncommitted changes</b>: edits you saved in a file but have not committed.</p></details>
    <h2>Change your files</h2>
    <p>Edit any file in the practice repo. Whatever you save here is an uncommitted change, which is exactly what a stash is for. Click a file to edit it.</p>
    <div className="chips">${s.files.map(f => h`<button key=${f} className=${'chip' + (file === f ? ' on' : '')} onClick=${() => setFile(f)}>${f}${names.includes(f) ? ' (changed)' : ''}</button>`)}
      <button className=${'chip' + (file === '+new' ? ' on' : '')} onClick=${() => setFile('+new')}>+ New file</button>
      <${Btn} label="Or add sample changes for me" run=${() => act('edit', {}, 'Sample changes added to three files.')} off=${busy}/></div>
    ${file === '+new' && h`<p><input placeholder="new-file-name.txt" value=${newName} onInput=${e => setNewName(e.target.value)}/></p>`}
    ${file ? h`<div className="edit"><textarea value=${text} onInput=${e => setText(e.target.value)} spellCheck="false"/>
      <p><${Btn} label="Save file" cls="go" run=${save} off=${busy || (file === '+new' && !newName)}/> Saving writes the file into the repo and shows the change below.</p></div>`
      : h`<p className="cap">No file selected. Pick one above.</p>`}
    <h3>Your uncommitted changes</h3>
    ${dirty ? h`<${Diff} d=${s.wt}/>` : h`<p className="cap">None yet. Save a file above.</p>`}
    <p><${Btn} label="Next: stash these changes" cls="go" run=${() => { setNote(''); setStep(2); }} off=${!dirty} why="Change a file first"/></p></div>`;

  const s2 = h`<div><h2>Stash your changes</h2>
    <p>Stashing saves your changes in a safe list and returns every file to its last commit, new files included. It runs <code>git stash push -u -m "label"</code>.</p>
    <p>${dirty ? 'Will be stashed: ' + names.join(', ') : 'You have no changes to stash. Go to step 1 and save a file.'}</p>
    <p><input style=${{width: '60%'}} placeholder="Label, for example: login audit trail" value=${msg} onInput=${e => setMsg(e.target.value)}/>
      <${Btn} label="Stash changes" cls="go" off=${busy || !dirty} why="Nothing to stash" run=${async () => { const j = await call('push', {msg: label}); if (!j.error) { setMsg(''); pick(j.stashes[0].Sha); setNote('Stashed. Your files are clean again and the changes are saved in step 3.'); } }}/></p>
    <p className="cap">Leave the label empty and it will be “${label}”.</p>
    <h3>Update from main (optional)</h3>
    <p>Rebase replays your branch on top of the newest main. It needs clean files, so stash first.</p>
    <p><${Btn} label="Simulate a teammate pushing to main" run=${() => act('upstream', {}, 'A teammate commit is now on origin/main.')} off=${busy}/>
      <${Btn} label=${'Rebase ' + s.branch + ' on main'} run=${() => act('rebase', {}, 'Rebased onto the newest main.')} off=${busy || dirty} why="Stash your changes first"/></p>
    <pre>${s.graph}</pre>
    <h3>Or do all three in one click</h3>
    <p>Stashes your changes, rebases on main, then restores exactly that stash.</p>
    <p><${Btn} label="Stash, rebase, recover" cls="go" run=${() => act('flow', {msg: label}, 'Stashed, rebased onto main and restored.', 1)} off=${busy || !dirty} why="Nothing to stash"/></p></div>`;

  let g;
  if (!all.length) g = {t: 'No stashes yet', x: 'Go to step 2 and stash some changes first.'};
  else if (cur && !dirty) g = {t: `Ready: ${Go} this stash`, x: `Your files are clean, so restoring “${cur.Msg}” is safe.`, a: [h`<${Btn} label=${Go + ' this stash'} cls="go" run=${() => act(go, {sha: cur.Sha}, done, 1)} off=${busy}/>`]};
  else if (cur && clash.length) g = {bad: 1, t: `Blocked: you and this stash both edit ${clash.join(', ')}`, x: 'Git will not restore over unsaved edits to the same file. Recommended: save your current changes as a new stash first. Nothing is lost. The other choice deletes your current changes for good.',
    a: [h`<${Btn} label="Save my changes as a stash, then restore" cls="go" run=${() => swap(false)} off=${busy}/>`, h`<${Btn} label="Delete my current changes, then restore" run=${() => swap(true)} off=${busy}/>`]};
  else if (cur) g = {t: `Ready: ${Go} this stash`, x: 'Your current changes and this stash touch different files, so they combine cleanly.', a: [h`<${Btn} label=${Go + ' this stash'} cls="go" run=${() => act(go, {sha: cur.Sha}, done, 1)} off=${busy}/>`]};
  const s3 = h`<div className="two"><nav>
      <p><input list="names" placeholder="Search labels and code" value=${find} onInput=${e => setFind(e.target.value)} style=${{width: '100%'}}/>
        <datalist id="names">${all.map(x => h`<option key=${x.Sha} value=${x.Msg}/>`)}</datalist></p>
      <p><select style=${{width: '100%'}} value=${cur ? cur.Sha : ''} onChange=${e => pick(e.target.value)}>${shown.map(x => h`<option key=${x.Sha} value=${x.Sha}>${x.Ref}: ${x.Msg}</option>`)}</select></p>
      ${shown.map(x => h`<button key=${x.Sha} className=${'slab' + (cur && cur.Sha === x.Sha ? ' on' : '') + (x.Live ? '' : ' gone')} onClick=${() => pick(x.Sha)}>${x.Msg}
        <small>${x.Live ? x.Ref : 'popped or dropped, still recoverable'}, ${x.Sha.slice(0, 7)}, ${x.When}</small></button>`)}
      <p className="cap">Press j / k or the arrow keys to flip through.</p></nav>
    <section><h2>Restore a stash</h2>
      <div className=${'guide' + (g.bad ? ' bad' : '')}><strong>${g.t}</strong><p>${g.x}</p><div>${g.a}</div></div>
      ${cur && cur.Live && h`<p><${Btn} label="Apply and keep the stash" run=${() => act('apply', {sha: cur.Sha}, 'Applied. The stash is still saved.', 1)} off=${busy || clash.length > 0 || false}/>
        <${Btn} label="Drop (delete without restoring)" run=${() => act('drop', {sha: cur.Sha}, 'Stash deleted.')} off=${busy}/></p>
        <p className="cap">Pop restores and deletes the stash. Apply restores and keeps it. Drop deletes it without restoring.</p>`}
      ${cur && h`<${Diff} d=${cur.Diff}/>`}</section></div>`;

  return h`<div>
    <header><h1>Git Stash Lab <small style=${{fontSize: 12, color: 'var(--mute)'}}>build 7</small></h1>
      <label>Branch <select disabled=${dirty} title=${dirty ? 'Stash or delete your changes before switching branch' : ''} value=${s.branch} onChange=${e => call('switch', {branch: e.target.value})}>${s.branches.map(b => h`<option key=${b}>${b}</option>`)}</select></label></header>
    <div className="where"><div className=${'zone' + (dirty ? ' hot' : '')}><b>${names.length}</b><span>Your files<small>${dirty ? 'unsaved changes' : 'clean'}</small></span></div>
      <i>stash →<br/>← restore</i>
      <div className=${'zone' + (live ? ' hot' : '')}><b>${live}</b><span>Stash shelf<small>${live ? 'work parked safely' : 'empty'}</small></span></div>
      <i>on branch</i><div className="zone"><b>${s.branch}</b><span>Your branch<small>${(s.graph.split('\n')[0] || '').replace(/^[* ]+[0-9a-f]+ (\([^)]*\) )?/, '')}</small></span></div></div>
    ${tourOn && h`<div className="guide tour"><strong>Guided tour, step ${ti + 1} of ${tour.length}: ${T[0]}</strong><p>${T[1]}</p>
      <div><button className="go" disabled=${busy} onClick=${doStep}>Do this step for me</button><button onClick=${() => { setNote(''); next(); }}>I did it myself, next step</button><button onClick=${() => setTourOn(false)}>Hide tour</button></div></div>`}
    <div className="steps">${tabs.map(([n, t, sub]) => h`<button key=${n} className=${'step' + (step === n ? ' on' : '')} onClick=${() => { setNote(''); setStep(n); }}><b>${n}</b><span>${t}<small>${sub}</small></span></button>`)}</div>
    ${note && h`<div className="note">${note}</div>`}
    ${s.error && !hide && h`<div className="alert" role="alert">${s.error} <button onClick=${() => setHide(true)}>Dismiss</button></div>`}
    <main>${step === 1 ? s1 : step === 2 ? s2 : s3}</main>
    <footer className="cap">Practice tools:
      <${Btn} label="Delete all my uncommitted changes" run=${() => act('discard', {}, 'All uncommitted changes deleted.')} off=${busy || !dirty} why="No changes to delete"/>
      <${Btn} label="Restart guided tour" run=${() => { setTi(0); setTourOn(true); }} off=${false}/>
      <${Btn} label="Reset lab to its starting state" run=${() => act('reset', {}, 'Lab reset.', 1)} off=${busy}/>
      <pre>${log || 'The real git commands appear here after each action.'}</pre></footer></div>`;
}
ReactDOM.createRoot(document.getElementById('root')).render(h`<${App}/>`);
