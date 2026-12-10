//! MCP 창이 보여 줄 정보: 번들된 서버 파일 경로와 node 경로.

use std::path::{Path, PathBuf};

use serde::Serialize;

#[derive(Serialize, Debug, PartialEq)]
pub struct McpInfo {
    pub server: Option<String>,
    pub node: Option<String>,
}

/// node를 찾는다: Homebrew(Apple Silicon), /usr/local 순서로 보고, 없으면 로그인 셸의 `command -v node` 결과가
/// 실제 파일일 때 그것을 쓴다.
pub(crate) fn find_node(exists: impl Fn(&Path) -> bool, shell: impl FnOnce() -> Option<String>) -> Option<String> {
    for fixed in ["/opt/homebrew/bin/node", "/usr/local/bin/node"] {
        if exists(Path::new(fixed)) {
            return Some(fixed.to_string());
        }
    }
    // 로그인 설정(.zprofile, .zshenv)이 무언가 출력하면 그 뒤에 온다: 마지막 빈 줄 아닌 줄을 쓴다.
    let out = shell()?;
    let path = out.lines().map(str::trim).rfind(|l| !l.is_empty())?;
    (path.starts_with('/') && exists(Path::new(path))).then(|| path.to_string())
}

/// 서버 파일. 개발 빌드: 저장소의 `mcp/dist/tastenote-mcp.js`, 없으면 리소스. 배포 빌드: 리소스 `mcp/tastenote-mcp.js`만.
pub(crate) fn find_server(debug: bool, resource: Option<PathBuf>, repo: PathBuf, exists: impl Fn(&Path) -> bool) -> Option<PathBuf> {
    // 개발 중에는 저장소의 mcp/dist가 먼저다. target/debug의 리소스 복사본은 `cargo clean`이면 사라져 붙인 설정이 깨진다.
    let order = if debug { [Some(repo), resource] } else { [resource, None] };
    order.into_iter().flatten().find(|p| exists(p))
}

/// `/bin/zsh -lc 'command -v node'`의 출력. 로그인 설정이 멈춰도 창이 기다리지 않게 3초에서 끊는다.
fn login_shell_node() -> Option<String> {
    use std::process::{Command, Stdio};
    use std::time::{Duration, Instant};

    let mut child = Command::new("/bin/zsh")
        .args(["-lc", "command -v node"])
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .ok()?;
    let start = Instant::now();
    loop {
        match child.try_wait() {
            Ok(Some(_)) => break,
            Ok(None) if start.elapsed() < Duration::from_secs(3) => std::thread::sleep(Duration::from_millis(20)),
            _ => {
                let _ = child.kill();
                let _ = child.wait();
                return None;
            }
        }
    }
    let out = child.wait_with_output().ok()?;
    out.status.success().then(|| String::from_utf8_lossy(&out.stdout).into_owned())
}

fn is_file(p: &Path) -> bool {
    p.is_file()
}

/// 저장소의 서버 빌드 경로(개발 빌드에서만 쓴다).
fn repo_server() -> PathBuf {
    let p = Path::new(env!("CARGO_MANIFEST_DIR")).join("../mcp/dist/tastenote-mcp.js");
    p.canonicalize().unwrap_or(p)
}

#[tauri::command]
pub async fn mcp_info(app: tauri::AppHandle) -> McpInfo {
    use tauri::Manager;
    let resource = app.path().resource_dir().ok().map(|d| d.join("mcp/tastenote-mcp.js"));
    tauri::async_runtime::spawn_blocking(move || McpInfo {
        server: find_server(cfg!(debug_assertions), resource, repo_server(), is_file).map(|p| p.to_string_lossy().into_owned()),
        node: find_node(is_file, login_shell_node),
    })
    .await
    .unwrap_or(McpInfo { server: None, node: None })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::cell::Cell;

    fn only(paths: &'static [&'static str]) -> impl Fn(&Path) -> bool {
        move |p: &Path| paths.iter().any(|q| Path::new(q) == p)
    }

    #[test]
    fn node_prefers_homebrew() {
        let asked = Cell::new(false);
        let got = find_node(only(&["/opt/homebrew/bin/node", "/usr/local/bin/node"]), || {
            asked.set(true);
            Some("/elsewhere/node".into())
        });
        assert_eq!(got.as_deref(), Some("/opt/homebrew/bin/node"));
        assert!(!asked.get(), "the shell is not asked when a fixed path exists");
    }

    #[test]
    fn node_then_usr_local() {
        let got = find_node(only(&["/usr/local/bin/node"]), || Some("/elsewhere/node".into()));
        assert_eq!(got.as_deref(), Some("/usr/local/bin/node"));
    }

    #[test]
    fn node_then_login_shell_if_the_file_exists() {
        let got = find_node(only(&["/Users/a/.nvm/versions/node/v22/bin/node"]), || {
            Some("/Users/a/.nvm/versions/node/v22/bin/node\n".into())
        });
        assert_eq!(got.as_deref(), Some("/Users/a/.nvm/versions/node/v22/bin/node"));
    }

    #[test]
    fn node_shell_output_that_is_not_a_file_is_ignored() {
        // `command -v` prints just the name for an alias or a function.
        assert_eq!(find_node(only(&[]), || Some("node\n".into())), None);
        assert_eq!(find_node(only(&[]), || Some("/missing/node".into())), None);
        assert_eq!(find_node(only(&[]), || None), None);
    }

    #[test]
    fn node_login_shell_output_with_a_banner_uses_the_last_line() {
        // A .zprofile or .zshenv that prints something puts it before `command -v`'s line.
        let got = find_node(only(&["/Users/a/.local/share/fnm/node-versions/v22/installation/bin/node"]), || {
            Some("Welcome back!\nnvm: using v22\n  /Users/a/.local/share/fnm/node-versions/v22/installation/bin/node  \n\n".into())
        });
        assert_eq!(got.as_deref(), Some("/Users/a/.local/share/fnm/node-versions/v22/installation/bin/node"));
    }

    const RES: &str = "/App/Resources/mcp/tastenote-mcp.js";
    const REPO: &str = "/repo/mcp/dist/tastenote-mcp.js";

    #[test]
    fn debug_prefers_the_repo_build() {
        let got = find_server(true, Some(RES.into()), REPO.into(), only(&[RES, REPO]));
        assert_eq!(got, Some(PathBuf::from(REPO)));
    }

    #[test]
    fn debug_falls_back_to_the_resource() {
        let got = find_server(true, Some(RES.into()), REPO.into(), only(&[RES]));
        assert_eq!(got, Some(PathBuf::from(RES)));
    }

    #[test]
    fn release_uses_only_the_resource() {
        assert_eq!(find_server(false, Some(RES.into()), REPO.into(), only(&[RES, REPO])), Some(PathBuf::from(RES)));
        assert_eq!(find_server(false, Some(RES.into()), REPO.into(), only(&[REPO])), None);
    }

    #[test]
    fn server_missing() {
        assert_eq!(find_server(true, Some(RES.into()), REPO.into(), only(&[])), None);
        assert_eq!(find_server(false, None, REPO.into(), only(&[])), None);
    }
}
