//! The chat panel's native half: the assistants that can't be reached from the page itself.
//!
//! - **Claude Code and Codex** run as the user's own command-line tools, signed in with the
//!   user's own account. Skele never sees a password or token. Only these two programs can be
//!   started, every argument is built here from validated values, and they get no tools: they
//!   can't read files, run commands or use the user's MCP servers. They only answer.
//! - **Ollama** is a server on this computer. It is reached from here rather than from the page
//!   because Ollama refuses the desktop window's origin.
//!
//! The page sends one message at a time; replies stream back line by line over a channel.

use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::io::{BufRead, BufReader, Read, Write};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tauri::ipc::Channel;
use tauri::State;

use crate::paths::DataLocation;

type CmdResult<T> = Result<T, String>;

pub const OLLAMA_URL: &str = "http://127.0.0.1:11434";

/// One reply being written. `stop` ends it; `pid` is set once a command-line tool has started.
#[derive(Default)]
struct Run {
    stop: AtomicBool,
    pid: Mutex<Option<u32>>,
}

#[derive(Default, Clone)]
pub struct ChatRuns(Arc<Mutex<HashMap<String, Arc<Run>>>>);

impl ChatRuns {
    fn start(&self, id: &str) -> CmdResult<Arc<Run>> {
        if !valid_token(id) {
            return Err("Invalid run id".into());
        }
        let run = Arc::new(Run::default());
        self.0.lock().unwrap().insert(id.to_string(), run.clone());
        Ok(run)
    }
    fn finish(&self, id: &str) {
        self.0.lock().unwrap().remove(id);
    }
    fn stop(&self, id: &str) {
        let run = self.0.lock().unwrap().remove(id);
        if let Some(run) = run {
            run.stop.store(true, Ordering::SeqCst);
            if let Some(pid) = *run.pid.lock().unwrap() {
                kill_tree(pid);
            }
        }
    }
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
enum Tool {
    Claude,
    Codex,
}

impl Tool {
    fn parse(s: &str) -> CmdResult<Tool> {
        match s {
            "claude" => Ok(Tool::Claude),
            "codex" => Ok(Tool::Codex),
            _ => Err(format!("Unknown tool: {s}")),
        }
    }
    fn name(self) -> &'static str {
        match self {
            Tool::Claude => "claude",
            Tool::Codex => "codex",
        }
    }
}

// ── Finding and starting the tools ─────────────────────────────────────────────────────────

fn home() -> Option<PathBuf> {
    std::env::var_os(if cfg!(windows) { "USERPROFILE" } else { "HOME" }).map(PathBuf::from)
}

/// Folders where the tools are commonly installed but that a GUI app's PATH may lack (macOS
/// apps started from Finder get a minimal PATH).
fn extra_dirs() -> Vec<PathBuf> {
    let mut dirs = Vec::new();
    if cfg!(windows) {
        if let Some(appdata) = std::env::var_os("APPDATA") {
            dirs.push(PathBuf::from(appdata).join("npm"));
        }
        if let Some(h) = home() {
            dirs.push(h.join(".local").join("bin"));
            dirs.push(h.join(".bun").join("bin"));
        }
        return dirs;
    }
    if let Some(h) = home() {
        for d in [
            ".local/bin",
            ".claude/local",
            ".npm-global/bin",
            ".bun/bin",
            ".volta/bin",
            ".cargo/bin",
        ] {
            dirs.push(h.join(d));
        }
        // nvm: newest installed Node version first.
        if let Ok(entries) = std::fs::read_dir(h.join(".nvm/versions/node")) {
            let mut versions: Vec<PathBuf> =
                entries.flatten().map(|e| e.path().join("bin")).collect();
            versions.sort();
            versions.reverse();
            dirs.extend(versions);
        }
    }
    dirs.extend(["/opt/homebrew/bin", "/usr/local/bin", "/usr/bin"].map(PathBuf::from));
    dirs
}

fn search_dirs() -> Vec<PathBuf> {
    let mut dirs: Vec<PathBuf> = std::env::var_os("PATH")
        .map(|p| std::env::split_paths(&p).collect())
        .unwrap_or_default();
    for d in extra_dirs() {
        if !dirs.contains(&d) {
            dirs.push(d);
        }
    }
    dirs
}

