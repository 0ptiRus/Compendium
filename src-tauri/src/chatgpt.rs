//! Managed ChatGPT authentication over the official App Server stdio protocol.
use crate::runtime;
use reqwest::Url;
use serde::Serialize;
use serde_json::{json, Value};
use std::{process::Stdio, sync::Arc, time::Duration};
use tauri::{ipc::Channel, AppHandle, Manager, State};
use tokio::{
    io::{AsyncBufReadExt, AsyncReadExt, AsyncWriteExt, BufReader},
    process::{Child, ChildStdin, ChildStdout, Command},
    sync::{Mutex, Notify},
    time::timeout,
};

#[derive(Default)]
pub struct Login(Mutex<Option<Arc<Notify>>>);

#[derive(Clone, Copy, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Status {
    NotInstalled,
    SignedOut,
    Connected,
    Connecting,
}

pub fn command(app: &AppHandle) -> Result<Command, String> {
    let executable = runtime::executable(app)?;
    if !executable.is_file() {
        return Err("not_installed".into());
    }
    let root = app
        .path()
        .app_data_dir()
        .map_err(|_| "storage")?
        .join("chatgpt-account");
    let mut builder = std::fs::DirBuilder::new();
    #[cfg(unix)]
    {
        use std::os::unix::fs::DirBuilderExt;
        builder.mode(0o700);
    }
    match builder.create(&root) {
        Ok(_) => (),
        Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists && root.is_dir() => (),
        Err(_) => return Err("storage".into()),
    }
    let mut cmd = Command::new(executable);
    #[cfg(windows)]
    cmd.creation_flags(0x08000000); // CREATE_NO_WINDOW
    cmd.current_dir(&root)
        .kill_on_drop(true)
        .env("CODEX_HOME", root)
        .env_remove("OPENAI_API_KEY")
        .env_remove("OPENAI_BASE_URL")
        .env_remove("CODEX_ACCESS_TOKEN")
        .env_remove("CODEX_API_KEY")
        .env_remove("CODEX_INTERNAL_ORIGINATOR_OVERRIDE")
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null());
    Ok(cmd)
}

struct AppServer {
    _child: Child,
    input: ChildStdin,
    output: BufReader<ChildStdout>,
    next_id: u64,
}

impl AppServer {
    async fn start(app: &AppHandle) -> Result<Self, String> {
        let mut child = command(app)?
            .args([
                "app-server",
                "--listen",
                "stdio://",
                "-c",
                "cli_auth_credentials_store=\"file\"",
                "--disable",
                "apps",
                "--disable",
                "plugins",
                "--disable",
                "hooks",
            ])
            .spawn()
            .map_err(|_| "runtime")?;
        let input = child.stdin.take().ok_or("runtime")?;
        let output = BufReader::new(child.stdout.take().ok_or("runtime")?);
        let mut server = Self {
            _child: child,
            input,
            output,
            next_id: 0,
        };
        server.call("initialize", json!({"clientInfo":{"name":"compendium","title":"Compendium","version":env!("CARGO_PKG_VERSION")}})).await?;
        server.send(json!({"method":"initialized"})).await?;
        Ok(server)
    }

    async fn send(&mut self, message: Value) -> Result<(), String> {
        let mut line = message.to_string();
        line.push('\n');
        self.input
            .write_all(line.as_bytes())
            .await
            .map_err(|_| "runtime".into())
    }

    async fn receive(&mut self) -> Result<Value, String> {
        let mut line = Vec::new();
        (&mut self.output)
            .take(131073)
            .read_until(b'\n', &mut line)
            .await
            .map_err(|_| "runtime")?;
        if line.len() > 131072 || !line.ends_with(b"\n") {
            return Err("runtime".into());
        }
        serde_json::from_slice(&line).map_err(|_| "runtime".into())
    }

    async fn call(&mut self, method: &str, params: Value) -> Result<Value, String> {
        let id = self.next_id;
        self.next_id += 1;
        self.send(json!({"id":id,"method":method,"params":params}))
            .await?;
        loop {
            let message = self.receive().await?;
            if message.get("id").and_then(Value::as_u64) == Some(id) {
                return message
                    .get("result")
                    .cloned()
                    .ok_or_else(|| "account".into());
            }
        }
    }

    async fn signed_in(&mut self) -> Result<bool, String> {
        let data = self
            .call("account/read", json!({"refreshToken":false}))
            .await?;
        Ok(data.pointer("/account/type").and_then(Value::as_str) == Some("chatgpt"))
    }
}

