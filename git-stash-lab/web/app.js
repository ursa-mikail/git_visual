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

function App() {
  const [s, set] = useState(null), [sel, pick] = useState('wt'), [msg, setMsg] = useState(''), [find, setFind] = useState(''), [busy, setBusy] = useState(false), [file, setFile] = useState(''), [text, setText] = useState(''), [newName, setNewName] = useState(''), [log, setLog] = useState('');
  async function call(op, extra) {
    setBusy(true);
    try {
      const r = await fetch('api/state', op ? {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({op, ...extra})} : {});
      const j = await r.json(); set(j); if (j.trail) setLog(j.trail);
      if (op === 'push' && !j.error) { setMsg(''); pick(j.stashes[0].Sha); }
    } catch (e) { alert('Cannot reach the server. Is it still up?'); }
    setBusy(false);
  }
  useEffect(() => { call(); }, []);
  useEffect(() => { if (file && file !== '+new') fetch('api/file?name=' + encodeURIComponent(file)).then(r => r.text()).then(setText); else setText(''); }, [file, s && s.wt]);
  async function save() { const name = file === '+new' ? newName : file; await call('write', {name, content: text}); if (file === '+new') setFile(name); }
  const all = s ? s.stashes : [];
  const shown = all.filter(x => (x.Msg + x.Diff).toLowerCase().includes(find.toLowerCase()));
  const ids = ['wt', ...shown.map(x => x.Sha)];
  useEffect(() => {
    const key = e => {
      if (/INPUT|SELECT/.test(e.target.tagName)) return;
      const step = {j: 1, ArrowDown: 1, k: -1, ArrowUp: -1}[e.key];
      if (step) { e.preventDefault(); pick(ids[Math.max(0, Math.min(ids.length - 1, ids.indexOf(sel) + step))]); }
    };
    addEventListener('keydown', key); return () => removeEventListener('keydown', key);
  });
  if (!s) return h`<header>Loading repository…</header>`;
  const cur = all.find(x => x.Sha === sel);
  const wtNames = parse(s.wt).map(f => f.name), isDirty = wtNames.length > 0;
  const clash = cur ? parse(cur.Diff).map(f => f.name).filter(n => wtNames.includes(n)) : [];
  const go = cur && (cur.Live ? 'pop' : 'recover'), GoWord = cur && (cur.Live ? 'Pop' : 'Recover');
  const swap = async (discard) => { if (discard) await call('discard'); await call(go, {sha: cur.Sha, swap: !discard}); };
  const Btn = (label, op, extra, cls, off) => h`<button className=${cls} disabled=${busy || off} onClick=${() => call(op, extra)}>${label}</button>`;
  let g;
  if (cur && !isDirty) g = {t: `Ready: ${GoWord} this stash`, x: `Your working tree is clean, so restoring “${cur.Msg}” is safe.`, a: [Btn(GoWord + ' this stash', go, {sha: cur.Sha}, 'go')]};
  else if (cur && clash.length) g = {bad: 1, t: `Blocked: you and this stash both edit ${clash.join(', ')}`, x: 'Git will not restore over uncommitted edits to the same file. Recommended: save your current changes as a new stash first. Nothing is lost, and you can restore them later. The other choice deletes your current changes for good.',
    a: [Btn('Save my changes as a stash, then restore', go, {}, 'go', false).props && h`<button className="go" disabled=${busy} onClick=${() => swap(false)}>Save my changes as a stash, then restore</button>`, h`<button disabled=${busy} onClick=${() => swap(true)}>Delete my current changes, then restore</button>`]};
  else if (cur) g = {t: `Ready: ${GoWord} this stash`, x: 'Your current changes and this stash touch different files, so they combine cleanly.', a: [Btn(GoWord + ' this stash', go, {sha: cur.Sha}, 'go')]};
  else if (isDirty) g = {t: `Step 2: put your ${wtNames.length} changed file${wtNames.length > 1 ? 's' : ''} in a stash`, x: 'Type a name in the box “Label this stash”, then press “Stash changes”. Your files go back to their last committed state and the changes are kept safely in the stash. Optional next: press “Rebase on main”, then restore the stash (step 3). Or press the green button to do all of it at once.'};
  else if (all.length) g = {t: 'Step 3: restore a stash', x: 'Your working tree is clean. Click a stash on the left. This panel will then tell you exactly which button to press.'};
  else g = {t: 'Step 1: make a change', x: 'Under “Edit a file” below, choose a file, type something, and press “Save file”. You can also press “Add sample changes” to have the app edit files for you.'};
  return h`<div>
    <header><h1>Git Stash Lab</h1>
      <label>Branch <select disabled=${isDirty} title=${isDirty ? 'Stash or delete your changes before switching branch' : ''} value=${s.branch} onChange=${e => call('switch', {branch: e.target.value})}>${s.branches.map(b => h`<option key=${b}>${b}</option>`)}</select></label>
      </header>
    <div className="bar" style=${{paddingTop: 0}}><strong>Practice tools</strong>
      ${Btn('Add sample changes', 'edit')}${Btn('Simulate teammate push to main', 'upstream')}${Btn('Delete all my uncommitted changes', 'discard', {}, '', !isDirty)}${Btn('Reset lab to its starting state', 'reset')}</div>
    <div className="cap">Add sample changes edits files for you. Simulate teammate push puts a new commit on main, so a rebase has something to pull. The last two undo things: one deletes your uncommitted edits, the other rebuilds the whole lab.</div>
    <div className="bar">
      <input style=${{flex: 1, minWidth: 220}} placeholder="Label this stash" value=${msg} onInput=${e => setMsg(e.target.value)}/>
      ${Btn('Stash changes', 'push', {msg}, '', !isDirty)}${Btn('Rebase on main', 'rebase', {}, '', isDirty)}${Btn('Stash, rebase, recover', 'flow', {msg}, 'go')}</div>
    <div className="cap">Stash changes saves your edits and cleans the tree. Rebase on main needs a clean tree. The green button does both, then brings your edits back.</div>
    <div className=${'guide' + (g.bad ? ' bad' : '')}><strong>${g.t}</strong><p>${g.x}</p><div>${g.a}</div></div>
    ${s.error && h`<div className="alert" role="alert">${s.error}</div>`}
    <main><nav>
      <p><input list="names" placeholder="Search labels and code" value=${find} onInput=${e => setFind(e.target.value)} style=${{width: '100%'}}/>
      <datalist id="names">${all.map(x => h`<option key=${x.Sha} value=${x.Msg}/>`)}</datalist></p>
      <p><select style=${{width: '100%'}} value=${sel} onChange=${e => pick(e.target.value)}><option value="wt">Working tree</option>
        ${shown.map(x => h`<option key=${x.Sha} value=${x.Sha}>${x.Ref}: ${x.Msg}</option>`)}</select></p>
      <button className=${'slab' + (sel === 'wt' ? ' on' : '')} onClick=${() => pick('wt')}>Working tree<small>${parse(s.wt).length} changed files</small></button>
      ${shown.map(x => h`<button key=${x.Sha} className=${'slab' + (sel === x.Sha ? ' on' : '') + (x.Live ? '' : ' gone')} onClick=${() => pick(x.Sha)}>${x.Msg}
        <small>${x.Live ? x.Ref : 'popped or dropped, recoverable'}, ${x.Sha.slice(0, 7)}, ${x.When}</small></button>`)}
      <p style=${{color: 'var(--mute)'}}>Press j / k or the arrow keys to flip through.</p></nav>
    <section>
      <div className="bar" style=${{padding: 0}}>${cur ? (cur.Live
        ? [Btn('Pop', 'pop', {sha: cur.Sha}, 'go', clash.length > 0), Btn('Apply and keep', 'apply', {sha: cur.Sha}, '', clash.length > 0), Btn('Drop', 'drop', {sha: cur.Sha})]
        : Btn('Recover', 'recover', {sha: cur.Sha}, 'go', clash.length > 0)) : h`<strong>Uncommitted changes on ${s.branch}</strong>`}</div>
      ${!cur && h`<div className="edit"><div className="bar" style=${{padding: 0}}><strong>Edit a file</strong>
        <select value=${file} onChange=${e => setFile(e.target.value)}><option value="">Choose a file…</option>${s.files.map(f => h`<option key=${f}>${f}</option>`)}<option value="+new">New file…</option></select>
        ${file === '+new' && h`<input placeholder="new-file-name.txt" value=${newName} onInput=${e => setNewName(e.target.value)}/>`}
        <button className="go" disabled=${busy || !file || (file === '+new' && !newName)} onClick=${save}>Save file</button></div>
        <div className="cap" style=${{padding: '6px 0'}}>Save file writes it into the lab repo. The change then shows as a diff below, and counts as an uncommitted change you can stash.</div>
        ${file && h`<textarea value=${text} onInput=${e => setText(e.target.value)} spellCheck="false"/>`}</div>`}
      ${cur && h`<div className="cap" style=${{padding: 0}}>Pop restores the changes and deletes the stash. Apply restores them and keeps the stash. Drop deletes the stash without restoring.</div>`}
      ${parse(cur ? cur.Diff : s.wt).length ? h`<${Diff} d=${cur ? cur.Diff : s.wt}/>` : h`<p>No changes here. Press “Make changes” to create some.</p>`}
      <h3>Commit graph</h3><pre>${s.graph}</pre>
      <h3>Commands just run</h3><pre>${log || 'Run an action to see the real git commands.'}</pre>
    </section></main></div>`;
}
ReactDOM.createRoot(document.getElementById('root')).render(h`<${App}/>`);