fn find_in(tool: Tool, dirs: &[PathBuf]) -> Option<PathBuf> {
    let name = tool.name();
    let names: Vec<String> = if cfg!(windows) {
        ["exe", "cmd"]
            .iter()
            .map(|ext| format!("{name}.{ext}"))
            .collect()
    } else {
        vec![name.to_string()]
    };
    let found = dirs
        .iter()
        // A relative PATH entry would search whatever folder Skele was started from.
        .filter(|d| d.is_absolute())
        .flat_map(|d| names.iter().map(move |n| d.join(n)))
        .find(|p| p.is_file())?;
    Some(prefer_native(tool, found))
}

/// npm installs Claude Code on Windows as a `.cmd` launcher around a real `claude.exe`;
/// starting the exe directly avoids cmd.exe's argument quoting.
fn prefer_native(tool: Tool, path: PathBuf) -> PathBuf {
    let is_cmd = path
        .extension()
        .is_some_and(|e| e.eq_ignore_ascii_case("cmd"));
    if tool == Tool::Claude && is_cmd {
        if let Some(dir) = path.parent() {
            let exe = dir.join("node_modules/@anthropic-ai/claude-code/bin/claude.exe");
            if exe.is_file() {
                return exe;
            }
        }
    }
    path
}

fn command(exe: &Path) -> Command {
    let mut cmd = Command::new(exe);
    // Our PATH plus the extra folders (npm launchers need `node`).
    let dirs = exe
        .parent()
        .map(Path::to_path_buf)
        .into_iter()
        .chain(search_dirs());
    if let Ok(path) = std::env::join_paths(dirs) {
        cmd.env("PATH", path);
    }
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    #[cfg(unix)]
    {
        use std::os::unix::process::CommandExt;
        // Own process group, so stopping a reply also stops anything the tool started.
        cmd.process_group(0);
    }
    cmd
}

fn kill_tree(pid: u32) {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        let _ = Command::new("taskkill")
            .args(["/PID", &pid.to_string(), "/T", "/F"])
            .creation_flags(0x0800_0000)
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .status();
    }
    #[cfg(unix)]
    {
        // The tool was started in its own process group, whose id is its pid.
        let Ok(pgid) = libc::pid_t::try_from(pid) else {
            return;
        };
        if pgid > 1 {
            // SAFETY: killpg only sends a signal; a group that's gone just returns ESRCH.
            unsafe {
                libc::killpg(pgid, libc::SIGTERM);
            }
        }
    }
}

/// Keeps a value safe to pass as a single command-line argument.
fn one_line(s: &str, max: usize) -> String {
    s.chars()
        .map(|c| if c.is_control() { ' ' } else { c })
        .take(max)
        .collect()
}

fn valid_token(s: &str) -> bool {
    !s.is_empty()
        && s.len() <= 200
        && !s.starts_with('-')
        && s.chars()
            .all(|c| c.is_ascii_alphanumeric() || "-_.:[]/@".contains(c))
}

/// The last `max` bytes of `s` (that's where errors are), on a character boundary.
fn tail(s: &str, max: usize) -> &str {
    let from = s.len().saturating_sub(max);
    let from = (from..=s.len())
        .find(|i| s.is_char_boundary(*i))
        .unwrap_or(s.len());
    &s[from..]
}