fn browser_url(value: &str) -> Option<Url> {
    let url = Url::parse(value).ok()?;
    if url.scheme() != "https"
        || url.host_str() != Some("auth.openai.com")
        || url.port().is_some()
        || !url.username().is_empty()
        || url.password().is_some()
        || url.fragment().is_some()
        || url.path() != "/oauth/authorize"
    {
        return None;
    }
    Some(url)
}

pub async fn signed_in(app: &AppHandle) -> Result<bool, String> {
    timeout(Duration::from_secs(8), async {
        AppServer::start(app).await?.signed_in().await
    })
    .await
    .map_err(|_| "account")?
}

#[tauri::command]
pub async fn chatgpt_status(app: AppHandle, login: State<'_, Login>) -> Result<Status, String> {
    if login.0.lock().await.is_some() {
        return Ok(Status::Connecting);
    }
    if !runtime::executable(&app)?.is_file() {
        return Ok(Status::NotInstalled);
    }
    Ok(if signed_in(&app).await? {
        Status::Connected
    } else {
        Status::SignedOut
    })
}

async fn sign_in(app: &AppHandle, phase: Channel<&'static str>) -> Result<(), String> {
    if !runtime::executable(app)?.is_file() {
        let _ = phase.send("download");
        timeout(Duration::from_secs(8 * 60), runtime::prepare(app))
            .await
            .map_err(|_| "download")??;
    }
    let _ = phase.send("starting");
    let (mut server, start) = timeout(Duration::from_secs(15), async {
        let mut server = AppServer::start(app).await?;
        if server.signed_in().await? {
            return Ok::<_, String>((server, None));
        }
        let response = server
            .call("account/login/start", json!({"type":"chatgpt"}))
            .await?;
        Ok((server, Some(response)))
    })
    .await
    .map_err(|_| "account")??;
    let Some(start) = start else {
        return Ok(());
    };
    let id = start
        .get("loginId")
        .and_then(Value::as_str)
        .ok_or("account")?;
    let url = start
        .get("authUrl")
        .and_then(Value::as_str)
        .and_then(browser_url)
        .ok_or("account")?;
    open::that_detached(url.as_str()).map_err(|_| "browser")?;
    let _ = phase.send("browser");
    timeout(Duration::from_secs(5 * 60), async {
        loop {
            let event = server.receive().await?;
            if event.get("method").and_then(Value::as_str) == Some("account/login/completed")
                && event.pointer("/params/loginId").and_then(Value::as_str) == Some(id)
            {
                if event.pointer("/params/success").and_then(Value::as_bool) != Some(true) {
                    return Err("account".into());
                }
                return if server.signed_in().await? {
                    Ok(())
                } else {
                    Err("account".into())
                };
            }
        }
    })
    .await
    .map_err(|_| "login_timeout")?
}

#[tauri::command]
pub async fn chatgpt_connect(
    app: AppHandle,
    login: State<'_, Login>,
    phase: Channel<&'static str>,
) -> Result<(), String> {
    let cancel = Arc::new(Notify::new());
    {
        let mut pending = login.0.lock().await;
        if pending.is_some() {
            return Err("busy".into());
        }
        *pending = Some(cancel.clone());
    }
    let result = tokio::select! { biased;
        _ = cancel.notified() => Err("canceled".into()),
        result = sign_in(&app, phase) => result,
    };
    *login.0.lock().await = None;
    result
}

#[tauri::command]
pub async fn chatgpt_cancel(login: State<'_, Login>) -> Result<(), String> {
    // Leave the slot occupied until the first server has shut down.
    if let Some(cancel) = &*login.0.lock().await {
        cancel.notify_one();
    }
    Ok(())
}

#[tauri::command]
pub async fn chatgpt_disconnect(app: AppHandle, login: State<'_, Login>) -> Result<(), String> {
    let lock = login.0.lock().await;
    if lock.is_some() {
        return Err("busy".into());
    }
    timeout(Duration::from_secs(8), async {
        let mut server = AppServer::start(&app).await?;
        server.call("account/logout", json!({})).await?;
        if server.signed_in().await? {
            return Err("account".into());
        }
        Ok(())
    })
    .await
    .map_err(|_| "account")?
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn only_openai_authorization_url_is_opened() {
        assert!(browser_url("https://auth.openai.com/oauth/authorize?foo=bar").is_some());
        for url in [
            "https://auth.openai.com.evil.test/oauth/authorize",
            "file:///x",
            "https://user@auth.openai.com/oauth/authorize",
            "https://auth.openai.com/other",
            "http://auth.openai.com/oauth/authorize",
        ] {
            assert!(browser_url(url).is_none());
        }
    }
}
