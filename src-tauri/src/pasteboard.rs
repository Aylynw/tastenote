//! macOS 대지(드래그 대지, 일반 대지)에서 파일 경로·이미지 유무·URL·텍스트를 읽는다.
//! Tauri의 드롭 처리기를 끄면 웹뷰가 브라우저 드롭을 그대로 받으므로, 실제 내용은 여기서 읽는다.

use serde::Serialize;

#[derive(Serialize, Debug, Default)]
#[serde(rename_all = "camelCase")]
pub struct Clip {
    /// 파일 URL에서 얻은 절대 경로.
    pub paths: Vec<String>,
    /// png 또는 tiff 이미지가 대지에 있다.
    pub image: bool,
    /// `public.url` 또는 http(s)로 시작하는 문자열.
    pub url: Option<String>,
    /// `public.utf8-plain-text`.
    pub text: Option<String>,
}

/// 이름("drag" 또는 "general")으로 대지를 찾는다.
#[cfg(target_os = "macos")]
fn pasteboard(which: &str) -> Result<objc2::rc::Retained<objc2_app_kit::NSPasteboard>, String> {
    use objc2_app_kit::{NSPasteboard, NSPasteboardNameDrag};
    unsafe {
        match which {
            "drag" => Ok(NSPasteboard::pasteboardWithName(NSPasteboardNameDrag)),
            "general" => Ok(NSPasteboard::generalPasteboard()),
            other => Err(format!("unknown pasteboard: {other}")),
        }
    }
}

#[cfg(target_os = "macos")]
fn read(which: &str) -> Result<Clip, String> {
    use objc2::runtime::AnyObject;
    use objc2::ClassType;
    use objc2_foundation::{NSArray, NSString, NSURL};

    unsafe {
        let pb = pasteboard(which)?;
        let mut clip = Clip::default();

        // wry의 collect_paths와 같은 방식: 파일 URL을 객체로 읽어 filePathURL로 푼다.
        let classes = NSArray::from_slice(&[NSURL::class()]);
        if let Some(items) = pb.readObjectsForClasses_options(&classes, None) {
            for item in items.iter() {
                let item: &AnyObject = &item;
                if let Some(url) = item.downcast_ref::<NSURL>() {
                    if !url.isFileURL() {
                        continue;
                    }
                    if let Some(path) = url.filePathURL().and_then(|u| u.path()) {
                        clip.paths.push(path.to_string());
                    }
                }
            }
        }

        let kinds = NSArray::from_retained_slice(&[
            NSString::from_str("public.png"),
            NSString::from_str("public.tiff"),
        ]);
        clip.image = pb.availableTypeFromArray(&kinds).is_some();

        let get = |kind: &str| pb.stringForType(&NSString::from_str(kind)).map(|s| s.to_string());
        clip.text = get("public.utf8-plain-text");
        clip.url = get("public.url").or_else(|| {
            clip.text
                .as_deref()
                .map(str::trim)
                .filter(|t| t.starts_with("http://") || t.starts_with("https://"))
                .map(str::to_string)
        });
        Ok(clip)
    }
}

#[cfg(not(target_os = "macos"))]
fn read(_which: &str) -> Result<Clip, String> {
    Err("pasteboard is macOS only".into())
}

/// 대지의 이미지를 PNG 바이트로 돌려준다. png가 있으면 그대로, 없으면 tiff를 PNG로 바꾼다. 이미지가 없으면 `None`.
#[cfg(target_os = "macos")]
pub(crate) fn image_png(which: &str) -> Result<Option<Vec<u8>>, String> {
    use objc2::AnyThread;
    use objc2_app_kit::{NSBitmapImageFileType, NSBitmapImageRep};
    use objc2_foundation::{NSDictionary, NSString};

    unsafe {
        let pb = pasteboard(which)?;
        if let Some(data) = pb.dataForType(&NSString::from_str("public.png")) {
            return Ok(Some(data.to_vec()));
        }
        let Some(tiff) = pb.dataForType(&NSString::from_str("public.tiff")) else {
            return Ok(None);
        };
        let rep = NSBitmapImageRep::initWithData(NSBitmapImageRep::alloc(), &tiff).ok_or("could not read the tiff image")?;
        let props = NSDictionary::new();
        let png = rep
            .representationUsingType_properties(NSBitmapImageFileType::PNG, &props)
            .ok_or("could not convert the image to png")?;
        Ok(Some(png.to_vec()))
    }
}

#[cfg(not(target_os = "macos"))]
pub(crate) fn image_png(_which: &str) -> Result<Option<Vec<u8>>, String> {
    Err("pasteboard is macOS only".into())
}

/// `which`는 "drag" 또는 "general".
#[tauri::command]
pub fn read_pasteboard(which: String) -> Result<Clip, String> {
    read(&which)
}

/// 일반 대지에 글자를 쓴다. 웹뷰의 navigator.clipboard가 거절될 때 MCP 창의 복사 버튼이 쓴다.
#[cfg(target_os = "macos")]
#[tauri::command]
pub fn write_pasteboard_text(text: String) -> Result<(), String> {
    use objc2_app_kit::{NSPasteboard, NSPasteboardTypeString};
    use objc2_foundation::NSString;
    unsafe {
        let pb = NSPasteboard::generalPasteboard();
        pb.clearContents();
        if pb.setString_forType(&NSString::from_str(&text), NSPasteboardTypeString) {
            Ok(())
        } else {
            Err("could not write to the pasteboard".into())
        }
    }
}

#[cfg(not(target_os = "macos"))]
#[tauri::command]
pub fn write_pasteboard_text(_text: String) -> Result<(), String> {
    Err("pasteboard is macOS only".into())
}