// ── Claude Code and Codex ──────────────────────────────────────────────────────────────────

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CliArgs {
    run_id: String,
    tool: String,
    model: Option<String>,
    system: Option<String>,
    prompt: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CliResult {
    exit_code: Option<i32>,
    stderr: String,
    stopped: bool,
}

fn build_args(tool: Tool, model: Option<&str>, system: Option<&str>) -> CmdResult<Vec<String>> {
    let model = model.map(str::trim).filter(|m| !m.is_empty());
    if let Some(m) = model {
        if !valid_token(m) {
            return Err(format!("Invalid model: {m}"));
        }
    }
    let system = system.map(str::trim).filter(|s| !s.is_empty());
    let mut args: Vec<String> = Vec::new();
    match tool {
        Tool::Claude => {
            args.extend(
                [
                    "-p",
                    "--output-format",
                    "stream-json",
                    "--verbose",
                    "--include-partial-messages",
                    // No tools, no MCP servers, no skills, and nobody to ask.
                    "--tools",
                    "",
                    "--strict-mcp-config",
                    "--disable-slash-commands",
                    "--permission-mode",
                    "dontAsk",
                    "--permission-prompts",
                    "none",
                    "--no-session-persistence",
                ]
                .map(String::from),
            );
            if let Some(s) = system {
                args.push("--system-prompt".into());
                args.push(one_line(s, 8000));
            }
            if let Some(m) = model {
                args.push("--model".into());
                args.push(m.into());
            }
        }
        Tool::Codex => {
            args.extend(
                [
                    "exec",
                    "--json",
                    "--skip-git-repo-check",
                    "--ephemeral",
                    // Leaves out the user's MCP servers and approval settings; sign-in still works.
                    "--ignore-user-config",
                    "--disable",
                    "shell_tool",
                    "--disable",
                    "unified_exec",
                    "--disable",
                    "view_image",
                    "--disable",
                    "apps",
                    "-c",
                    "sandbox_mode=\"read-only\"",
                    "-c",
                    "approval_policy=\"never\"",
                    "-c",
                    "web_search=\"disabled\"",
                ]
                .map(String::from),
            );
            if let Some(m) = model {
                args.push("-m".into());
                args.push(m.into());
            }
            args.push("-".into()); // the prompt comes from stdin
        }
    }
    Ok(args)
}

/// Codex has no system prompt option, so its instructions go in front of the message.
fn stdin_for(tool: Tool, system: Option<&str>, prompt: &str) -> String {
    match (tool, system.map(str::trim).filter(|s| !s.is_empty())) {
        (Tool::Codex, Some(s)) => format!("<instructions>\n{s}\n</instructions>\n\n{prompt}"),
        _ => prompt.to_string(),
    }
}

/// Writes one reply. Each line of the tool's JSON output is sent to `on_event` as it arrives.
#[tauri::command]
pub async fn chat_cli_run(
    runs: State<'_, ChatRuns>,
    location: State<'_, DataLocation>,
    args: CliArgs,
    on_event: Channel<String>,
) -> CmdResult<CliResult> {
    let tool = Tool::parse(&args.tool)?;
    let exe = find_in(tool, &search_dirs()).ok_or_else(|| {
        format!(
            "Couldn't find the `{}` command. Install it first.",
            tool.name()
        )
    })?;
    let cli_args = build_args(tool, args.model.as_deref(), args.system.as_deref())?;
    let payload = stdin_for(tool, args.system.as_deref(), &args.prompt);
    // An empty private folder, so no project files or instructions are picked up.
    let workdir = location.root.join("chat");
    std::fs::create_dir_all(&workdir).map_err(|e| e.to_string())?;

    let runs = runs.inner().clone();
    let run = runs.start(&args.run_id)?;
    let result = tauri::async_runtime::spawn_blocking(move || {
        run_cli(&exe, &cli_args, &workdir, payload, &run, |line| {
            on_event.send(line).is_ok()
        })
    })
    .await
    .map_err(|e| e.to_string());
    runs.finish(&args.run_id);
    result?
}

fn run_cli(
    exe: &Path,
    args: &[String],
    workdir: &Path,
    payload: String,
    run: &Run,
    mut on_line: impl FnMut(String) -> bool,
) -> CmdResult<CliResult> {
    let mut child = command(exe)
        .args(args)
        .current_dir(workdir)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|e| format!("Couldn't start {}: {e}", exe.display()))?;
    *run.pid.lock().unwrap() = Some(child.id());
    // Stopped between the click and the process starting.
    if run.stop.load(Ordering::SeqCst) {
        kill_tree(child.id());
    }

    let stdin = child.stdin.take();
    std::thread::spawn(move || {
        if let Some(mut stdin) = stdin {
            let _ = stdin.write_all(payload.as_bytes());
        }
    });
    let stderr = child.stderr.take();
    let stderr_reader = std::thread::spawn(move || {
        let mut bytes = Vec::new();
        if let Some(mut s) = stderr {
            let _ = s.read_to_end(&mut bytes);
        }
        tail(&String::from_utf8_lossy(&bytes), 4000).to_string()
    });
    if let Some(stdout) = child.stdout.take() {
        for line in BufReader::new(stdout).split(b'\n') {
            let Ok(line) = line else { break };
            let line = String::from_utf8_lossy(&line).trim().to_string();
            if !line.is_empty() && !on_line(line) {
                // The window is gone: nobody is reading this reply any more.
                kill_tree(child.id());
                break;
            }
        }
    }
    let status = child.wait().map_err(|e| e.to_string())?;
    // The process id may be reused from here on, so a late stop must not signal it.
    *run.pid.lock().unwrap() = None;
    Ok(CliResult {
        exit_code: status.code(),
        stderr: stderr_reader.join().unwrap_or_default(),
        stopped: run.stop.load(Ordering::SeqCst),
    })
}

