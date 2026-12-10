//! 끌어오거나 붙여넣은 파일을 보드 폴더로 복사한다. 이름은 Finder처럼 `name 2.ext`로 피한다.

use crate::store::{resolve_target, root_path};
use serde::Serialize;
use std::fs;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{Duration, Instant};

#[derive(Serialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Imported {
    /// 보드 폴더 안의 최종 파일 이름.
    pub file: String,
    pub size: u64,
}

pub(crate) fn io<T>(r: std::io::Result<T>) -> Result<T, String> {
    r.map_err(|e| e.to_string())
}

static COUNTER: AtomicU64 = AtomicU64::new(0);

/// 같은 프로세스 안에서도 겹치지 않는 임시 이름. 원본 이름을 넣지 않아 이름이 길어도 실패하지 않는다.
pub(crate) fn tmp_name(tag: &str) -> String {
    format!(".{tag}-{}-{}.tmp", std::process::id(), COUNTER.fetch_add(1, Ordering::Relaxed))
}

pub(crate) fn exists(p: &Path) -> bool {
    p.symlink_metadata().is_ok()
}

/// `name.ext`도 `name.ext.md`도 없는 이름. 겹치면 `name 2.ext`, `name 3.ext`.
/// 앞 점은 떼고(숨김 파일이 되지 않게), 경로 조각이 들어 있으면 거절한다.
pub fn unique_name(dir: &Path, wanted: &str) -> Result<String, String> {
    if wanted.contains('/') || wanted.contains('\0') || wanted == ".." {
        return Err(format!("bad file name: {wanted:?}"));
    }
    let wanted = wanted.trim_start_matches('.');
    if wanted.is_empty() {
        return Err("empty file name".into());
    }
    let (stem, ext) = match wanted.rfind('.') {
        Some(i) if i > 0 => (&wanted[..i], &wanted[i..]),
        _ => (wanted, ""),
    };
    let taken = |n: &str| exists(&dir.join(n)) || exists(&dir.join(format!("{n}.md")));
    if !taken(wanted) {
        return Ok(wanted.to_string());
    }
    for i in 2u32.. {
        let cand = format!("{stem} {i}{ext}");
        if !taken(&cand) {
            return Ok(cand);
        }
    }
    Err("no free name".into())
}

/// 보드 폴더(루트 바로 아래 한 단계)를 푼다. 보드는 `board.json`을 쓸 때 만들어지므로, 없으면 만들지 않고 거절한다
/// (이름을 바꾸거나 휴지통에 보낸 보드를 진행 중인 복사가 되살리지 않게).
pub(crate) fn board_dir(root: &Path, board: &str) -> Result<PathBuf, String> {
    let mut parts = Path::new(board).components();
    match (parts.next(), parts.next()) {
        (Some(std::path::Component::Normal(_)), None) => {}
        _ => return Err(format!("bad board name: {board:?}")),
    }
    let dir = resolve_target(root, board)?;
    if !dir.is_dir() {
        return Err(format!("no such board: {board:?}"));
    }
    Ok(dir)
}

/// 대상이 이미 있으면 덮어쓰지 않고 `AlreadyExists`로 실패하는 rename(macOS `renamex_np` + `RENAME_EXCL`).
#[cfg(target_os = "macos")]
pub(crate) fn rename_excl(from: &Path, to: &Path) -> std::io::Result<()> {
    use std::os::unix::ffi::OsStrExt;
    let c = |p: &Path| std::ffi::CString::new(p.as_os_str().as_bytes()).map_err(|e| std::io::Error::other(e));
    let (f, t) = (c(from)?, c(to)?);
    // SAFETY: 두 경로는 NUL로 끝나는 유효한 C 문자열이다.
    if unsafe { libc::renamex_np(f.as_ptr(), t.as_ptr(), libc::RENAME_EXCL) } == 0 {
        Ok(())
    } else {
        Err(std::io::Error::last_os_error())
    }
}

#[cfg(not(target_os = "macos"))]
pub(crate) fn rename_excl(from: &Path, to: &Path) -> std::io::Result<()> {
    fs::hard_link(from, to)?;
    fs::remove_file(from)
}

