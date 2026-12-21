package main

import (
	"database/sql"
	"encoding/json"
	"fmt"
	"log"
	"net/http"
	"os"
	"os/exec"
	"strings"
	"sync"

	_ "github.com/lib/pq"
)

const work, origin, peer = "/data/work", "/data/origin.git", "/data/peer"

var (
	db    *sql.DB
	mu    sync.Mutex
	trail []string
)

func run(dir string, a ...string) (string, error) {
	c := exec.Command("git", a...)
	c.Dir = dir
	o, err := c.CombinedOutput()
	return string(o), err
}

// git runs in the work tree and records the command for the UI.
func git(a ...string) (string, error) {
	o, err := run(work, a...)
	trail = append(trail, "$ git "+strings.Join(a, " ")+"\n"+o)
	if err != nil {
		if strings.Contains(o, "would be overwritten") {
			return o, fmt.Errorf("Nothing was changed. Your current edits touch the same files as this stash. Use \"Save my changes as a stash, then restore\".")
		}
		return o, fmt.Errorf("git %s failed: %s", a[0], strings.TrimSpace(o))
	}
	return o, nil
}
func q(a ...string) string { o, _ := run(work, a...); return strings.TrimRight(o, "\n") }
func put(p, s string)      { os.WriteFile(p, []byte(s), 0644) }
func add(p, s string) {
	b, _ := os.ReadFile(p)
	put(p, string(b)+s)
}

type Stash struct {
	Sha, Ref, Msg, When, Diff string
	Live                      bool
}

func stashes() []Stash {
	out := []Stash{}
	for _, l := range strings.Split(q("stash", "list", "--format=%H%x1f%gd%x1f%gs%x1f%cr"), "\n") {
		if f := strings.Split(l, "\x1f"); len(f) == 4 {
			out = append(out, Stash{f[0], f[1], f[2], f[3], q("stash", "show", "-p", "--include-untracked", f[0]), true})
		}
	}
	return out
}

func find(sha string) string {
	for _, s := range stashes() {
		if s.Sha == sha {
			return s.Ref
		}
	}
	return ""
}

func dirty() bool { return q("status", "--porcelain") != "" }

func push(msg string) (string, error) {
	if !dirty() {
		return "", fmt.Errorf("Nothing to stash. Make some changes first.")
	}
	if msg == "" {
		msg = "wip"
	}
	if _, err := git("stash", "push", "-u", "-m", msg); err != nil {
		return "", err
	}
	sha, br := q("rev-parse", "stash@{0}"), q("branch", "--show-current")
	git("update-ref", "refs/vault/"+sha, sha) // keeps it recoverable after pop or drop
	_, err := db.Exec("insert into vault(sha,msg,branch) values($1,$2,$3) on conflict do nothing", sha, msg, br)
	return sha, err
}

func rebase() error {
	br := q("branch", "--show-current")
	if dirty() {
		return fmt.Errorf("Working tree has changes. Stash them first.")
	}
	if br == "" {
		return fmt.Errorf("Detached HEAD: switch to a branch first.")
	}
	for _, a := range [][]string{{"fetch", "origin"}, {"switch", "main"}, {"pull", "--ff-only", "origin", "main"}, {"switch", br}} {
		if _, err := git(a...); err != nil {
			git("switch", br)
			return err
		}
	}
	if _, err := git("rebase", "main"); err != nil {
		git("rebase", "--abort")
		return fmt.Errorf("Rebase hit a conflict and was aborted. %v", err)
	}
	return nil
}

func restore(verb, sha string) error {
	ref := find(sha)
	if ref == "" {
		return fmt.Errorf("That stash is no longer in the list. Use Recover.")
	}
	_, err := git("stash", verb, ref)
	return err
}

// flow is the generic stash -> rebase -> recover. The stash is tracked by SHA, never by position.
func flow(msg string) error {
	sha := ""
	if dirty() {
		s, err := push(msg)
		if err != nil {
			return err
		}
		sha = s
	}
	rerr := rebase()
	if sha != "" {
		if err := restore("pop", sha); err != nil {
			return fmt.Errorf("%v (your stash is kept)", err)
		}
	}
	return rerr
}

func edit() {
	n := strings.Count(q("diff"), "\n+") + len(stashes()) + 1
	b, _ := os.ReadFile(work + "/app.py")
	put(work+"/app.py", strings.Replace(string(b), "return False", fmt.Sprintf("audit(user, attempt=%d)\n    return False", n), 1))
	add(work+"/config.yml", fmt.Sprintf("feature_%d: true\n", n))
	put(work+"/notes.md", fmt.Sprintf("# TODO %d\n- add rate limiting\n", n))
}

func seed() {
	if _, err := os.Stat(work + "/.git"); err == nil {
		return
	}
	for _, d := range []string{work, origin, peer} {
		os.RemoveAll(d)
	}
	run("/data", "init", "--bare", "-b", "main", origin)
	run("/data", "clone", origin, work)
	for _, a := range [][]string{{"config", "user.name", "Lab"}, {"config", "user.email", "lab@localhost"}, {"switch", "-c", "main"}} {
		run(work, a...)
	}
	put(work+"/app.py", "def login(user, password):\n    if check(user, password):\n        return True\n    return False\n")
	put(work+"/config.yml", "service: auth\ntimeout: 30\n")
	put(work+"/CHANGELOG.md", "# Changelog\n")
	git("add", "-A")
	git("commit", "-m", "initial service")
	git("push", "-u", "origin", "main")
	run("/data", "clone", origin, peer)
	run(peer, "config", "user.name", "Teammate")
	run(peer, "config", "user.email", "peer@localhost")
	git("switch", "-c", "feature/login")
	put(work+"/session.py", "TTL = 3600\n")
	git("add", "-A")
	git("commit", "-m", "add session ttl")
	edit()
	push("login audit trail")
	put(work+"/session.py", "TTL = 900\nSLIDING = True\n")
	push("shorter session ttl")
	edit()
}