#[tauri::command]
pub fn chat_stop(runs: State<'_, ChatRuns>, run_id: String) {
    runs.stop(&run_id);
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CliStatus {
    installed: bool,
    signed_in: bool,
}

/// Whether a tool is installed and signed in (`claude auth status`, `codex login status`).
/// Both exit with 0 only when signed in. Their output can name the account, so it isn't passed on.
#[tauri::command]
pub async fn chat_cli_status(tool: String) -> CmdResult<CliStatus> {
    let tool = Tool::parse(&tool)?;
    tauri::async_runtime::spawn_blocking(move || {
        let Some(exe) = find_in(tool, &search_dirs()) else {
            return CliStatus {
                installed: false,
                signed_in: false,
            };
        };
        let args: &[&str] = match tool {
            Tool::Claude => &["auth", "status"],
            Tool::Codex => &["login", "status"],
        };
        let signed_in = command(&exe)
            .args(args)
            .stdin(Stdio::null())
            .output()
            .is_ok_and(|o| o.status.success());
        CliStatus {
            installed: true,
            signed_in,
        }
    })
    .await
    .map_err(|e| e.to_string())
}

#[derive(Serialize, PartialEq, Debug)]
pub struct ModelInfo {
    id: String,
    label: String,
}

/// Models Codex offers this account, from its own cache (`~/.codex/models_cache.json`).
fn codex_models_from(cache: &str) -> Vec<ModelInfo> {
    let Ok(v) = serde_json::from_str::<serde_json::Value>(cache) else {
        return Vec::new();
    };
    let Some(models) = v["models"].as_array() else {
        return Vec::new();
    };
    models
        .iter()
        .filter(|m| m["visibility"].as_str().is_none_or(|vis| vis == "list"))
        .filter_map(|m| {
            let id = m["slug"].as_str().filter(|s| valid_token(s))?;
            Some(ModelInfo {
                id: id.into(),
                label: m["display_name"].as_str().unwrap_or(id).into(),
            })
        })
        .collect()
}

#[tauri::command]
pub fn chat_codex_models() -> Vec<ModelInfo> {
    std::env::var_os("CODEX_HOME")
        .map(PathBuf::from)
        .or_else(|| home().map(|h| h.join(".codex")))
        .and_then(|h| std::fs::read_to_string(h.join("models_cache.json")).ok())
        .map(|t| codex_models_from(&t))
        .unwrap_or_default()
}

// ── Ollama ─────────────────────────────────────────────────────────────────────────────────

/// `http(s)://host[:port]` with nothing after it (a trailing slash is dropped).
fn base_url(raw: Option<&str>) -> CmdResult<String> {
    let s = raw
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or(OLLAMA_URL)
        .trim_end_matches('/');
    let host = s
        .strip_prefix("http://")
        .or_else(|| s.strip_prefix("https://"))
        .unwrap_or("");
    let ok = !host.is_empty()
        && host.len() <= 255
        && host
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || ".-:[]".contains(c));
    if !ok {
        return Err(format!("The Ollama address should look like {OLLAMA_URL}"));
    }
    Ok(s.to_string())
}

fn http(timeout: Option<Duration>) -> CmdResult<reqwest::Client> {
    // reqwest is built without a default TLS provider (shared with the updater).
    if rustls::crypto::CryptoProvider::get_default().is_none() {
        let _ = rustls::crypto::ring::default_provider().install_default();
    }
    let mut b = reqwest::Client::builder()
        .connect_timeout(Duration::from_secs(5))
        .redirect(reqwest::redirect::Policy::none())
        .no_proxy();
    if let Some(t) = timeout {
        b = b.timeout(t);
    }
    b.build().map_err(|e| e.to_string())
}

fn ollama_error(e: reqwest::Error, base: &str) -> String {
    if e.is_connect() {
        format!("Ollama isn't running at {base}. Open the Ollama app, then try again.")
    } else if e.is_timeout() {
        "Ollama took too long to answer.".into()
    } else {
        format!("Ollama: {e}")
    }
}