/// 임시 파일에 `fill`로 채운 뒤 비어 있는 이름으로 옮긴다. 그 사이 같은 이름이 생기면 다음 번호로 다시 고른다.
pub(crate) fn place(dir: &Path, wanted: &str, fill: impl FnOnce(&Path) -> Result<(), String>) -> Result<String, String> {
    unique_name(dir, wanted)?; // 이름이 틀렸으면 복사 전에 거절한다.
    let tmp = dir.join(tmp_name("ingest"));
    if let Err(e) = fill(&tmp) {
        let _ = fs::remove_file(&tmp);
        return Err(e);
    }
    for _ in 0..16 {
        let name = match unique_name(dir, wanted) {
            Ok(n) => n,
            Err(e) => {
                let _ = fs::remove_file(&tmp);
                return Err(e);
            }
        };
        match rename_excl(&tmp, &dir.join(&name)) {
            Ok(()) => return Ok(name),
            // 그 사이 같은 이름이 생겼다. 다음 번호로 다시 고른다.
            Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => continue,
            Err(e) => {
                let _ = fs::remove_file(&tmp);
                return Err(e.to_string());
            }
        }
    }
    let _ = fs::remove_file(&tmp);
    Err("could not find a free name".into())
}

const THUMB_EXTS: &[&str] = &["mp4", "mov", "m4v", "webm", "mkv", "avi", "psd", "ai"];

/// Video, PSD, AI는 카드가 원본을 그대로 못 보여 주므로 Quick Look 미리보기가 필요하다.
pub fn needs_thumb(file: &str) -> bool {
    match file.rsplit_once('.') {
        Some((stem, ext)) if !stem.is_empty() => THUMB_EXTS.contains(&ext.to_ascii_lowercase().as_str()),
        _ => false,
    }
}

const QL_LIMIT: Duration = Duration::from_secs(10);

/// `qlmanage -t -s <size>`로 `src`의 미리보기를 `dest`(png)에 만든다. 10초 안에 끝나지 않거나 실패하면 `false`.
/// 만드는 동안 쓰는 임시 폴더는 `dest`와 같은 폴더에 두고 끝나면 지운다.
pub(crate) fn ql_png(src: &Path, size: u32, dest: &Path) -> bool {
    let (Some(dir), Some(src_name)) = (dest.parent(), src.file_name()) else {
        return false;
    };
    let out = dir.join(tmp_name("ql"));
    let done = (|| -> Option<()> {
        fs::create_dir_all(&out).ok()?;
        let mut child = Command::new("qlmanage")
            .args(["-t", "-s", &size.to_string(), "-o"])
            .arg(&out)
            .arg(src)
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .spawn()
            .ok()?;
        let start = Instant::now();
        let status = loop {
            if let Some(s) = child.try_wait().ok()? {
                break s;
            }
            if start.elapsed() > QL_LIMIT {
                let _ = child.kill();
                let _ = child.wait();
                return None;
            }
            std::thread::sleep(Duration::from_millis(50));
        };
        if !status.success() {
            return None;
        }
        let mut made = src_name.to_os_string();
        made.push(".png");
        let made = out.join(made);
        if fs::metadata(&made).ok()?.len() == 0 {
            return None;
        }
        fs::rename(&made, dest).ok()
    })();
    let _ = fs::remove_dir_all(&out);
    done.is_some()
}

/// `<보드>/.thumbs/<file>.png`를 만든다(800px). 실패하면 `false`.
pub fn make_thumb(board_dir: &Path, file: &str) -> bool {
    if !needs_thumb(file) {
        return false;
    }
    let thumbs = board_dir.join(".thumbs");
    let done = ql_png(&board_dir.join(file), 800, &thumbs.join(format!("{file}.png")));
    if !done {
        // 아무 것도 못 만들었으면 빈 .thumbs 폴더도 남기지 않는다.
        let _ = fs::remove_dir(&thumbs);
    }
    done
}

fn finish(dir: &Path, file: String) -> Result<Imported, String> {
    let size = io(fs::metadata(dir.join(&file)))?.len();
    Ok(Imported { file, size })
}