func upstream() {
	run(peer, "pull", "--ff-only")
	add(peer+"/CHANGELOG.md", "- teammate shipped a fix\n")
	run(peer, "commit", "-am", "teammate fix")
	o, _ := run(peer, "push", "origin", "main")
	trail = append(trail, "# a teammate pushed to origin/main\n"+o)
}

func okName(n string) bool {
	return n != "" && len(n) < 60 && !strings.ContainsAny(n, "/\\") && !strings.HasPrefix(n, ".")
}

func files() []string {
	out := []string{}
	for _, f := range strings.Split(q("ls-files", "--cached", "--others", "--exclude-standard"), "\n") {
		if f != "" {
			out = append(out, f)
		}
	}
	return out
}

func state() map[string]any {
	wt := q("diff", "HEAD")
	for _, f := range strings.Split(q("ls-files", "--others", "--exclude-standard"), "\n") {
		if f != "" {
			wt += "\n" + q("diff", "--no-index", "--", "/dev/null", f)
		}
	}
	vault := []Stash{}
	rows, err := db.Query("select sha,msg,branch,to_char(created,'HH24:MI:SS') from vault order by created desc")
	if err == nil {
		defer rows.Close()
		for rows.Next() {
			var s Stash
			var br string
			rows.Scan(&s.Sha, &s.Msg, &br, &s.When)
			if find(s.Sha) == "" {
				s.Msg, s.Ref = br+": "+s.Msg, "vault"
				s.Diff = q("stash", "show", "-p", "--include-untracked", s.Sha)
				vault = append(vault, s)
			}
		}
	}
	return map[string]any{
		"branch": q("branch", "--show-current"), "branches": strings.Split(q("branch", "--format=%(refname:short)"), "\n"),
		"wt": wt, "files": files(), "stashes": append(stashes(), vault...),
		"graph": q("log", "--graph", "--oneline", "--decorate", "--branches", "--remotes", "-15"),
	}
}

func api(w http.ResponseWriter, r *http.Request) {
	mu.Lock()
	defer mu.Unlock()
	trail = nil
	msg := ""
	if r.Method == "POST" {
		// JSON content type blocks cross-site form posts
		if r.Header.Get("Content-Type") != "application/json" {
			http.Error(w, "json only", 415)
			return
		}
		var in struct {
			Op, Msg, Sha, Branch, Name, Content string
			Swap                 bool
		}
		json.NewDecoder(r.Body).Decode(&in)
		var err error
		switch in.Op {
		case "write":
			if !okName(in.Name) {
				err = fmt.Errorf("File names must be plain, like notes.md. No folders, no leading dot.")
			} else {
				put(work+"/"+in.Name, in.Content)
			}
		case "edit":
			edit()
		case "push":
			_, err = push(in.Msg)
		case "rebase":
			err = rebase()
		case "flow":
			err = flow(in.Msg)
		case "upstream":
			upstream()
		case "pop", "apply", "drop":
			if in.Swap && dirty() {
				_, err = push("auto-saved before " + in.Op)
			}
			if err == nil {
				err = restore(in.Op, in.Sha)
			}
		case "recover":
			if in.Swap && dirty() {
				_, err = push("auto-saved before recover")
			}
			if err == nil {
				var ok string
				if err = db.QueryRow("select sha from vault where sha=$1", in.Sha).Scan(&ok); err == nil {
					_, err = git("stash", "apply", ok)
				}
			}
		case "switch":
			if strings.HasPrefix(in.Branch, "-") {
				err = fmt.Errorf("bad branch name")
			} else {
				_, err = git("switch", in.Branch)
			}
		case "discard":
			git("reset", "--hard")
			git("clean", "-fd")
		case "reset":
			db.Exec("delete from vault")
			os.RemoveAll(work)
			seed()
		}
		if err != nil {
			msg = err.Error()
		}
	}
	s := state()
	s["error"], s["trail"] = msg, strings.Join(trail, "\n")
	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(s)
}

func main() {
	var err error
	db, err = sql.Open("postgres", "postgres://postgres:lab@db/lab?sslmode=disable")
	if err == nil {
		_, err = db.Exec("create table if not exists vault(sha text primary key, msg text, branch text, created timestamptz default now())")
	}
	if err != nil {
		log.Fatal(err)
	}
	seed()
	http.HandleFunc("/api/file", func(w http.ResponseWriter, r *http.Request) {
		mu.Lock()
		defer mu.Unlock()
		if n := r.URL.Query().Get("name"); okName(n) {
			b, _ := os.ReadFile(work + "/" + n)
			w.Write(b)
		}
	})
	http.HandleFunc("/api/state", api)
	fs := http.FileServer(http.Dir("/web"))
	http.Handle("/", http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-store")
		fs.ServeHTTP(w, r)
	}))
	log.Fatal(http.ListenAndServe(":8080", nil))
}