/// Ollama's error body is `{"error": "..."}`.
async fn ollama_failure(resp: reqwest::Response) -> String {
    let status = resp.status();
    let text = resp.text().await.unwrap_or_default();
    serde_json::from_str::<serde_json::Value>(&text)
        .ok()
        .and_then(|v| v["error"].as_str().map(String::from))
        .unwrap_or_else(|| format!("Ollama answered {status}"))
}

/// Names of the models installed in Ollama.
#[tauri::command]
pub async fn chat_ollama_models(url: Option<String>) -> CmdResult<Vec<String>> {
    let base = base_url(url.as_deref())?;
    let resp = http(Some(Duration::from_secs(8)))?
        .get(format!("{base}/api/tags"))
        .send()
        .await
        .map_err(|e| ollama_error(e, &base))?;
    if !resp.status().is_success() {
        return Err(ollama_failure(resp).await);
    }
    let v: serde_json::Value = resp.json().await.map_err(|e| e.to_string())?;
    Ok(v["models"]
        .as_array()
        .map(|list| {
            list.iter()
                .filter_map(|m| m["name"].as_str().map(String::from))
                .collect()
        })
        .unwrap_or_default())
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OllamaArgs {
    run_id: String,
    url: Option<String>,
    model: String,
    /// `[{ role, content }]`
    messages: Vec<serde_json::Value>,
}

/// Writes one reply with Ollama. Returns true when it was stopped.
#[tauri::command]
pub async fn chat_ollama_run(
    runs: State<'_, ChatRuns>,
    args: OllamaArgs,
    on_event: Channel<String>,
) -> CmdResult<bool> {
    let base = base_url(args.url.as_deref())?;
    if !valid_token(&args.model) {
        return Err("Choose an Ollama model first.".into());
    }
    let runs = runs.inner().clone();
    let run = runs.start(&args.run_id)?;
    let body =
        serde_json::json!({ "model": args.model, "messages": args.messages, "stream": true });
    let result = stream_ollama(&base, &body, &run, |line| on_event.send(line).is_ok()).await;
    runs.finish(&args.run_id);
    result
}

/// Waits up to half a second, so a stop is noticed while a model is still loading.
async fn briefly<F: std::future::Future>(f: F) -> Option<F::Output> {
    tokio::time::timeout(Duration::from_millis(500), f)
        .await
        .ok()
}

async fn stream_ollama(
    base: &str,
    body: &serde_json::Value,
    run: &Run,
    mut on_line: impl FnMut(String) -> bool,
) -> CmdResult<bool> {
    let stopped = || run.stop.load(Ordering::SeqCst);
    let mut send = Box::pin(
        http(None)?
            .post(format!("{base}/api/chat"))
            .json(body)
            .send(),
    );
    let mut resp = loop {
        if stopped() {
            return Ok(true);
        }
        if let Some(r) = briefly(&mut send).await {
            break r.map_err(|e| ollama_error(e, base))?;
        }
    };
    if !resp.status().is_success() {
        return Err(ollama_failure(resp).await);
    }
    let mut buf: Vec<u8> = Vec::new();
    loop {
        if stopped() {
            return Ok(true);
        }
        let Some(chunk) = briefly(resp.chunk()).await else {
            continue;
        };
        let Some(chunk) = chunk.map_err(|e| ollama_error(e, base))? else {
            break;
        };
        buf.extend_from_slice(&chunk);
        while let Some(i) = buf.iter().position(|b| *b == b'\n') {
            let line: Vec<u8> = buf.drain(..=i).collect();
            let line = String::from_utf8_lossy(&line).trim().to_string();
            if !line.is_empty() && !on_line(line) {
                return Ok(true);
            }
        }
    }
    let rest = String::from_utf8_lossy(&buf).trim().to_string();
    if !rest.is_empty() {
        on_line(rest);
    }
    Ok(false)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn has_pair(args: &[String], a: &str, b: &str) -> bool {
        args.windows(2).any(|w| w[0] == a && w[1] == b)
    }

    #[test]
    fn claude_gets_no_tools_servers_or_saved_session() {
        let args = build_args(Tool::Claude, Some("opus"), Some("Be brief.\nPlease.")).unwrap();
        assert!(has_pair(&args, "--tools", ""));
        assert!(has_pair(&args, "--permission-mode", "dontAsk"));
        assert!(has_pair(&args, "--permission-prompts", "none"));
        assert!(args.contains(&"--strict-mcp-config".to_string()));
        assert!(args.contains(&"--no-session-persistence".to_string()));
        assert!(has_pair(&args, "--model", "opus"));
        assert!(has_pair(&args, "--system-prompt", "Be brief. Please."));
    }

    #[test]
    fn codex_is_read_only_without_shell_or_user_config() {
        let args = build_args(Tool::Codex, None, Some("Be brief.")).unwrap();
        assert!(has_pair(&args, "--disable", "shell_tool"));
        assert!(has_pair(&args, "--disable", "unified_exec"));
        assert!(has_pair(&args, "--disable", "view_image"));
        assert!(has_pair(&args, "--disable", "apps"));
        assert!(has_pair(&args, "-c", "sandbox_mode=\"read-only\""));
        assert!(args.contains(&"--ignore-user-config".to_string()));
        assert!(args.contains(&"--ephemeral".to_string()));
        assert_eq!(args.last().unwrap(), "-");
        // Its instructions travel with the message instead.
        let sent = stdin_for(Tool::Codex, Some("Be brief."), "Hi");
        assert!(sent.starts_with("<instructions>\nBe brief."));
        assert!(sent.ends_with("Hi"));
        assert_eq!(stdin_for(Tool::Claude, Some("Be brief."), "Hi"), "Hi");
    }

    #[test]
    fn rejects_values_that_could_be_read_as_options() {
        assert!(build_args(Tool::Claude, Some("--dangerously-skip-permissions"), None).is_err());
        assert!(build_args(Tool::Codex, Some("a b"), None).is_err());
        assert!(Tool::parse("bash").is_err());
        assert!(valid_token("qwen3:8b") && valid_token("hf.co/org/model@v1"));
    }

    #[test]
    fn ollama_address_is_a_plain_origin() {
        assert_eq!(base_url(None).unwrap(), OLLAMA_URL);
        assert_eq!(
            base_url(Some(" http://nas:11434/ ")).unwrap(),
            "http://nas:11434"
        );
        for bad in [
            "nas:11434",
            "file:///etc",
            "http://",
            "http://a/b",
            "http://u@h",
        ] {
            assert!(base_url(Some(bad)).is_err(), "{bad}");
        }
    }

    #[test]
    fn reads_codex_models_and_skips_hidden_ones() {
        let cache = r#"{"models":[
            {"slug":"m-1","display_name":"M 1","visibility":"list"},
            {"slug":"m-2","visibility":"hide"},
            {"slug":"m-3"}]}"#;
        let ids: Vec<_> = codex_models_from(cache).into_iter().map(|m| m.id).collect();
        assert_eq!(ids, ["m-1", "m-3"]);
        assert!(codex_models_from("not json").is_empty());
    }

    #[test]
    fn tail_keeps_whole_characters() {
        assert_eq!(tail("abc", 10), "abc");
        assert_eq!(tail("héllo", 4), "llo");
    }

    #[test]
    fn stopping_ends_a_running_tool_and_everything_before_it_starts() {
        let (exe, args): (&str, Vec<String>) = if cfg!(windows) {
            (
                "C:\\Windows\\System32\\ping.exe",
                vec!["-n".into(), "30".into(), "127.0.0.1".into()],
            )
        } else {
            ("/bin/sleep", vec!["30".into()])
        };
        let dir = tempfile::tempdir().unwrap();
        let started = std::time::Instant::now();

        let runs = ChatRuns::default();
        let run = runs.start("r1").unwrap();
        let stopper = runs.clone();
        std::thread::spawn(move || {
            std::thread::sleep(Duration::from_millis(400));
            stopper.stop("r1");
        });
        let r = run_cli(
            Path::new(exe),
            &args,
            dir.path(),
            String::new(),
            &run,
            |_| true,
        )
        .unwrap();
        assert!(r.stopped);

        // Stopped before the process exists: it must not be left running.
        let run = runs.start("r2").unwrap();
        runs.stop("r2");
        let r = run_cli(
            Path::new(exe),
            &args,
            dir.path(),
            String::new(),
            &run,
            |_| true,
        )
        .unwrap();
        assert!(r.stopped);
        assert!(started.elapsed() < Duration::from_secs(15));
    }
}