/// `src`를 보드 폴더로 복사한다(원본은 그대로). 폴더는 거절한다.
pub fn import_file_in(root: &Path, board: &str, src: &Path) -> Result<Imported, String> {
    if !src.is_absolute() {
        return Err(format!("not an absolute path: {}", src.display()));
    }
    if !io(fs::metadata(src))?.is_file() {
        return Err(format!("not a file: {}", src.display()));
    }
    let wanted = src.file_name().ok_or("no file name")?.to_string_lossy().into_owned();
    let dir = board_dir(root, board)?;
    // fs::copy는 APFS에서 clonefile이라 큰 영상도 빠르다.
    let file = place(&dir, &wanted, |tmp| io(fs::copy(src, tmp)).map(|_| ()))?;
    finish(&dir, file)
}

pub fn import_bytes_in(root: &Path, board: &str, name: &str, bytes: &[u8]) -> Result<Imported, String> {
    let dir = board_dir(root, board)?;
    let file = place(&dir, name, |tmp| io(fs::write(tmp, bytes)))?;
    finish(&dir, file)
}

/// 로컬 시각 `YYYY-MM-DD HHmmss`.
fn local_stamp() -> String {
    // SAFETY: time(null)과 localtime_r은 자기 스택의 tm에만 쓴다.
    unsafe {
        let t = libc::time(std::ptr::null_mut());
        let mut tm: libc::tm = std::mem::zeroed();
        libc::localtime_r(&t, &mut tm);
        format!(
            "{:04}-{:02}-{:02} {:02}{:02}{:02}",
            tm.tm_year + 1900,
            tm.tm_mon + 1,
            tm.tm_mday,
            tm.tm_hour,
            tm.tm_min,
            tm.tm_sec
        )
    }
}

pub fn pasted_name() -> String {
    format!("Pasted {}.png", local_stamp())
}

pub fn save_pasteboard_image_in(root: &Path, which: &str, board: &str) -> Result<Imported, String> {
    let png = crate::pasteboard::image_png(which)?.ok_or("no image on the pasteboard")?;
    import_bytes_in(root, board, &pasted_name(), &png)
}

// 파일 명령은 모두 async: 복사가 UI 스레드를 막지 않게 한다.
#[tauri::command(async)]
pub fn import_file(board: String, path: String) -> Result<Imported, String> {
    import_file_in(&root_path()?, &board, Path::new(&path))
}

#[tauri::command(async)]
pub fn import_bytes(board: String, name: String, bytes: Vec<u8>) -> Result<Imported, String> {
    import_bytes_in(&root_path()?, &board, &name, &bytes)
}

/// Quick Look 미리보기를 따로 만든다(가져오기를 막지 않게). 만들었으면 `true`.
pub fn make_preview_in(root: &Path, board: &str, file: &str) -> Result<bool, String> {
    let dir = board_dir(root, board)?;
    let mut parts = Path::new(file).components();
    match (parts.next(), parts.next()) {
        (Some(std::path::Component::Normal(_)), None) => {}
        _ => return Err(format!("bad file name: {file:?}")),
    }
    Ok(make_thumb(&dir, file))
}

#[tauri::command(async)]
pub fn make_preview(board: String, file: String) -> Result<bool, String> {
    make_preview_in(&root_path()?, &board, &file)
}

/// PSD 원본의 픽셀 크기 `[너비, 높이]`: 헤더(`8BPS`, 14바이트째부터 높이·너비 u32 BE)만 읽는다.
/// 파일이 없거나 PSD가 아니면 `None`(화면은 Size 줄을 숨긴다). 미리보기 크기는 쓰지 않는다.
pub fn psd_size_in(root: &Path, board: &str, file: &str) -> Result<Option<[u32; 2]>, String> {
    use std::io::Read;
    let dir = board_dir(root, board)?;
    let mut parts = Path::new(file).components();
    match (parts.next(), parts.next()) {
        (Some(std::path::Component::Normal(_)), None) => {}
        _ => return Err(format!("bad file name: {file:?}")),
    }
    let mut head = [0u8; 22];
    let ok = std::fs::File::open(dir.join(file)).and_then(|mut f| f.read_exact(&mut head)).is_ok();
    if !ok || &head[..4] != b"8BPS" {
        return Ok(None);
    }
    let be = |i: usize| u32::from_be_bytes([head[i], head[i + 1], head[i + 2], head[i + 3]]);
    let (h, w) = (be(14), be(18));
    Ok(if w > 0 && h > 0 { Some([w, h]) } else { None })
}

