//! On-demand installation of the pinned, unmodified OpenAI runtime.
use reqwest::{redirect::Policy, Client};
use sha2::{Digest, Sha256};
use std::{io, path::PathBuf, time::Duration};
use tauri::{AppHandle, Manager};
use tempfile::NamedTempFile;
use tokio::io::AsyncWriteExt;

const VERSION: &str = "0.172.0";
const MAX_EXTRACTED: u64 = 512 * 1024 * 1024;

struct Asset {
    name: &'static str,
    size: u64,
    sha: &'static str,
}

fn asset(os: &str, arch: &str) -> Option<Asset> {
    let (name, size, sha) = match (os, arch) {
        ("linux", "x86_64") => (
            "codex-x86_64-unknown-linux-musl.zst",
            92208108,
            "5144cc0854bacf5c10ee9b263ff119184e6dbd63b455a3c7233316c06f5d9d82",
        ),
        ("linux", "aarch64") => (
            "codex-aarch64-unknown-linux-musl.zst",
            92182810,
            "05e63a382fdf73f992e5cd98c8542d4fbffa37e31411abca16cc35e837190bfa",
        ),
        ("windows", "x86_64") => (
            "codex-x86_64-pc-windows-msvc.exe.zst",
            102503045,
            "15fb7134304d40c3456cc1dd90a25abea5ceab654e3fa50157d3fe85870e4b17",
        ),
        ("windows", "aarch64") => (
            "codex-aarch64-pc-windows-msvc.exe.zst",
            94853678,
            "829c0533ba27e00e9df05c11327413870828335757c980cb6c168eb0da9418c7",
        ),
        _ => return None,
    };
    Some(Asset { name, size, sha })
}

pub fn executable(app: &AppHandle) -> Result<PathBuf, String> {
    asset(std::env::consts::OS, std::env::consts::ARCH).ok_or("unsupported")?;
    Ok(app
        .path()
        .app_cache_dir()
        .map_err(|_| "storage")?
        .join("chatgpt-runtime")
        .join(VERSION)
        .join(if cfg!(windows) { "codex.exe" } else { "codex" }))
}

fn unpack(archive: NamedTempFile, path: PathBuf) -> io::Result<()> {
    use std::io::Read;
    let mut decoder = zstd::Decoder::new(archive.reopen()?)?;
    decoder.window_log_max(27)?;
    let mut output = NamedTempFile::new_in(path.parent().ok_or(io::ErrorKind::InvalidInput)?)?;
    let size = io::copy(&mut decoder.take(MAX_EXTRACTED + 1), output.as_file_mut())?;
    if !(1..=MAX_EXTRACTED).contains(&size) {
        return Err(io::ErrorKind::InvalidData.into());
    }
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        output
            .as_file()
            .set_permissions(std::fs::Permissions::from_mode(0o700))?;
    }
    output.as_file().sync_all()?;
    match output.persist_noclobber(&path) {
        Ok(_) => Ok(()),
        Err(e) if e.error.kind() == io::ErrorKind::AlreadyExists && path.is_file() => Ok(()),
        Err(e) => Err(e.error),
    }
}

pub async fn prepare(app: &AppHandle) -> Result<(), String> {
    let path = executable(app)?;
    if path.is_file() {
        return Ok(());
    }
    let asset = asset(std::env::consts::OS, std::env::consts::ARCH).ok_or("unsupported")?;
    let directory = path.parent().ok_or("storage")?;
    tokio::fs::create_dir_all(directory)
        .await
        .map_err(|_| "storage")?;
    let archive = NamedTempFile::new_in(directory).map_err(|_| "storage")?;
    let mut out = tokio::fs::File::from_std(archive.reopen().map_err(|_| "storage")?);
    let client = Client::builder()
        .connect_timeout(Duration::from_secs(15))
        .read_timeout(Duration::from_secs(30))
        .redirect(Policy::custom(|hop| {
            let url = hop.url();
            if hop.previous().len() <= 4
                && url.scheme() == "https"
                && matches!(
                    url.host_str(),
                    Some(
                        "github.com"
                            | "release-assets.githubusercontent.com"
                            | "objects.githubusercontent.com"
                    )
                )
            {
                hop.follow()
            } else {
                hop.error("Unexpected release redirect")
            }
        }))
        .build()
        .map_err(|_| "download")?;
    let url = format!(
        "https://github.com/openai/codex/releases/download/rust-v{VERSION}/{}",
        asset.name
    );
    let mut response = client
        .get(url)
        .send()
        .await
        .map_err(|_| "download")?
        .error_for_status()
        .map_err(|_| "download")?;
    let mut sum = Sha256::new();
    let mut size = 0;
    while let Some(bytes) = response.chunk().await.map_err(|_| "download")? {
        size += bytes.len() as u64;
        if size > asset.size {
            return Err("integrity".into());
        }
        sum.update(&bytes);
        out.write_all(&bytes).await.map_err(|_| "storage")?;
    }
    let digest: String = sum.finalize().iter().map(|b| format!("{b:02x}")).collect();
    if size != asset.size || digest != asset.sha {
        return Err("integrity".into());
    }
    out.flush().await.map_err(|_| "storage")?;
    drop(out);
    tokio::task::spawn_blocking(move || unpack(archive, path))
        .await
        .map_err(|_| "storage")?
        .map_err(|_| "storage".into())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn assets_are_pinned_to_supported_targets() {
        for os in ["linux", "windows"] {
            for arch in ["x86_64", "aarch64"] {
                let a = asset(os, arch).unwrap();
                assert!(
                    a.size > 0 && a.sha.len() == 64 && a.sha.bytes().all(|c| c.is_ascii_hexdigit())
                );
                assert_eq!(a.name.ends_with(".exe.zst"), os == "windows");
            }
        }
        assert!(asset("macos", "x86_64").is_none());
    }
}