#[tauri::command(async)]
pub fn psd_size(board: String, file: String) -> Result<Option<[u32; 2]>, String> {
    psd_size_in(&root_path()?, &board, &file)
}

#[tauri::command(async)]
pub fn save_pasteboard_image(which: String, board: String) -> Result<Imported, String> {
    save_pasteboard_image_in(&root_path()?, &which, &board)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use std::path::PathBuf;

    fn temp_root(tag: &str) -> PathBuf {
        let p = std::env::temp_dir().join(format!("tastenote-ingest-{}-{}", tag, std::process::id()));
        let _ = fs::remove_dir_all(&p);
        fs::create_dir_all(&p).unwrap();
        p
    }

    #[test]
    fn unique_name_skips_taken_original_and_md() {
        let dir = temp_root("unique");
        fs::write(dir.join("a.png"), b"x").unwrap();
        fs::write(dir.join("a 2.png.md"), b"x").unwrap();
        assert_eq!(unique_name(&dir, "a.png").unwrap(), "a 3.png");
        assert_eq!(unique_name(&dir, "b.png").unwrap(), "b.png");
        assert_eq!(unique_name(&dir, ".hidden").unwrap(), "hidden");
        assert_eq!(unique_name(&dir, "noext").unwrap(), "noext");
    }

    #[test]
    fn unique_name_rejects_paths() {
        let dir = temp_root("paths");
        assert!(unique_name(&dir, "../x.png").is_err());
        assert!(unique_name(&dir, "a/b.png").is_err());
        assert!(unique_name(&dir, "").is_err());
    }

    #[test]
    fn import_twice_keeps_first() {
        let root = temp_root("twice");
        fs::create_dir_all(root.join("B")).unwrap();
        let src_dir = temp_root("twice-src");
        let src = src_dir.join("클립 :🙂.mov");
        fs::write(&src, b"first").unwrap();
        let a = import_file_in(&root, "B", &src).unwrap();
        fs::write(&src, b"second").unwrap();
        let b = import_file_in(&root, "B", &src).unwrap();
        assert_eq!(a.file, "클립 :🙂.mov");
        assert_eq!(b.file, "클립 :🙂 2.mov");
        assert_eq!(a.size, 5);
        assert_eq!(fs::read(root.join("B").join(&a.file)).unwrap(), b"first");
        assert_eq!(fs::read(root.join("B").join(&b.file)).unwrap(), b"second");
        assert_eq!(fs::read(&src).unwrap(), b"second");
        // 임시 파일이 남지 않는다.
        let left: Vec<_> = fs::read_dir(root.join("B")).unwrap().map(|e| e.unwrap().file_name()).collect();
        assert_eq!(left.len(), 2, "{left:?}");
    }

    #[test]
    fn import_rejects_dir_and_board_escape() {
        let root = temp_root("reject");
        let src_dir = temp_root("reject-src");
        assert!(import_file_in(&root, "B", &src_dir).is_err());
        let f = src_dir.join("a.png");
        fs::write(&f, b"x").unwrap();
        assert!(import_file_in(&root, "../x", &f).is_err());
        assert!(import_file_in(&root, "", &f).is_err());
        assert!(import_file_in(&root, "a/b", &f).is_err());
        assert!(!root.join("B").exists());
        assert!(!root.parent().unwrap().join("x").exists());
    }

    #[test]
    fn missing_board_is_refused_and_nothing_is_created() {
        let root = temp_root("gone");
        let src_dir = temp_root("gone-src");
        let src = src_dir.join("a.mov");
        fs::write(&src, b"x").unwrap();
        assert!(import_file_in(&root, "Gone", &src).unwrap_err().contains("no such board"));
        assert!(import_bytes_in(&root, "Gone", "a.png", b"x").is_err());
        assert!(make_preview_in(&root, "Gone", "a.mov").is_err());
        assert!(psd_size_in(&root, "Gone", "a.psd").is_err());
        assert!(!root.join("Gone").exists());
        assert_eq!(fs::read_dir(&root).unwrap().count(), 0);
        // 보드 이름 자리에 파일이 있어도 폴더로 치지 않는다.
        fs::write(root.join("F"), b"x").unwrap();
        assert!(import_file_in(&root, "F", &src).is_err());
    }

    #[test]
    fn bad_psd_still_imports() {
        let root = temp_root("psd");
        fs::create_dir_all(root.join("B")).unwrap();
        let src_dir = temp_root("psd-src");
        let src = src_dir.join("bad.psd");
        fs::write(&src, b"not a psd").unwrap();
        let r = import_file_in(&root, "B", &src).unwrap();
        assert_eq!(r.file, "bad.psd");
        assert!(!make_preview_in(&root, "B", "bad.psd").unwrap());
        assert!(make_preview_in(&root, "B", "../x.psd").is_err());
        assert!(make_preview_in(&root, "../B", "bad.psd").is_err());
        assert!(!root.join("B/.thumbs/bad.psd.png").exists());
    }

    #[test]
    fn psd_size_reads_the_header() {
        let root = temp_root("psdsize");
        let dir = root.join("B");
        fs::create_dir_all(&dir).unwrap();
        let mut h = b"8BPS\x00\x01\x00\x00\x00\x00\x00\x00\x00\x03".to_vec();
        h.extend_from_slice(&720u32.to_be_bytes()); // height
        h.extend_from_slice(&2000u32.to_be_bytes()); // width
        h.extend_from_slice(b"\x00\x08\x00\x03");
        fs::write(dir.join("a.psd"), &h).unwrap();
        fs::write(dir.join("bad.psd"), b"not a psd at all, no header").unwrap();
        fs::write(dir.join("short.psd"), b"8BPS").unwrap();
        assert_eq!(psd_size_in(&root, "B", "a.psd").unwrap(), Some([2000, 720]));
        assert_eq!(psd_size_in(&root, "B", "bad.psd").unwrap(), None);
        assert_eq!(psd_size_in(&root, "B", "short.psd").unwrap(), None);
        assert_eq!(psd_size_in(&root, "B", "none.psd").unwrap(), None);
        assert!(psd_size_in(&root, "B", "../a.psd").is_err());
        assert!(psd_size_in(&root, "../B", "a.psd").is_err());
    }

    #[test]
    fn rename_excl_never_overwrites() {
        let dir = temp_root("excl");
        fs::write(dir.join("a"), b"A").unwrap();
        fs::write(dir.join("t"), b"T").unwrap();
        let e = rename_excl(&dir.join("t"), &dir.join("a")).unwrap_err();
        assert_eq!(e.kind(), std::io::ErrorKind::AlreadyExists);
        assert_eq!(fs::read(dir.join("a")).unwrap(), b"A");
        rename_excl(&dir.join("t"), &dir.join("b")).unwrap();
        assert_eq!(fs::read(dir.join("b")).unwrap(), b"T");
    }

    #[test]
    fn bytes_import_names_like_files() {
        let root = temp_root("bytes");
        fs::create_dir_all(root.join("B")).unwrap();
        let a = import_bytes_in(&root, "B", "x.png", b"1").unwrap();
        let b = import_bytes_in(&root, "B", "x.png", b"2").unwrap();
        assert_eq!((a.file.as_str(), b.file.as_str()), ("x.png", "x 2.png"));
        assert!(import_bytes_in(&root, "B", "../x.png", b"1").is_err());
    }

    #[test]
    fn kind_by_extension() {
        assert!(needs_thumb("a.MOV") && needs_thumb("a.psd") && needs_thumb("a.ai"));
        assert!(!needs_thumb("a.png") && !needs_thumb("noext"));
    }
}
